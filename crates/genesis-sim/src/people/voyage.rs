//! Going to sea: in what, how it can end, and what it leads to.

use genesis_core::Rng;

use super::record::*;
use super::{People, Surroundings};
use crate::environment::REGION_CELLS;
use crate::ideas::{Idea, Ideas};
use crate::land::Land;
use crate::sea::Vessel;
use crate::works::Works;

/// Share of those whose boat goes down who reach a shore.
const WASHED_ASHORE: f32 = 0.35;
/// Days on foot from one region to the next, as people guess them.
const GUESS: f32 = 1.7;
/// Places closer than this are walked to where that is possible.
const STROLL: f32 = 3.0;

/// Whether two places are better joined by boat than on foot.
fn is_voyage(land: &Land, vessel: Vessel, from: usize, to: usize, regions: f32) -> bool {
    vessel > Vessel::None
        && land.is_by_the_sea(from)
        && land.is_by_the_sea(to)
        && (regions > STROLL || !land.is_joined(from, to))
}

/// How much more is caught from a boat than from the shore, and what share of
/// it is missed there. Boats go to where nobody has fished before.
pub(super) fn nets(land: &Land, region: usize, vessel: Vessel) -> (f32, f32) {
    if vessel > Vessel::None && land.is_coast(region) { (1.25, 0.12) } else { (1.0, 1.0) }
}

/// How long people think that a journey will take.
pub(super) fn guess_days(land: &Land, vessel: Vessel, from: usize, to: usize, regions: f32) -> f32 {
    if is_voyage(land, vessel, from, to, regions) {
        vessel.guess(regions).min(GUESS * regions)
    } else {
        GUESS * regions
    }
}

/// How much more than on foot can be brought along between two places.
pub(super) fn hold(land: &Land, vessel: Vessel, from: usize, to: usize) -> f32 {
    if is_voyage(land, vessel, from, to, land.distance(from, to)) { vessel.hold() } else { 1.0 }
}

impl People {
    /// What this person could go to sea in. They need to have seen how it is
    /// done, or to be where somebody knows.
    pub(super) fn vessel(&self, i: usize, works: &Works, here: usize) -> Vessel {
        let living = &self.livings[i];
        let home = living.home().map_or(0, |home| works.sites[home].ideas.0);
        Vessel::of(Ideas(living.seen.0 | home | works.sites[here].ideas.0))
    }

    /// Somebody who fishes may think of doing it from a boat. That takes no
    /// town, only a coast and time. A town learns it from those who can.
    pub(super) fn may_launch(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        today: u32,
        rng: &mut Rng,
    ) {
        let here = self.plans[i].here as usize;
        if !around.land.is_coast(here) {
            return;
        }
        let site = &mut around.works.sites[here];
        let seen = &mut self.livings[i].seen;
        if site.ideas.has(Idea::Boats) {
            seen.add(Idea::Boats);
        } else if seen.has(Idea::Boats) {
            if site.is_settlement() {
                site.ideas.add(Idea::Boats);
            }
        } else if seen
            .strike(Activity::Fish, self.traits[i].curious, rng.unit())
            .is_some_and(|idea| idea == Idea::Boats)
        {
            seen.add(Idea::Boats);
            around.realms.credit(Idea::Boats, site.realm, here, today);
            self.remember_moment(i, today, Moment::Devised, Idea::Boats as Id);
        }
    }

    /// Whether somebody is on the water between two coasts.
    pub fn is_afloat(&self, i: usize, land: &Land) -> bool {
        let plan = &self.plans[i];
        plan.next != plan.here && !land.is_beside(plan.here as usize, plan.next as usize)
    }

    /// What somebody can be seen in from the shore, if they are out on the
    /// water. Children sit in the boat of whoever they are with.
    pub fn aboard(&self, i: usize, land: &Land, works: &Works) -> Vessel {
        let body = &self.bodies[i];
        if land.is_dry(body.x, body.y) {
            return Vessel::None;
        }
        let vessel = self.vessel(i, works, self.plans[i].here as usize);
        if self.is_afloat(i, land) { vessel.max(Vessel::Boat) } else { vessel.min(Vessel::Boat) }
    }

    /// Everybody at sea meets the weather. Returns those who drown, in order.
    /// Children share the fate of whoever they are with.
    pub(super) fn brave_the_sea(&mut self, around: &Surroundings<'_>, today: u32) -> Vec<usize> {
        let Surroundings { land, environment, .. } = *around;
        let width = environment.width();
        let mut drowned = Vec::new();
        let mut saved = Vec::new();
        for i in 0..self.len() {
            if !self.is_afloat(i, land) {
                continue;
            }
            let child = self.is_child(i, today);
            let captain = if child { self.find(self.families[i].carer).unwrap_or(i) } else { i };
            if child && !self.is_afloat(captain, land) {
                continue;
            }
            let body = &self.bodies[captain];
            if land.is_dry(body.x, body.y) {
                continue;
            }
            let region = body.y as usize / REGION_CELLS * width + body.x as usize / REGION_CELLS;
            let gale = environment.gale(region);
            let vessel = self.vessel(captain, around.works, self.plans[captain].here as usize);
            let day = u64::from(self.ids[captain]) << 32 | u64::from(today);
            if self.storms.unit(day, 0) >= vessel.risk() * gale * gale {
                continue;
            }
            if self.storms.unit(day, 1) < WASHED_ASHORE {
                saved.push(i);
            } else {
                drowned.push(i);
            }
        }
        for i in saved {
            self.wash_ashore(i, land, today);
        }
        drowned
    }

    /// Puts somebody who lost their boat on the nearer of the two coasts.
    fn wash_ashore(&mut self, i: usize, land: &Land, today: u32) {
        let (plan, body) = (&mut self.plans[i], &mut self.bodies[i]);
        let far = |region: u32| {
            let camp = land.regions[region as usize].camp;
            genesis_core::math::length(camp[0] - body.x, camp[1] - body.y)
        };
        let shore = if far(plan.here) < far(plan.next) { plan.here } else { plan.next };
        (plan.here, plan.goal, plan.next, plan.since) = (shore, shore, shore, today);
        if plan.activity != Activity::Follow {
            plan.activity = Activity::Rest;
        }
        [body.x, body.y] = land.regions[shore as usize].camp;
        body.health = (body.health - 0.3).max(0.1);
        body.stock = 0.0;
        self.livings[i].cargo = Cargo::default();
        self.remember_moment(i, today, Moment::Shipwrecked, NOBODY);
    }

    /// Comes ashore. The first time in another country is something to tell of.
    pub(super) fn land_on(&mut self, i: usize, land: &Land, from: usize, today: u32) {
        self.this_year.voyages += 1;
        let here = self.plans[i].here as usize;
        let before = |event: &Event| event.moment == Moment::Crossed;
        if !land.is_joined(from, here) && !self.stories[i].iter().any(before) {
            self.remember_moment(i, today, Moment::Crossed, NOBODY);
        }
    }

    /// A new settlement knows from the start what its founder has seen.
    pub(super) fn bring_ideas(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) {
        let here = self.plans[i].here as usize;
        around.works.sites[here].ideas.learn_all(self.livings[i].seen);
        // It makes history if it stands where nobody could have walked to.
        let (mut alone, mut others) = (true, false);
        for (region, _) in around.works.settlements().filter(|&(region, _)| region != here) {
            alone &= !around.land.is_joined(region, here);
            others = true;
        }
        if alone && others && around.works.sites[here].ideas.has(Idea::Boats) {
            around.realms.land_on(band_of(self.ids[i]), here, today);
        }
    }
}

#[cfg(test)]
mod tests {
    use genesis_worldgen::{World, WorldParams};

    use super::*;
    use crate::Simulation;

    /// A small world of islands whose people have always had boats.
    fn seafarers() -> (World, Simulation) {
        let params = WorldParams { width: 512, height: 320, islands: 1.0, ..WorldParams::new(77) };
        let world = World::generate(params);
        let mut simulation = Simulation::new(&world);
        for living in &mut simulation.people.livings {
            living.seen.add(Idea::Boats);
        }
        (world, simulation)
    }

    fn at_sea(simulation: &Simulation) -> usize {
        let people = &simulation.people;
        (0..people.len()).filter(|&i| people.is_afloat(i, &simulation.land)).count()
    }

    #[test]
    fn people_with_boats_reach_other_shores() {
        let (_, mut simulation) = seafarers();
        let first = simulation.people.plans[0].here as usize;
        simulation.advance(360 * 15);
        let people = &simulation.people;
        assert!(people.history.iter().any(|year| year.voyages > 0));
        let crossed = |story: &Story| story.iter().any(|event| event.moment == Moment::Crossed);
        assert!(people.stories.iter().any(crossed), "nobody left the island of {first}");
        assert!(simulation.roads.sea_lanes().count() > 0);
    }

    #[test]
    fn a_save_from_the_middle_of_a_voyage_goes_on_the_same() {
        let (world, mut simulation) = seafarers();
        while at_sea(&simulation) == 0 {
            simulation.advance(1);
            assert!(simulation.tick() < 360 * 15, "nobody went to sea");
        }
        let mut restored = Simulation::restore(&world, &simulation.snapshot()).unwrap();
        simulation.advance(200);
        restored.advance(200);
        assert_eq!(simulation.hash(), restored.hash());
    }

    #[test]
    fn nobody_leaves_their_shore_without_a_boat() {
        let (_, mut simulation) = seafarers();
        for living in &mut simulation.people.livings {
            living.seen = Ideas::default();
        }
        let knows = |simulation: &Simulation| {
            simulation.people.livings.iter().any(|living| living.seen.has(Idea::Boats))
        };
        for _ in 0..720 {
            simulation.advance(1);
            assert!(knows(&simulation) || at_sea(&simulation) == 0);
        }
    }

    #[test]
    fn a_wreck_leaves_people_on_a_shore() {
        let (_, mut simulation) = seafarers();
        while at_sea(&simulation) == 0 {
            simulation.advance(1);
        }
        let land = simulation.land.clone();
        let i =
            (0..simulation.people.len()).find(|&i| simulation.people.is_afloat(i, &land)).unwrap();
        let today = simulation.today();
        simulation.people.wash_ashore(i, &land, today);
        let (plan, body) = (simulation.people.plans[i], simulation.people.bodies[i]);
        assert!(!simulation.people.is_afloat(i, &land));
        assert!(land.regions[plan.here as usize].is_habitable() && land.is_dry(body.x, body.y));
        assert!(body.health > 0.0);
    }
}
