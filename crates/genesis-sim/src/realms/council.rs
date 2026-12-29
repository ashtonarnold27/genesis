//! What rulers make of their neighbours: trust, pacts, unions and the choice
//! to go to war.

use genesis_core::math::smoothstep;

use crate::land::Land;
use crate::people::People;
use crate::people::record::{Moment, band_of};
use crate::works::Works;

use super::{Form, Motive, NEAR, News, Policy, Realm, Realms, Stance, Town, Verdict, YEAR};

/// Quiet years after a war or a pact before things are weighed up again.
const SETTLED: u32 = 8 * YEAR;

impl Realms {
    /// Trust grows with trade and shared roots, and wears thin on borders.
    pub(super) fn meet_neighbours(&mut self, land: &Land, works: &Works, towns: &[Town]) {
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
    pub(super) fn strength(&self, works: &Works, towns: &[Town], id: u32) -> f32 {
        towns
            .iter()
            .filter(|town| town.realm == id)
            .map(|town| town.adults.len() as f32 * works.sites[town.region].arms())
            .sum()
    }

    /// A ruler weighs up the neighbours, and acts on it.
    pub(super) fn deliberate(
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
}
