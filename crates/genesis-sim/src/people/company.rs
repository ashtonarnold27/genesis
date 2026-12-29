//! What happens when people meet: friendship, news, food and love.

use genesis_core::Rng;
use genesis_core::math::smoothstep;

use super::record::*;
use super::{People, YEAR};
use crate::ideas::Idea;

impl People {
    /// Runs into someone nearby: friendship, news, food, and sometimes love.
    pub(super) fn meet(&mut self, i: usize, today: u32, rng: &mut Rng) {
        let here = self.plans[i].here as usize;
        let (from, to) = (self.roster_start[here], self.roster_start[here + 1]);
        if to - from < 2 {
            return;
        }
        // Mostly people they know, sometimes whoever is there.
        let familiar = self.bonds[i].all[(rng.next_bits() % BONDS as u64) as usize].id;
        let other = match self.find(familiar) {
            Some(other) if self.plans[other].here as usize == here => other,
            _ => {
                let pick = from + (rng.next_bits() % u64::from(to - from)) as u32;
                self.roster[pick as usize] as usize
            }
        };
        if other == i || self.plans[other].here as usize != here {
            return;
        }
        let (me, them) = (self.ids[i], self.ids[other]);
        let likeness = self.traits[i].likeness(self.traits[other]);
        // Those who cannot follow each other take longer to become friends.
        let (mine, theirs) = (self.tongues[i], self.tongues[other]);
        let follow = smoothstep(0.2, 0.7, mine.alike(theirs));
        let is_child = self.is_child(other, today);
        self.tongues[i].hear(theirs, false, rng);
        self.tongues[other].hear(mine, is_child, rng);
        let talking = self.plans[i].activity == Activity::Talk;
        let warmth = 0.03
            * likeness
            * (0.4 + 0.6 * follow)
            * (0.5 + self.traits[i].sociable)
            * if talking { 3.0 } else { 1.0 };
        let mine = self.bonds[i].warm(them, warmth);
        self.bonds[other].warm(me, warmth);
        self.bodies[i].lonely -= 0.008 + 0.016 * mine;
        self.bodies[other].lonely = (self.bodies[other].lonely - 0.008).max(0.0);

        self.share_food(i, other, mine, today, rng);
        if is_child {
            return;
        }
        // Each tells the other about one place they know.
        for (teller, hearer) in [(i, other), (other, i)] {
            if rng.unit() > 0.3 + 0.7 * follow {
                continue;
            }
            let slot = (rng.next_bits() % PLACES as u64) as usize;
            let place = self.memories[teller].places[slot];
            if place.region == 0 || (place.bounty < 0.6 && !place.prices.is_known()) {
                continue;
            }
            let news = Place { told_by: self.ids[teller], ..place };
            let fresher = self.memories[hearer]
                .of(place.region as usize - 1)
                .is_none_or(|known| known.seen + 90 < place.seen);
            if fresher {
                self.memories[hearer].learn(news, today);
            }
        }
        self.teach(i, other, mine, today);
        self.teach(other, i, mine, today);
        self.may_pair(i, other, mine, today, rng);
    }

    /// Skill passes from hand to hand, faster between friends.
    pub(super) fn teach(&mut self, from: usize, to: usize, bond: f32, today: u32) {
        let (master, pupil) = (self.livings[from], self.livings[to]);
        // Friends take each other out on the water.
        if master.seen.has(Idea::Boats) && bond > 0.4 {
            self.livings[to].seen.add(Idea::Boats);
        }
        if !master.is_farmer() || pupil.farming > master.farming * 0.7 {
            return;
        }
        let gain = 0.004 + 0.02 * bond * (0.4 + self.traits[to].curious);
        let living = &mut self.livings[to];
        living.farming += gain;
        if living.is_farmer() && !pupil.is_farmer() {
            living.taught_by = self.ids[from];
            self.remember_moment(to, today, Moment::Learned, self.ids[from]);
        }
    }

    /// Those with food to spare may feed those without.
    pub(super) fn share_food(
        &mut self,
        i: usize,
        other: usize,
        bond: f32,
        today: u32,
        rng: &mut Rng,
    ) {
        let need = 1.0 - self.bodies[other].stock;
        let dependents = f32::from(self.dependents[i]);
        let spare = self.bodies[i].stock - 1.0 - dependents;
        if need <= 0.0 || spare <= 0.5 {
            return;
        }
        let willing = 0.15 + 0.6 * self.traits[i].generous + 0.6 * bond;
        if rng.unit() > willing {
            return;
        }
        let gift = (spare * 0.5).min(2.5);
        self.bodies[i].stock -= gift;
        self.bodies[other].stock += gift;
        if self.bodies[other].hunger > 0.4 {
            let giver = self.ids[i];
            self.bonds[other].warm(giver, 0.3);
            self.remember_moment(other, today, Moment::WasFed, giver);
        }
    }

    /// Whether this person is grown, single and hoping to change that.
    pub(super) fn is_seeking(&self, i: usize, today: u32) -> bool {
        self.families[i].partner == NOBODY
            && (17 * YEAR..48 * YEAR).contains(&self.age_in_days(i, today))
    }

    /// Whether these two could become a couple that raises children.
    pub(super) fn could_pair(&self, i: usize, other: usize, today: u32) -> bool {
        let ages = [self.age_in_days(i, today), self.age_in_days(other, today)];
        self.families[i].bearer != self.families[other].bearer
            && self.is_seeking(i, today)
            && self.is_seeking(other, today)
            && ages[0].abs_diff(ages[1]) < 15 * YEAR
            && !self.lineage.are_close(self.ids[i], self.ids[other])
    }

    pub(super) fn has_prospect(&self, i: usize, today: u32) -> bool {
        self.neighbours_of(i).any(|other| self.could_pair(i, other, today))
    }

    pub(super) fn may_pair(
        &mut self,
        i: usize,
        other: usize,
        bond: f32,
        today: u32,
        rng: &mut Rng,
    ) {
        if bond < 0.25 || rng.unit() > 0.2 * bond || !self.could_pair(i, other, today) {
            return;
        }
        for (one, two) in [(i, other), (other, i)] {
            let partner = self.ids[two];
            self.families[one].partner = partner;
            self.bonds[one].add(Bond { id: partner, warmth: 0.8, tie: Tie::Partner });
            self.remember_moment(one, today, Moment::Paired, partner);
        }
    }
}
