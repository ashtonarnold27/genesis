//! How a person decides what to do: a Utility AI.
//!
//! Every option is scored as a plain sum of considerations. Each need pulls
//! harder the worse it gets, character bends the weights, and what a person
//! remembers stands in for the truth about places out of sight. A sum is
//! simpler than the usual product of curves, and it can be shown to a person
//! as it is: these things spoke for it, and these against.

use genesis_core::math::smoothstep;

use super::People;
use super::record::*;
use crate::ecology::Ecology;
use crate::environment::Environment;
use crate::land::Land;

/// A day's food that counts as doing well.
const GOOD_DAY: f32 = 3.0;
/// The furthest journey anyone plans, in regions.
const REACH: f32 = 9.0;

/// Everything a decision may look at.
pub struct Scene<'a> {
    pub land: &'a Land,
    pub ecology: &'a Ecology,
    pub environment: &'a Environment,
    pub today: u32,
}

impl Scene<'_> {
    pub fn bounty(&self, region: usize) -> f32 {
        self.ecology.bounty(region, self.environment.temperature(region))
    }

    /// How easily drinking water is found, from 0 to 1.
    pub fn water(&self, region: usize) -> f32 {
        if self.land.regions[region].fresh_water {
            1.0
        } else {
            self.environment.surface_water(region)
        }
    }

    /// What a region looks like from the next one over: how green it is, and
    /// whether there is water, but not how much game or fish it holds.
    fn glimpse(&self, region: usize) -> f32 {
        let green = self.environment.greenness().data()[region];
        GOOD_DAY * (0.18 + 0.42 * green) * self.land.regions[region].land
    }
}

/// How strongly this person wants food, from 0 to a little over 1.
///
/// Wanting starts well before hunger does: a careful person gathers while the
/// pack is still half full, and a parent gathers for more than one.
pub fn want_of_food(body: &Body, traits: &Traits, dependents: f32) -> f32 {
    let goal = store_goal(traits, dependents);
    let shortfall = (1.0 - body.stock / goal).clamp(0.0, 1.0);
    0.75 * shortfall * shortfall + 0.12 * shortfall + 0.8 * body.hunger
}

/// Days of food that this person likes to have at hand.
pub fn store_goal(traits: &Traits, dependents: f32) -> f32 {
    (4.0 + 6.0 * (1.0 - traits.bold)) * (1.0 + 0.5 * dependents)
}

impl People {
    /// Weighs up everything that person `i` could do now.
    pub(super) fn decide(&self, scene: &Scene<'_>, i: usize) -> Decision {
        let (body, traits, plan) = (&self.bodies[i], &self.traits[i], &self.plans[i]);
        let here = plan.here as usize;
        let region = &scene.land.regions[here];
        let temperature = scene.environment.temperature(here);
        let dependents = f32::from(self.dependents[i]);

        let food = want_of_food(body, traits, dependents);
        // Where to live is a longer question than what to eat today.
        let food_ahead = food.max(0.30 + 0.05 * dependents);
        let thirst = 2.2 * body.thirst * body.thirst;
        let cold = 1.7 * body.cold * body.cold;
        let tired = 1.3 * body.fatigue * body.fatigue;
        let lonely = body.lonely * body.lonely * (0.45 + traits.sociable);
        let restless = body.restless * body.restless * (0.25 + 1.35 * traits.curious);
        let caution = 1.3 - traits.bold;

        let mut decision = Decision { day: scene.today, ..Default::default() };
        let mut weigh = |option: Choice| {
            let same = option.activity == plan.activity && option.goal == plan.goal;
            let resolve = if !same {
                0.0
            } else if option.activity.is_journey() {
                0.16
            } else {
                0.03
            };
            decision.consider(option.because(Reason::Resolve, resolve));
        };
        let start = |activity: Activity, goal: usize| Choice {
            activity,
            goal: goal as u32,
            ..Default::default()
        };

        // Things to do here.
        weigh(start(Activity::Rest, here).because(Reason::Rest, 0.05 + tired));
        let work = [
            (Activity::Forage, scene.ecology.forage_yield(here), 0.03, 0.0),
            (Activity::Hunt, scene.ecology.hunt_yield(here), 0.06, 0.07),
            (Activity::Fish, scene.ecology.fish_yield(here, temperature), 0.02, 0.01),
        ];
        for (activity, bounty, effort, danger) in work {
            if bounty > 0.05 {
                weigh(
                    start(activity, here)
                        .because(Reason::Food, food * bounty / GOOD_DAY)
                        .because(Reason::Effort, -effort - 0.35 * tired)
                        .because(Reason::Danger, -danger * caution),
                );
            }
        }
        if body.cold > 0.05 {
            weigh(
                start(Activity::KeepWarm, here)
                    .because(Reason::Warmth, cold * (0.35 + 0.65 * region.wood))
                    .because(Reason::Rest, 0.3 * tired),
            );
        }
        if self.crowd[here] > 1 {
            weigh(
                start(Activity::Talk, here)
                    .because(Reason::Company, lonely)
                    .because(Reason::Rest, 0.3 * tired),
            );
        }

        // Places to go.
        let here_bounty = scene.bounty(here);
        let here_water = scene.water(here);
        let here_warmth = scene.environment.usual_temperature(here);
        let company = self.whereabouts(i);
        let near_here = company.pull(scene.land, here);
        // Someone single looks for people they might share a life with.
        let hopes = if self.is_seeking(i, scene.today) && !self.has_prospect(i, scene.today) {
            0.6
        } else {
            0.0
        };
        let journey = |activity: Activity, goal: usize, days: f32, bounty: f32, water: f32| {
            let patience = 1.0 / (1.0 + 0.13 * days);
            let gain = (bounty - here_bounty) / GOOD_DAY;
            let warmer = scene.environment.usual_temperature(goal) - here_warmth;
            let bitter = smoothstep(-4.0, -22.0, temperature);
            start(activity, goal)
                .because(Reason::Food, food_ahead * gain * patience)
                .because(Reason::Water, (thirst + 0.10) * (water - here_water) * patience)
                .because(Reason::Warmth, (cold + 0.05) * (warmer / 9.0).clamp(-1.0, 1.0) * patience)
                .because(
                    Reason::Company,
                    (company.pull(scene.land, goal) - near_here)
                        * (0.22 + 0.30 * traits.sociable)
                        * patience,
                )
                .because(Reason::Effort, -0.035 * days - 0.04 - 0.5 * tired - 0.03 * dependents)
                .because(Reason::Danger, -(0.02 + 0.25 * bitter) * caution)
        };
        let memory = &self.memories[i];
        for place in &memory.places {
            let Some(goal) = place.at().filter(|&goal| goal != here) else { continue };
            let regions = scene.land.distance(here, goal);
            if regions > REACH {
                continue;
            }
            let days = regions * 1.7;
            let trust = place.trust(scene.today);
            let gathering = place.people / (place.people + 6.0);
            weigh(
                journey(Activity::Travel, goal, days, place.bounty * trust, place.water)
                    .because(Reason::Company, hopes * gathering * trust / (1.0 + 0.1 * days)),
            );
        }
        for (goal, days) in scene.land.ways(here) {
            let known = memory.of(goal).map_or(0.0, |place| place.trust(scene.today));
            if known > 0.45 {
                continue;
            }
            let option =
                journey(Activity::Explore, goal, days, scene.glimpse(goal), scene.water(goal))
                    .because(Reason::Curiosity, restless * (1.0 - known))
                    .because(Reason::Danger, -0.05 * caution);
            weigh(option);
        }
        // Follow someone dear to where they went, even to an unknown place.
        for dear in company.iter().filter(|dear| dear.warmth > 0.45) {
            let goal = dear.now as usize;
            let regions = scene.land.distance(here, goal);
            if goal != here && regions <= REACH && memory.of(goal).is_none() {
                weigh(journey(
                    Activity::Travel,
                    goal,
                    regions * 1.7,
                    here_bounty * 0.8,
                    scene.water(goal).min(here_water),
                ));
            }
        }
        decision
    }

    /// Where the people that person `i` cares about are, or are going.
    fn whereabouts(&self, i: usize) -> Company {
        let here = self.plans[i].here;
        let mut company = Company::default();
        for bond in self.bonds[i].iter() {
            let Some(other) = self.find(bond.id) else { continue };
            let plan = &self.plans[other];
            let bound = if plan.activity.is_journey() { plan.goal } else { plan.here };
            company.dear[company.count] = Dear {
                bound,
                now: plan.here,
                warmth: bond.warmth,
                tie: bond.tie,
                // Couples expect to go together. If the other one stays after
                // all, the pull turns round and brings the first one back.
                comes_along: bond.tie == Tie::Partner && bound == here,
            };
            company.count += 1;
        }
        company
    }
}

#[derive(Clone, Copy, Default)]
struct Dear {
    bound: u32,
    now: u32,
    warmth: f32,
    tie: Tie,
    comes_along: bool,
}

#[derive(Default)]
struct Company {
    dear: [Dear; BONDS],
    count: usize,
}

impl Company {
    fn iter(&self) -> impl Iterator<Item = &Dear> {
        self.dear[..self.count].iter()
    }

    /// How much of the company they care about is at a place, or on the way
    /// there. Bands hold together, and split, through this alone.
    fn pull(&self, land: &Land, region: usize) -> f32 {
        let (mut closest, mut pull) = (0.0, 0.0);
        for dear in self.iter() {
            let apart =
                if dear.comes_along { 0.0 } else { land.distance(dear.bound as usize, region) };
            let pulled = dear.warmth * (1.0 - apart / 2.5).max(0.0);
            match dear.tie {
                Tie::Partner => closest += 1.7 * pulled,
                Tie::Child | Tie::Parent => pull += 1.2 * pulled,
                Tie::Friend | Tie::Sibling => pull += 0.8 * pulled,
            }
        }
        // Some company is wonderful, and a crowd is no better. A partner is
        // another matter.
        closest + pull / (1.0 + 0.3 * pull)
    }
}
