//! Being alive: hunger and cold, birth, death, and the lists that keep count.

use genesis_core::Rng;
use genesis_core::math::smoothstep;

use super::mind::store_goal;
use super::record::*;
use super::tongue::Tongue;
use super::{Birth, Cause, OLDEST, People, Surroundings, YEAR};
use crate::civics::Civic;
use crate::ideas::Idea;
use crate::works::Works;

impl People {
    /// Lets the day take its toll: food, water, weather and mood.
    pub(super) fn feel(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) {
        let here = self.plans[i].here as usize;
        let years = self.age_in_days(i, today) as f32 / YEAR as f32;
        let appetite = 0.25 + 0.75 * smoothstep(0.0, 15.0, years);
        let traits = self.traits[i];
        let company = self.crowd[here];
        let child = self.is_child(i, today);

        // Couples in one place keep one pack.
        if self.families[i].bearer
            && let Some(partner) = self.find(self.families[i].partner)
            && self.plans[partner].here as usize == here
        {
            let half = 0.5 * (self.bodies[i].stock + self.bodies[partner].stock);
            self.bodies[i].stock = half;
            self.bodies[partner].stock = half;
        }
        // Whoever lives by a store eats from it before touching their pack.
        let site = &mut around.works.sites[here];
        let settled = !self.plans[i].activity.is_journey();
        if site.store > 0.0 && settled && self.bodies[i].stock < 3.0 {
            let wanted = 3.0 - self.bodies[i].stock;
            self.bodies[i].stock += site.draw(wanted.min(appetite * 2.0));
        }
        let roof = site.shelter(f32::from(company));
        let rites = if site.has(Civic::Temple) { 0.004 } else { 0.0 };
        let (dressed, fire) = site.comfort(f32::from(company));

        // Children eat from their carer's pack once their own is empty.
        if child
            && self.bodies[i].stock < appetite
            && let Some(carer) = self.find(self.families[i].carer)
        {
            let given = (appetite - self.bodies[i].stock).min(self.bodies[carer].stock).max(0.0);
            self.bodies[carer].stock -= given;
            self.bodies[i].stock += given;
        }

        let water = around.scene(today).water(here);
        let temperature = around.environment.temperature(here);
        // When there is too little, a carer leaves the children their part.
        let part = 1.0 / (1.0 + 0.6 * f32::from(self.dependents[i]));
        let body = &mut self.bodies[i];
        let eaten = appetite.min(body.stock * part.max(if body.hunger > 0.7 { 0.5 } else { 0.0 }));
        body.stock -= eaten;
        // Food beyond a few days' worth slowly spoils.
        body.stock -= 0.02 * (body.stock - 4.0).max(0.0);
        let fed = eaten / appetite;
        body.hunger += 0.045 * (1.0 - fed) - 0.10 * (fed - 0.6).max(0.0);
        body.thirst += 0.26 * (1.0 - water) - 0.5 * water;
        let chill = ((3.0 - temperature) / 30.0).clamp(0.0, 1.5);
        // Clothes, huddling and a shared fire take the edge off.
        let shelter = 0.055
            + 0.02 * f32::from(company.min(6)) / 6.0
            + 0.12 * roof
            + 0.03 * dressed
            + 0.02 * fire;
        body.cold += 0.20 * chill - shelter;
        body.fatigue -= 0.045;
        body.lonely += 0.022 * (0.4 + traits.sociable) - 0.0015 * f32::from(company.min(4)) - rites;
        body.restless += 0.005 * (0.3 + 1.2 * traits.curious);
        if child {
            body.lonely -= 0.02;
        }
        for need in [
            &mut body.hunger,
            &mut body.thirst,
            &mut body.cold,
            &mut body.fatigue,
            &mut body.lonely,
            &mut body.restless,
        ] {
            *need = need.clamp(0.0, 1.0);
        }
        let harm = 0.05 * smoothstep(0.75, 1.0, body.hunger)
            + 0.30 * smoothstep(0.75, 1.0, body.thirst)
            + 0.10 * smoothstep(0.75, 1.0, body.cold);
        body.health = (body.health - harm + 0.008 * (1.0 - body.hunger)).min(1.0);

        let body = *body;
        for (level, moment) in [
            (body.hunger, Moment::Starving),
            (body.thirst, Moment::Parched),
            (body.cold, Moment::Freezing),
        ] {
            if level > 0.8 {
                self.remember_moment(i, today, moment, NOBODY);
            }
        }
    }

    pub(super) fn may_die(
        &self,
        i: usize,
        around: &Surroundings<'_>,
        today: u32,
        rng: &mut Rng,
    ) -> Option<Cause> {
        let body = &self.bodies[i];
        let here = self.plans[i].here as usize;
        if body.health <= 0.0 {
            // Only a battle strikes anybody down this fast.
            if body.health < -0.5 && around.realms.is_embattled(here) {
                return Some(Cause::War);
            }
            let mut worst = (0.5, Cause::Injury);
            for (level, cause) in [
                (body.hunger, Cause::Hunger),
                (body.thirst, Cause::Thirst),
                (body.cold, Cause::Cold),
            ] {
                if level > worst.0 {
                    worst = (level, cause);
                }
            }
            return Some(worst.1);
        }
        let years = (self.age_in_days(i, today) / YEAR) as usize;
        // Sickness needs neighbours: some in the same place, and more within a
        // day's walk. A crowded country is slowed down by this, not a new one.
        let near = f32::from(self.crowd[here]);
        let close: f32 = around.land.ways(here).map(|(next, _)| f32::from(self.crowd[next])).sum();
        let sickness = near / (near + 45.0) + 4.0 * close / (close + 260.0);
        let site = &around.works.sites[here];
        let sickness =
            sickness * site.ideas.times(Idea::Medicine, 0.7) * site.with(Civic::Wells, 0.65);
        // A dry bed and a stove do more for health than anything else.
        let housed = 1.0 - 0.45 * site.shelter(near);
        let frail = housed * (1.0 + sickness) + 2.0 * (1.0 - body.health);
        let chance = self.mortality[years.min(OLDEST)] * frail / YEAR as f32;
        (rng.unit() < chance || years > OLDEST).then_some(if years >= 60 {
            Cause::Age
        } else {
            Cause::Illness
        })
    }

    /// Whether this person has a child today, and with whom.
    pub(super) fn may_bear(
        &self,
        i: usize,
        works: &Works,
        today: u32,
        rng: &mut Rng,
    ) -> Option<usize> {
        let family = self.families[i];
        let age = self.age_in_days(i, today);
        if !family.bearer || family.partner == NOBODY || !(17 * YEAR..43 * YEAR).contains(&age) {
            return None;
        }
        let body = &self.bodies[i];
        let rested = today.saturating_sub(family.last_birth) > YEAR * 3 / 2;
        if !rested || body.hunger > 0.25 || body.health < 0.7 {
            return None;
        }
        // Thin times bring fewer children.
        let here = self.plans[i].here as usize;
        let shared = works.sites[here].store / f32::from(self.crowd[here].max(1));
        let goal = store_goal(&self.traits[i], 0.6 * f32::from(self.dependents[i]));
        let plenty = smoothstep(0.1, 0.7, (body.stock + 0.3 * shared) / goal);
        let fading = 1.0 - 0.7 * smoothstep(34.0, 43.0, age as f32 / YEAR as f32);
        if rng.unit() > plenty * fading / 210.0 {
            return None;
        }
        let partner = self.find(family.partner)?;
        (self.plans[partner].here == self.plans[i].here).then_some(partner)
    }

    pub(super) fn bear(&mut self, mother: usize, father: usize, today: u32) {
        let (mother_id, father_id) = (self.ids[mother], self.ids[father]);
        let id = self.next_id(band_of(mother_id));
        let mut rng = self.chance.rng(u64::from(id) << 32);
        let (a, b) = (self.traits[mother].to_array(), self.traits[father].to_array());
        let traits = Traits::from_array(std::array::from_fn(|k| {
            // Somewhere between the parents, give or take.
            let share = rng.unit();
            let drift = (rng.unit() + rng.unit() - 1.0) * 0.32;
            (a[k] + (b[k] - a[k]) * share + drift).clamp(0.0, 1.0)
        }));
        let mut bonds = Bonds::default();
        bonds.add(Bond { id: mother_id, warmth: 0.9, tie: Tie::Parent });
        bonds.add(Bond { id: father_id, warmth: 0.8, tie: Tie::Parent });
        let siblings: Vec<Id> = self.bonds[mother]
            .iter()
            .filter(|bond| bond.tie == Tie::Child)
            .map(|bond| bond.id)
            .collect();
        for &sibling in siblings.iter().take(3) {
            bonds.add(Bond { id: sibling, warmth: 0.5, tie: Tie::Sibling });
            if let Some(k) = self.find(sibling) {
                self.bonds[k].add(Bond { id, warmth: 0.5, tie: Tie::Sibling });
            }
        }
        for parent in [mother, father] {
            self.bonds[parent].add(Bond { id, warmth: 0.9, tie: Tie::Child });
            self.remember_moment(parent, today, Moment::HadChild, id);
        }
        self.families[mother].last_birth = today;
        self.this_year.births += 1;
        let place = self.bodies[mother];
        let plan = Plan { activity: Activity::Follow, ..self.plans[mother] };
        let family = Family {
            born: today,
            bearer: rng.unit() < 0.5,
            partner: NOBODY,
            carer: mother_id,
            last_birth: 0,
        };
        let tongue = Tongue::learnt(self.tongues[mother], self.tongues[father], &mut rng);
        self.lineage.add(id, Birth::new(mother_id, father_id, today, band_of(id), tongue.sounds()));
        let body = Body { x: place.x, y: place.y, health: 1.0, ..Body::default() };
        self.admit(id, body, traits, tongue, family, plan, bonds);
        let newest = self.len() - 1;
        self.remember_moment(newest, today, Moment::Born, mother_id);
    }

    pub(super) fn next_id(&mut self, band: u32) -> Id {
        self.born_so_far += 1;
        (self.born_so_far << 3) | band
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn admit(
        &mut self,
        id: Id,
        body: Body,
        traits: Traits,
        tongue: Tongue,
        family: Family,
        plan: Plan,
        bonds: Bonds,
    ) {
        self.ids.push(id);
        self.bodies.push(body);
        self.traits.push(traits);
        self.families.push(family);
        self.livings.push(Living::default());
        self.plans.push(plan);
        self.decisions.push(Decision::default());
        self.memories.push(Memory::default());
        self.bonds.push(bonds);
        self.stories.push(Story::default());
        self.tongues.push(tongue);
        self.dependents.push(0);
        self.seat(self.len() - 1);
    }

    pub(super) fn seat(&mut self, i: usize) {
        let birth = (self.ids[i] >> 3) as usize;
        if birth >= self.seats.len() {
            self.seats.resize(birth + 1, 0);
        }
        self.seats[birth] = i as u32;
    }

    /// Lets go of what a dying person carried and held.
    fn release(&mut self, i: usize) {
        let heir = self.neighbours_of(i).next();
        if let Some(heir) = heir {
            self.bodies[heir].stock += self.bodies[i].stock;
        }
    }

    /// Counts the dead, passes on what they had, and buries them.
    pub(super) fn lose(&mut self, dead: &[(usize, Cause)], today: u32) {
        for &(i, cause) in dead {
            self.this_year.deaths[cause as usize] += 1;
            self.lineage.end(self.ids[i], today, cause);
            self.release(i);
        }
        self.bury(dead);
    }

    pub(super) fn bury(&mut self, leaving: &[(usize, Cause)]) {
        fn drop_at<T>(items: &mut Vec<T>, leaving: &[(usize, Cause)]) {
            let mut next = leaving.iter().map(|&(i, _)| i).peekable();
            let mut i = 0;
            items.retain(|_| {
                let gone = next.next_if_eq(&i).is_some();
                i += 1;
                !gone
            });
        }
        drop_at(&mut self.ids, leaving);
        drop_at(&mut self.bodies, leaving);
        drop_at(&mut self.traits, leaving);
        drop_at(&mut self.families, leaving);
        drop_at(&mut self.livings, leaving);
        drop_at(&mut self.plans, leaving);
        drop_at(&mut self.decisions, leaving);
        drop_at(&mut self.memories, leaving);
        drop_at(&mut self.bonds, leaving);
        drop_at(&mut self.stories, leaving);
        drop_at(&mut self.tongues, leaving);
        drop_at(&mut self.dependents, leaving);
        (0..self.len()).for_each(|i| self.seat(i));
    }
}
