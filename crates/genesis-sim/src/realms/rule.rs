//! Whom a town follows, what it gives, and when it has had enough.

use crate::civics::Civic;
use crate::ideas::Idea;
use crate::land::Land;
use crate::people::People;
use crate::people::record::{Moment, NOBODY, Tie, band_of};
use crate::works::Works;

use super::{Entry, FOLLOWING, Form, NEAR, News, Realm, Realms, Town, YEAR};

/// How far a realm reaches out to small villages of its own people, in regions.
const EMBRACE: f32 = 4.0;
/// Share of its spare food that a town gives up each month, by form of rule.
const TRIBUTE: [f32; 3] = [0.04, 0.08, 0.12];
/// Food that no ruler touches, in days for each grown person.
const KEPT: f32 = 150.0;

impl Realms {
    /// Gives every town a realm, and every realm a ruler.
    pub(super) fn follow(
        &mut self,
        land: &Land,
        works: &mut Works,
        people: &mut People,
        towns: &mut [Town],
        today: u32,
    ) {
        for town in towns.iter_mut() {
            let site = &mut works.sites[town.region];
            if site.leader != town.leader {
                site.leader = town.leader;
                people.mark(town.leader, today, Moment::Led);
            }
            if self.find(town.realm).is_some() {
                continue;
            }
            (site.realm, town.realm) = (0, 0);
            if town.adults.len() >= FOLLOWING {
                self.given_out += 1;
                let band = band_of(site.founder);
                let realm = Realm {
                    id: self.given_out,
                    name: Realm::name_key(town.region, band),
                    founded: today,
                    capital: town.region as u32,
                    ruler: town.leader,
                    ..Realm::default()
                };
                (site.realm, town.realm) = (realm.id, realm.id);
                self.record(today, News::Founded, realm.name, 0, town.region);
                self.realms.push(realm);
            }
        }
        // Small villages stand with the nearest town of their own people.
        for i in 0..towns.len() {
            let (region, band) = (towns[i].region, band_of(works.sites[towns[i].region].founder));
            if towns[i].realm != 0 {
                continue;
            }
            let near = towns.iter().filter(|town| {
                town.realm != 0 && band_of(works.sites[town.region].founder) == band
            });
            let nearest = near
                .map(|town| (land.distance(region, town.region), town.realm))
                .min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((_, realm)) = nearest.filter(|&(apart, _)| apart <= EMBRACE) {
                (towns[i].realm, works.sites[region].realm) = (realm, realm);
            }
        }
        for slot in 0..self.realms.len() {
            let mut realm = self.realms[slot];
            let own = || towns.iter().filter(|town| town.realm == realm.id);
            let count = own().filter(|town| town.adults.len() > 1).count();
            // If the capital is lost, the largest town takes its place.
            let seat = own()
                .find(|town| town.region == realm.capital as usize)
                .or_else(|| own().max_by_key(|town| (town.adults.len(), town.region)));
            let Some(seat) = seat else { continue };
            realm.capital = seat.region as u32;
            if people.find(realm.ruler).is_none() || realm.ruler == NOBODY {
                let heir = people.find(realm.heir).filter(|&heir| {
                    realm.form != Form::Council as u32
                        && people.age_in_days(heir, today) > 16 * YEAR
                });
                realm.line = if heir.is_some() { realm.line + 1 } else { 0 };
                realm.ruler = heir.map_or(seat.leader, |heir| people.ids[heir]);
            } else if realm.form == Form::Council as u32 {
                realm.ruler = seat.leader;
            }
            if let Some(ruler) = people.find(realm.ruler) {
                let traits = people.traits[ruler];
                let shares = traits.generous + traits.sociable - 1.4 * traits.bold;
                let form = match count {
                    2.. if realm.form == Form::Kingdom as u32 && shares < 0.45 => Form::Kingdom,
                    5.. if shares < 0.45 => Form::Kingdom,
                    _ if shares > 0.30 => Form::Council,
                    _ => Form::Chiefdom,
                };
                let told =
                    |entry: &Entry| entry.news == News::Crowned as u32 && entry.who == realm.name;
                if form == Form::Kingdom && !self.annals.iter().any(told) {
                    self.record(today, News::Crowned, realm.name, 0, seat.region);
                }
                realm.form = form as u32;
                people.lineage.crown(realm.ruler, realm.name, realm.form);
                let children = people.bonds[ruler].iter().filter(|bond| bond.tie == Tie::Child);
                let living = children.filter(|child| people.find(child.id).is_some());
                realm.heir = living.map(|child| child.id).min().unwrap_or(NOBODY);
            }
            realm.weary *= 0.985;
            self.realms[slot] = realm;
        }
    }

    /// Towns send a part of what they can spare to the seat of their ruler.
    pub(super) fn collect(&self, land: &Land, works: &mut Works, towns: &[Town]) {
        for town in towns {
            works.sites[town.region].tribute = 0.0;
        }
        for town in towns {
            let Some(realm) = self.find(town.realm) else { continue };
            let capital = realm.capital as usize;
            if town.region == capital {
                continue;
            }
            let share = TRIBUTE[realm.form as usize % TRIBUTE.len()];
            let site = &mut works.sites[town.region];
            let kept = KEPT * town.adults.len() as f32;
            let sent = share * (site.store - kept).max(0.0);
            site.store -= sent;
            site.tribute = -sent;
            // Those who carry it eat on the way.
            let left = (1.0 - 0.03 * land.distance(town.region, capital)).max(0.0);
            let seat = &mut works.sites[capital];
            seat.store += sent * left;
            seat.tribute += sent * left;
        }
    }

    /// Towns lose patience with a distant or unwanted ruler, and may leave.
    pub(super) fn grow_restless(
        &mut self,
        land: &Land,
        works: &mut Works,
        people: &mut People,
        towns: &mut [Town],
        today: u32,
    ) {
        for town in towns.iter() {
            let Some(realm) = self.find(town.realm).copied() else { continue };
            let capital = realm.capital as usize;
            let seat = works.sites[capital];
            let site = &mut works.sites[town.region];
            if town.region == capital {
                site.unrest = 0.0;
                continue;
            }
            let far = land.distance(town.region, capital) * site.ideas.times(Idea::Writing, 0.6);
            let stranger = band_of(site.founder) != band_of(seat.founder);
            let hungry = site.supply(&land.regions[town.region]) < 60.0 * town.adults.len() as f32;
            let grievance = 0.0016 * (far - 3.0).max(0.0)
                + if stranger { 0.003 } else { 0.0 }
                + if hungry { 0.010 } else { 0.0 }
                + 0.010 * realm.weary;
            let ease = if realm.form == Form::Council as u32 { 0.010 } else { 0.007 };
            let ease = ease * site.with(Civic::Temple, 1.2);
            site.unrest = (site.unrest + grievance - ease).clamp(0.0, 1.0);
        }
        for i in 0..towns.len() {
            let (region, old, large) =
                (towns[i].region, towns[i].realm, towns[i].adults.len() * 2 >= FOLLOWING);
            let site = &works.sites[region];
            if site.unrest < 1.0 || !large || self.is_embattled(region) {
                continue;
            }
            let Some(realm) = self.find(old).copied() else { continue };
            self.given_out += 1;
            let new = Realm {
                id: self.given_out,
                name: Realm::name_key(region, band_of(site.founder)),
                founded: today,
                capital: region as u32,
                ruler: towns[i].leader,
                form: Form::Chiefdom as u32,
                ..Realm::default()
            };
            // One town dares, and its restless neighbours go along.
            for town in towns.iter_mut().filter(|town| town.realm == old) {
                let near = land.distance(town.region, region) <= NEAR;
                let site = &mut works.sites[town.region];
                if town.region == region || (near && site.unrest > 0.5) {
                    (site.realm, town.realm, site.unrest) = (new.id, new.id, 0.0);
                }
            }
            self.record(today, News::BrokeAway, new.name, realm.name, region);
            self.realms.push(new);
            let slot = self.relate(new.id, old, -0.4);
            self.relations[slot].since = today;
            people.mark(new.ruler, today, Moment::Rebelled);
        }
    }
}
