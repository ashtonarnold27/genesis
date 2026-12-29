//! Leaders, realms and what passes between them.
//!
//! A settlement follows whoever its people think most of. Leaders weigh up
//! their neighbours the way people weigh up their day, as a plain sum of
//! motives, and out of that come pacts, unions and wars. Nothing holds a realm
//! together but the patience of its towns, so realms also fall apart.

use genesis_core::math::smoothstep;
use genesis_core::{Rng, Stream};

use crate::civics::Civic;
use crate::codec::{Fields, Reader, SnapshotError};
use crate::ideas::Idea;
use crate::land::Land;
use crate::people::People;
use crate::people::record::{Id, Moment, NOBODY, Tie, band_of};
use crate::works::Works;

const YEAR: u32 = 360;
const MONTH: u32 = 30;
/// Grown residents that make a settlement a realm of its own.
const FOLLOWING: usize = 10;
/// How far a realm reaches out to small villages of its own people, in regions.
const EMBRACE: f32 = 4.0;
/// How far apart settlements can be and still be neighbours, in regions.
const NEAR: f32 = 6.0;
/// Days between looks at the neighbours.
const COUNCIL: u32 = 4 * MONTH;
/// Quiet years after a war or a pact before things are weighed up again.
const SETTLED: u32 = 8 * YEAR;
/// Longest that a war goes on.
const LONGEST_WAR: u32 = 3 * YEAR;
/// Share of the grown people that a ruler can call on.
const LEVY: f32 = 0.22;
/// Share of its spare food that a town gives up each month, by form of rule.
const TRIBUTE: [f32; 3] = [0.04, 0.08, 0.12];
/// Food that no ruler touches, in days for each grown person.
const KEPT: f32 = 150.0;
/// Realms that fall sooner than this leave no trace in the annals.
const LASTING: u32 = 15 * YEAR;
/// Entries that the annals keep. Old small ones give way first.
const ANNALS: usize = 400;

/// The order is part of the save format and the page protocol.
#[repr(u32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Form {
    /// Decisions are talked over.
    #[default]
    Council = 0,
    /// One person decides.
    Chiefdom = 1,
    /// One person decides for many towns, and passes that on.
    Kingdom = 2,
}

/// What a ruler can settle on. The order is part of the page protocol.
#[repr(u32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Policy {
    #[default]
    Wait = 0,
    Pact = 1,
    Join = 2,
    War = 3,
}

/// The order is part of the page protocol.
#[repr(usize)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Motive {
    Trust = 0,
    Trade = 1,
    Kinship = 2,
    Safety = 3,
    Ambition = 4,
    Need = 5,
    Risk = 6,
    Weariness = 7,
}

pub const MOTIVES: usize = 8;

/// What a ruler settled on, with what spoke for and against it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Verdict {
    pub day: u32,
    pub policy: u32,
    /// The realm it is about, or zero.
    pub about: u32,
    pub weights: [f32; MOTIVES],
}

impl Verdict {
    fn new(policy: Policy, about: u32, day: u32) -> Self {
        Self { day, policy: policy as u32, about, ..Self::default() }
    }

    fn because(mut self, motive: Motive, weight: f32) -> Self {
        self.weights[motive as usize] += weight;
        self
    }

    pub fn score(&self) -> f32 {
        self.weights.iter().sum()
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Realm {
    /// Given out in order, and never used twice. Zero means no realm.
    pub id: u32,
    /// The region and band that its name comes from. See `Realm::name_key`.
    pub name: u32,
    pub founded: u32,
    pub capital: u32,
    pub ruler: Id,
    pub heir: Id,
    pub form: u32,
    /// Rulers in a row who were children of the one before.
    pub line: u32,
    /// How tired of war its people are, from 0.
    pub weary: f32,
    pub verdict: Verdict,
}

impl Realm {
    /// Packs the place that a name comes from into one number, so that the
    /// name outlives both the realm and its first town.
    fn name_key(region: usize, band: u32) -> u32 {
        (region as u32) << 3 | band
    }

    pub fn named_after(key: u32) -> (usize, u32) {
        (key as usize >> 3, key & 7)
    }

    fn visit(&mut self, f: &mut impl Fields) {
        for value in [
            &mut self.id,
            &mut self.name,
            &mut self.founded,
            &mut self.capital,
            &mut self.ruler,
            &mut self.heir,
            &mut self.form,
            &mut self.line,
            &mut self.verdict.day,
            &mut self.verdict.policy,
            &mut self.verdict.about,
        ] {
            f.number(value);
        }
        f.float(&mut self.weary);
        self.verdict.weights.iter_mut().for_each(|weight| f.float(weight));
    }
}

/// The order is part of the page protocol.
#[repr(u32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Stance {
    #[default]
    Peace = 0,
    Pact = 1,
    War = 2,
}

/// How two realms stand towards each other. `a` is always the older one.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Relation {
    pub a: u32,
    pub b: u32,
    /// From -1 to 1.
    pub trust: f32,
    pub stance: u32,
    pub since: u32,
    /// In a war: the attacker, and the region they are after.
    pub attacker: u32,
    pub target: u32,
}

impl Relation {
    pub fn is_war(&self) -> bool {
        self.stance == Stance::War as u32
    }

    pub fn other(&self, realm: u32) -> Option<u32> {
        match realm {
            _ if realm == self.a => Some(self.b),
            _ if realm == self.b => Some(self.a),
            _ => None,
        }
    }

    fn visit(&mut self, f: &mut impl Fields) {
        for value in [
            &mut self.a,
            &mut self.b,
            &mut self.stance,
            &mut self.since,
            &mut self.attacker,
            &mut self.target,
        ] {
            f.number(value);
        }
        f.float(&mut self.trust);
    }
}

/// The order is part of the page protocol.
#[repr(u32)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum News {
    #[default]
    Nothing = 0,
    Founded = 1,
    Pact = 2,
    Joined = 3,
    War = 4,
    Captured = 5,
    Repelled = 6,
    BrokeAway = 7,
    Crowned = 8,
    Fell = 9,
    /// Somebody had an idea that nobody in the world had before.
    Idea = 10,
    /// The first building of its kind in the world.
    Raised = 11,
    /// The first settlement on a shore that nobody can walk to.
    Landfall = 12,
}

/// One line of the annals. Realms are given by the key of their name, because
/// the line is still there when they are not.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Entry {
    pub day: u32,
    pub news: u32,
    pub who: u32,
    /// The other realm, or the idea.
    pub whom: u32,
    pub region: u32,
}

/// All realms, ordered by id, and what is between them.
#[derive(Clone, Default)]
pub struct Realms {
    pub realms: Vec<Realm>,
    /// Ordered by `a`, then `b`.
    pub relations: Vec<Relation>,
    /// What future generations will tell, oldest first.
    pub annals: Vec<Entry>,
    /// Ideas that somebody in the world has had.
    pub ideas: u32,
    /// Common buildings that somebody in the world has finished.
    raised: u32,
    given_out: u32,
}

/// What the leaders know about one settlement this month.
struct Town {
    region: usize,
    realm: u32,
    adults: Vec<u32>,
    leader: Id,
}

impl Realms {
    pub fn find(&self, id: u32) -> Option<&Realm> {
        self.slot(id).map(|slot| &self.realms[slot])
    }

    fn slot(&self, id: u32) -> Option<usize> {
        self.realms.binary_search_by_key(&id, |realm| realm.id).ok()
    }

    pub fn between(&self, one: u32, two: u32) -> Option<&Relation> {
        self.pair(one, two).ok().map(|slot| &self.relations[slot])
    }

    fn pair(&self, one: u32, two: u32) -> Result<usize, usize> {
        let key = (one.min(two), one.max(two));
        self.relations.binary_search_by_key(&key, |relation| (relation.a, relation.b))
    }

    fn stance(&self, one: u32, two: u32) -> Stance {
        match self.between(one, two).map(|relation| relation.stance) {
            Some(1) => Stance::Pact,
            Some(2) => Stance::War,
            _ => Stance::Peace,
        }
    }

    /// How welcome a trader from one realm is in another, from 0.
    pub fn welcome(&self, from: u32, to: u32) -> f32 {
        match self.stance(from, to) {
            Stance::War => 0.0,
            Stance::Pact => 1.25,
            Stance::Peace if from != 0 && from == to => 1.15,
            Stance::Peace => 1.0,
        }
    }

    pub fn wars(&self) -> impl Iterator<Item = &Relation> {
        self.relations.iter().filter(|relation| relation.is_war())
    }

    pub fn is_embattled(&self, region: usize) -> bool {
        self.wars().any(|war| war.target as usize == region)
    }

    /// Writes a line in the annals.
    fn record(&mut self, day: u32, news: News, who: u32, whom: u32, region: usize) {
        if self.annals.len() >= ANNALS {
            // Pacts and small beginnings are forgotten before wars are.
            let small = |entry: &Entry| entry.news <= News::Pact as u32;
            let oldest = self.annals.iter().position(small).unwrap_or(0);
            self.annals.remove(oldest);
        }
        let region = region as u32;
        self.annals.push(Entry { day, news: news as u32, who, whom, region });
    }

    /// Notes an idea if it is the first of its kind in the world.
    pub(crate) fn credit(&mut self, idea: Idea, realm: u32, region: usize, today: u32) {
        if self.ideas & 1 << idea as u32 == 0 {
            self.ideas |= 1 << idea as u32;
            let name = self.find(realm).map_or(0, |realm| realm.name);
            self.record(today, News::Idea, name, idea as u32, region);
        }
    }

    /// Notes the first town on the far side of the sea.
    pub(crate) fn land_on(&mut self, band: u32, region: usize, today: u32) {
        self.record(today, News::Landfall, Realm::name_key(region, band), 0, region);
    }

    /// Notes a common building if it is the first of its kind in the world.
    pub(crate) fn praise(&mut self, civic: Civic, realm: u32, region: usize, today: u32) {
        if self.raised & 1 << civic as u32 == 0 {
            self.raised |= 1 << civic as u32;
            let name = self.find(realm).map_or(0, |realm| realm.name);
            self.record(today, News::Raised, name, civic as u32, region);
        }
    }

    pub(crate) fn step(
        &mut self,
        land: &Land,
        works: &mut Works,
        people: &mut People,
        chance: &Stream,
        today: u32,
    ) {
        let mut rng = chance.rng(u64::from(today));
        self.fight(works, people, &mut rng, today);
        if !today.is_multiple_of(MONTH) {
            return;
        }
        let mut towns = meet(works, people, today);
        self.follow(land, works, people, &mut towns, today);
        self.collect(land, works, &towns);
        self.grow_restless(land, works, people, &mut towns, today);
        self.meet_neighbours(land, works, &towns);
        for slot in 0..self.realms.len() {
            if (today / MONTH + self.realms[slot].id).is_multiple_of(COUNCIL / MONTH) {
                self.deliberate(land, works, people, &mut towns, slot, today);
            }
        }
        self.bury_the_fallen(&towns, today);
        self.muster(land, people, &towns);
    }

    /// Gives every town a realm, and every realm a ruler.
    fn follow(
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
    fn collect(&self, land: &Land, works: &mut Works, towns: &[Town]) {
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
    fn grow_restless(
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

    /// Finds or makes the relation between two realms, and warms or cools it.
    fn relate(&mut self, one: u32, two: u32, by: f32) -> usize {
        let slot = self.pair(one, two).unwrap_or_else(|slot| {
            let (a, b) = (one.min(two), one.max(two));
            self.relations.insert(slot, Relation { a, b, ..Relation::default() });
            slot
        });
        let relation = &mut self.relations[slot];
        relation.trust = (relation.trust + by).clamp(-1.0, 1.0);
        slot
    }

    /// Trust grows with trade and shared roots, and wears thin on borders.
    fn meet_neighbours(&mut self, land: &Land, works: &Works, towns: &[Town]) {
        for relation in &mut self.relations {
            relation.trust *= 0.994;
        }
        for (i, one) in towns.iter().enumerate() {
            let site = &works.sites[one.region];
            for two in &towns[i + 1..] {
                let apart = land.distance(one.region, two.region);
                if one.realm == two.realm || one.realm.min(two.realm) == 0 || apart > NEAR {
                    continue;
                }
                let crowded = 0.0022 * (one.adults.len() + two.adults.len()) as f32 / 40.0;
                let kin = band_of(site.founder) == band_of(works.sites[two.region].founder);
                let roots = if kin { 0.0012 } else { -0.0004 };
                self.relate(one.realm, two.realm, roots - crowded / (apart + 0.5));
            }
            for (partner, worth) in site.commerce.partners.into_iter().filter(|p| p.0 > 0) {
                let other = works.sites[partner as usize - 1].realm;
                if other != 0 && one.realm != 0 && other != one.realm {
                    self.relate(one.realm, other, 0.010 * worth / (worth + 600.0));
                }
            }
        }
    }

    /// Fighters that a realm could send, and how well they are equipped.
    fn strength(&self, works: &Works, towns: &[Town], id: u32) -> f32 {
        towns
            .iter()
            .filter(|town| town.realm == id)
            .map(|town| town.adults.len() as f32 * works.sites[town.region].arms())
            .sum()
    }

    /// A ruler weighs up the neighbours, and acts on it.
    fn deliberate(
        &mut self,
        land: &Land,
        works: &mut Works,
        people: &mut People,
        towns: &mut [Town],
        slot: usize,
        today: u32,
    ) {
        let realm = self.realms[slot];
        if self.wars().any(|war| war.other(realm.id).is_some()) {
            return;
        }
        let Some(ruler) = people.find(realm.ruler) else { return };
        let traits = people.traits[ruler];
        let own = || towns.iter().filter(|town| town.realm == realm.id);
        let count = own().count();
        if count == 0 {
            return;
        }
        let mouths: f32 = own().map(|town| town.adults.len() as f32).sum();
        let supply: f32 =
            own().map(|town| works.sites[town.region].supply(&land.regions[town.region])).sum();
        let need = 1.0 - smoothstep(60.0, 320.0, supply / mouths.max(1.0));
        let mine = self.strength(works, towns, realm.id);
        let counsel = if realm.form == Form::Council as u32 { 0.12 } else { 0.0 };

        let mut best = Verdict::new(Policy::Wait, 0, today).because(Motive::Safety, 0.30);
        let mut target = 0;
        for relation in self.relations.iter().filter(|relation| !relation.is_war()) {
            let Some(other) = relation.other(realm.id) else { continue };
            let Some(them) = self.find(other) else { continue };
            // The nearest of their towns to one of ours.
            let nearest = towns.iter().filter(|town| town.realm == other).map(|town| {
                let apart = own().map(|own| land.distance(own.region, town.region));
                (apart.fold(f32::MAX, f32::min), town.region)
            });
            let Some((apart, region)) = nearest.min_by(|a, b| a.0.total_cmp(&b.0)) else {
                continue;
            };
            let recent = relation.since > 0 && today < relation.since + SETTLED;
            let theirs = self.strength(works, towns, other);
            let bigger = theirs / mine.max(1.0);
            let trade: f32 = own()
                .flat_map(|town| works.sites[town.region].commerce.partners)
                .filter(|&(partner, _)| {
                    partner > 0 && works.sites[partner as usize - 1].realm == other
                })
                .map(|(_, worth)| worth)
                .sum();
            let trade = trade / (trade + 900.0);
            // Peoples who speak alike feel like one.
            let speech = |realm: &Realm| works.sites[realm.capital as usize].tongue;
            let kinship = smoothstep(0.3, 0.8, speech(&realm).alike(speech(them)));
            let trust = relation.trust;
            let mut weigh = |verdict: Verdict| {
                if verdict.score() > best.score() {
                    (best, target) = (verdict, region);
                }
            };
            if relation.stance == Stance::Peace as u32 && !recent {
                weigh(
                    Verdict::new(Policy::Pact, other, today)
                        .because(Motive::Trust, 0.7 * trust)
                        .because(Motive::Trade, 0.35 * trade)
                        .because(Motive::Kinship, 0.05 * kinship)
                        .because(Motive::Safety, 0.10 * bigger.min(2.0))
                        .because(Motive::Ambition, -0.15 * traits.bold),
                );
            }
            // Only the small give themselves up to the large.
            let throne = land.distance(realm.capital as usize, them.capital as usize);
            let friends =
                relation.stance == Stance::Pact as u32 && today > relation.since + 3 * YEAR;
            if count <= 5 && bigger > 1.4 && apart <= NEAR && trust > 0.1 && friends {
                weigh(
                    Verdict::new(Policy::Join, other, today)
                        .because(Motive::Trust, 0.55 * trust)
                        .because(Motive::Trade, 0.25 * trade)
                        .because(Motive::Kinship, 0.12 * kinship)
                        .because(Motive::Safety, 0.10 * bigger.min(4.0))
                        .because(Motive::Ambition, -0.40 * traits.bold)
                        .because(Motive::Need, 0.20 * need)
                        .because(Motive::Risk, -0.05 * (throne - 4.0).max(0.0)),
                );
            }
            if apart <= NEAR && !recent {
                let pact = if relation.stance == Stance::Pact as u32 { 0.3 } else { 0.0 };
                let walls = works.sites[region].walls();
                weigh(
                    Verdict::new(Policy::War, other, today)
                        .because(Motive::Trust, -0.8 * trust - pact)
                        .because(Motive::Kinship, -0.12 * kinship)
                        .because(Motive::Trade, -0.25 * trade)
                        .because(Motive::Ambition, 0.75 * (traits.bold - 0.3) - counsel)
                        .because(Motive::Need, 0.35 * need)
                        .because(Motive::Risk, -0.42 * (bigger * walls).min(3.0) - 0.02 * apart)
                        .because(Motive::Weariness, -0.5 * realm.weary),
                );
            }
        }
        self.realms[slot].verdict = best;
        let Some(them) = self.find(best.about).copied() else { return };
        let ruler = realm.ruler;
        if best.policy == Policy::Pact as u32 {
            let slot = self.relate(realm.id, them.id, 0.15);
            (self.relations[slot].stance, self.relations[slot].since) =
                (Stance::Pact as u32, today);
            self.record(today, News::Pact, realm.name, them.name, realm.capital as usize);
        } else if best.policy == Policy::Join as u32 {
            for town in towns.iter_mut().filter(|town| town.realm == realm.id) {
                town.realm = them.id;
                let site = &mut works.sites[town.region];
                (site.realm, site.unrest) = (them.id, 0.1);
            }
            self.record(today, News::Joined, realm.name, them.name, realm.capital as usize);
        } else if best.policy == Policy::War as u32 {
            let slot = self.relate(realm.id, them.id, -0.3);
            let relation = &mut self.relations[slot];
            (relation.stance, relation.since) = (Stance::War as u32, today);
            (relation.attacker, relation.target) = (realm.id, target as u32);
            works.sites[target].siege = 0.0;
            self.record(today, News::War, realm.name, them.name, target);
            people.mark(ruler, today, Moment::WentToWar);
        }
    }

    /// Realms without a town are gone, along with their quarrels.
    fn bury_the_fallen(&mut self, towns: &[Town], today: u32) {
        let mut standing: Vec<u32> = towns.iter().map(|town| town.realm).collect();
        standing.sort_unstable();
        let stands = |id: u32| standing.binary_search(&id).is_ok();
        let (kept, gone): (Vec<_>, Vec<_>) = self.realms.iter().partition(|realm| stands(realm.id));
        self.realms = kept;
        for realm in gone {
            // Those who joined another realm have had their line already.
            let joined = realm.verdict.policy == Policy::Join as u32 && realm.verdict.day == today;
            if joined {
                continue;
            }
            if today < realm.founded + LASTING {
                // It came to nothing, and nobody tells of it.
                self.annals
                    .retain(|entry| entry.news != News::Founded as u32 || entry.who != realm.name);
            } else {
                self.record(today, News::Fell, realm.name, 0, realm.capital as usize);
            }
        }
        self.relations.retain(|relation| {
            let apart = relation.stance == 0 && relation.trust.abs() < 0.01;
            stands(relation.a) && stands(relation.b) && !apart
        });
    }

    /// Calls people up for the wars of the day, and lets the others go home.
    fn muster(&self, land: &Land, people: &mut People, towns: &[Town]) {
        for living in &mut people.livings {
            let over = living.duty > 0 && !self.is_embattled(living.duty as usize - 1);
            if over {
                living.duty = 0;
            }
        }
        for war in self.wars() {
            for town in towns.iter().filter(|town| town.realm == war.attacker) {
                if land.distance(town.region, war.target as usize) > 11.0 {
                    continue;
                }
                let duty = war.target + 1;
                let mut able: Vec<usize> = town
                    .adults
                    .iter()
                    .map(|&i| i as usize)
                    .filter(|&i| people.dependents(i) == 0 && people.bodies[i].health > 0.6)
                    .collect();
                let called = able.iter().filter(|&&i| people.livings[i].duty == duty).count();
                let wanted = (town.adults.len() as f32 * LEVY) as usize;
                // The boldest go first.
                able.sort_by(|&a, &b| {
                    people.traits[b].bold.total_cmp(&people.traits[a].bold).then(a.cmp(&b))
                });
                able.retain(|&i| people.livings[i].duty == 0);
                for &i in able.iter().take(wanted.saturating_sub(called)) {
                    people.livings[i].duty = duty;
                }
            }
        }
    }

    /// A day of every war: whoever has arrived fights whoever lives there.
    fn fight(&mut self, works: &mut Works, people: &mut People, rng: &mut Rng, today: u32) {
        for slot in 0..self.relations.len() {
            let war = self.relations[slot];
            if !war.is_war() {
                continue;
            }
            let region = war.target as usize;
            let site = works.sites[region];
            let defender = war.other(war.attacker).unwrap_or(0);
            let (mut attackers, mut defenders) = (Vec::new(), Vec::new());
            for i in people.at(region) {
                let living = &people.livings[i];
                if living.duty == war.target + 1 {
                    attackers.push(i);
                } else if living.home() == Some(region) && people.is_grown(i, today) {
                    defenders.push(i);
                }
            }
            let ours = attackers.len() as f32 * people.arms_of(&attackers, works);
            let theirs = defenders.len() as f32 * site.arms() * site.walls();
            let edge = ours / (ours + theirs).max(1.0);
            let mut losses = [0.0_f32; 2];
            if !attackers.is_empty() {
                for (side, group, against) in [
                    (0, &attackers, theirs / ours.max(1.0)),
                    (1, &defenders, ours / theirs.max(1.0)),
                ] {
                    for &i in group {
                        if rng.unit() < 0.0035 * against.min(3.0) {
                            people.bodies[i].health = -1.0;
                            losses[side] += 1.0;
                        }
                    }
                }
            }
            for (id, lost) in [(war.attacker, losses[0]), (defender, losses[1])] {
                if let Some(slot) = self.slot(id).filter(|_| lost > 0.0) {
                    let size = people.living_in(works, id).max(10);
                    self.realms[slot].weary += 2.0 * lost / size as f32;
                }
            }
            let siege = &mut works.sites[region].siege;
            *siege = (*siege + if ours > 0.0 { 0.05 * (edge - 0.42) } else { -0.01 }).max(0.0);
            let taken = *siege >= 1.0;
            let lasted = today - war.since;
            let tired = self.find(war.attacker).is_none_or(|realm| realm.weary > 0.55);
            let gone = site.realm != defender || self.find(defender).is_none();
            if !taken && !gone && !tired && lasted < LONGEST_WAR {
                continue;
            }
            *siege = 0.0;
            let relation = &mut self.relations[slot];
            (relation.stance, relation.since) = (Stance::Peace as u32, today);
            let name = |id: u32| self.find(id).map_or(0, |realm| realm.name);
            let (one, two) = (name(war.attacker), name(defender));
            if taken {
                let site = &mut works.sites[region];
                (site.realm, site.unrest) = (war.attacker, 0.35);
                self.record(today, News::Captured, one, two, region);
            } else if !gone {
                self.record(today, News::Repelled, two, one, region);
            }
        }
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let mut sizes =
            [self.realms.len(), self.relations.len(), self.annals.len()].map(|n| n as u32);
        sizes.iter_mut().for_each(|size| f.number(size));
        f.number(&mut self.raised);
        f.number(&mut self.given_out);
        f.number(&mut self.ideas);
        self.realms.iter_mut().for_each(|realm| realm.visit(f));
        self.relations.iter_mut().for_each(|relation| relation.visit(f));
        for entry in &mut self.annals {
            for value in [
                &mut entry.day,
                &mut entry.news,
                &mut entry.who,
                &mut entry.whom,
                &mut entry.region,
            ] {
                f.number(value);
            }
        }
    }

    pub(crate) fn read(
        &mut self,
        reader: &mut Reader<'_>,
        regions: usize,
    ) -> Result<(), SnapshotError> {
        let [realms, relations, annals] = [reader.u32()?, reader.u32()?, reader.u32()?];
        // Nothing here is ever this large. Damage can make it look so.
        if realms.max(relations).max(annals) > 1 << 20 {
            return Err(SnapshotError::Damaged);
        }
        self.realms = vec![Realm::default(); realms as usize];
        self.relations = vec![Relation::default(); relations as usize];
        self.annals = vec![Entry::default(); annals as usize];
        reader.number(&mut self.raised);
        reader.number(&mut self.given_out);
        reader.number(&mut self.ideas);
        self.realms.iter_mut().for_each(|realm| realm.visit(reader));
        self.relations.iter_mut().for_each(|relation| relation.visit(reader));
        for entry in &mut self.annals {
            for value in [
                &mut entry.day,
                &mut entry.news,
                &mut entry.who,
                &mut entry.whom,
                &mut entry.region,
            ] {
                reader.number(value);
            }
        }
        reader.check()?;
        let on_map = |region: u32| (region as usize) < regions;
        let sound = self.realms.is_sorted_by(|a, b| a.id < b.id)
            && self.realms.iter().all(|realm| {
                on_map(realm.capital) && on_map(realm.name >> 3) && realm.id <= self.given_out
            })
            && self.relations.is_sorted_by(|x, y| (x.a, x.b) < (y.a, y.b))
            && self.relations.iter().all(|r| on_map(r.target) && r.trust.abs() <= 1.0)
            && self.annals.iter().all(|entry| on_map(entry.region) && on_map(entry.who >> 3));
        if sound { Ok(()) } else { Err(SnapshotError::Damaged) }
    }
}

/// Gathers the people of each settlement, and finds whom they look up to.
fn meet(works: &Works, people: &People, today: u32) -> Vec<Town> {
    let mut residents: Vec<(u32, u32)> = (0..people.len())
        .filter(|&i| people.is_grown(i, today))
        .filter_map(|i| Some((people.livings[i].home()? as u32, i as u32)))
        .filter(|&(home, _)| works.sites[home as usize].is_settlement())
        .collect();
    residents.sort_unstable();
    // Esteem is how warmly others in the same town think of someone.
    let mut esteem = vec![0.0_f32; people.len()];
    for &(home, i) in &residents {
        for bond in people.bonds[i as usize].iter() {
            if let Some(other) = people.find(bond.id)
                && people.livings[other].home() == Some(home as usize)
            {
                esteem[other] += bond.warmth;
            }
        }
    }
    let towns = residents.chunk_by(|a, b| a.0 == b.0);
    towns
        .map(|town| {
            let region = town[0].0 as usize;
            let site = &works.sites[region];
            let standing = |i: usize| {
                let traits = people.traits[i];
                let held = if people.ids[i] == site.leader { 1.35 } else { 1.0 };
                (0.5 + esteem[i]) * (0.5 + 0.5 * traits.bold + 0.5 * traits.sociable) * held
            };
            let adults: Vec<u32> = town.iter().map(|&(_, i)| i).collect();
            let first = adults.iter().copied().reduce(|best, i| {
                if standing(i as usize) > standing(best as usize) { i } else { best }
            });
            let leader = first.map_or(NOBODY, |i| people.ids[i as usize]);
            Town { region, realm: site.realm, adults, leader }
        })
        .collect()
}
