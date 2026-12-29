//! How a person decides what to do: a Utility AI.
//!
//! Every option is scored as a plain sum of considerations. Each need pulls
//! harder the worse it gets, character bends the weights, and what a person
//! remembers stands in for the truth about places out of sight. A sum is
//! simpler than the usual product of curves, and it can be shown to a person
//! as it is: these things spoke for it, and these against.

use std::cell::Cell;

use genesis_core::math::{length, smoothstep};

use super::record::*;
use super::voyage::{guess_days, hold, nets};
use super::{People, YEAR};
use crate::ecology::Ecology;
use crate::environment::Environment;
use crate::ideas::Idea;
use crate::land::Land;
use crate::market::best_deal;
use crate::realms::Realms;
use crate::sea::Vessel;
use crate::works::{FieldWork, Works, growing};

/// A day's food that counts as doing well.
const GOOD_DAY: f32 = 3.0;
/// The furthest journey anyone plans, in regions.
const REACH: f32 = 9.0;
/// The same for traders, who know that there is something at the other end.
const TRADE_REACH: f32 = 13.0;
/// How much more curious people are about shores that no path leads to.
const ABROAD: f32 = 2.4;
/// How much further people plan who have a boat to go in.
const BY_SEA: f32 = 2.0;
/// The most that worth can count for, in good days. Nobody lets a high price
/// come before hunger.
const MOST_WORTH: f32 = 1.3;
/// How much somebody on the way would rather go on than turn round.
const RESOLVE: f32 = 0.16;
/// Allows for rounding where a score is only estimated.
const MARGIN: f32 = 1e-3;
/// Days of food that a day's making has to bring before it is worth starting.
const IDLE: f32 = 0.6;

/// Everything a decision may look at.
pub struct Scene<'a> {
    pub land: &'a Land,
    pub ecology: &'a Ecology,
    pub environment: &'a Environment,
    pub works: &'a Works,
    pub realms: &'a Realms,
    pub today: u32,
}

impl Scene<'_> {
    /// The food to be had in a day's work, from the wild or from stores that
    /// `people` already share.
    pub fn bounty(&self, region: usize, people: f32, vessel: Vessel) -> f32 {
        let temperature = self.environment.temperature(region);
        let (catch, _) = nets(self.land, region, vessel);
        let wild = self.ecology.bounty(region, temperature, catch);
        let supply = self.works.sites[region].supply(&self.land.regions[region]);
        let each = supply / (people + 3.0);
        wild.max(1.25 * GOOD_DAY * each / (each + 110.0))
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
pub fn want_of_food(body: &Body, traits: &Traits, dependents: f32, shared: f32) -> f32 {
    let goal = store_goal(traits, dependents);
    let shortfall = (1.0 - (body.stock + shared) / goal).clamp(0.0, 1.0);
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

        let site = &scene.works.sites[here];
        let people = f32::from(self.crowd[here]);
        // What is in the common store counts, as far as it goes round.
        let shared = (site.store / people.max(1.0)).min(30.0);
        let food = want_of_food(body, traits, dependents, shared);
        // Where to live is a longer question than what to eat today.
        let food_ahead = food.max(0.30 + 0.05 * dependents);
        let thirst = 2.2 * body.thirst * body.thirst;
        let cold = 1.7 * body.cold * body.cold;
        let tired = 1.3 * body.fatigue * body.fatigue;
        let lonely = body.lonely * body.lonely * (0.45 + traits.sociable);
        let restless = body.restless * body.restless * (0.25 + 1.35 * traits.curious);
        let caution = 1.3 - traits.bold;

        let mut decision = Decision { day: scene.today, ..Default::default() };
        // What an option has to beat to be worth keeping.
        let bar = Cell::new(f32::NEG_INFINITY);
        let mut weigh = |option: Choice| {
            let same = option.activity == plan.activity && option.goal == plan.goal;
            let resolve = if !same {
                0.0
            } else if option.activity.is_journey() {
                RESOLVE
            } else {
                0.03
            };
            let option = option.because(Reason::Resolve, resolve);
            // Adding up the reasons takes longer than anything else here, so
            // it is done once, and most options are worse than all that were kept.
            if option.score() > bar.get() {
                decision.consider(option);
                bar.set(decision.bar());
            }
        };
        let start = |activity: Activity, goal: usize| Choice {
            activity,
            goal: goal as u32,
            ..Default::default()
        };

        // Things to do here.
        weigh(start(Activity::Rest, here).because(Reason::Rest, 0.05 + tired));
        let vessel = self.vessel(i, scene.works, here);
        let (catch, _) = nets(scene.land, here, vessel);
        let work = [
            (Activity::Forage, scene.ecology.forage_yield(here), 0.03, 0.0),
            (Activity::Hunt, scene.ecology.hunt_yield(here), 0.06, 0.07),
            (Activity::Fish, catch * scene.ecology.fish_yield(here, temperature), 0.02, 0.01),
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

        // Things to do for later.
        let living = &self.livings[i];
        let foresight = 0.30 + 0.35 * traits.diligent;
        if living.is_farmer()
            && let Some((work, bounty)) =
                site.work(region, growing(region, scene.environment, here))
        {
            // A village stops when next year is taken care of, with what others
            // come to fetch.
            let year = people * 0.75 * 360.0 + site.exports();
            let need = match work {
                FieldWork::Harvest => 1.0,
                FieldWork::Sow => (1.0 - site.supply(region) / (1.3 * year)).max(0.0),
                FieldWork::Clear => (1.0 - site.fields * site.plot(region) / (1.5 * year)).max(0.0),
            };
            weigh(
                start(Activity::Farm, here)
                    .because(
                        Reason::Future,
                        foresight * (0.5 + 0.5 * living.farming) * need * bounty / GOOD_DAY,
                    )
                    .because(Reason::Effort, -0.05 - 0.35 * tired),
            );
        }
        let roofless = 1.0 - site.shelter(people + 2.0);
        if let Some((_, need)) = site.missing(people) {
            weigh(
                start(Activity::Build, here)
                    .because(Reason::Home, 0.30 * need * (0.5 + traits.diligent) * (1.0 - roofless))
                    .because(Reason::Effort, -0.06 - 0.35 * tired),
            );
        }
        if roofless > 0.0 && (site.fields > 0.0 || site.homes > 0.0) {
            weigh(
                start(Activity::Build, here)
                    .because(Reason::Home, 0.62 * roofless * (0.5 + traits.diligent))
                    .because(Reason::Warmth, cold * 0.4 * roofless)
                    .because(Reason::Effort, -0.06 - 0.35 * tired),
            );
        }

        if site.is_settlement() {
            for (good, activity) in Activity::CRAFTS {
                let effort = site.knack(people) * (0.5 + 0.5 * living.crafts[good as usize - 1]);
                let worth = site.worth_of_making(good, region, scene.works.lodes[here], effort);
                // Nobody piles up what is worth next to nothing.
                let worth = worth - IDLE;
                if worth > 0.0 {
                    weigh(
                        start(activity, here)
                            .because(Reason::Worth, foresight * (worth / GOOD_DAY).min(MOST_WORTH))
                            .because(Reason::Effort, -0.05 - 0.35 * tired),
                    );
                }
            }
        }

        // Places to go.
        let here_bounty = scene.bounty(here, people, vessel);
        let here_water = scene.water(here);
        let here_warmth = scene.environment.usual_temperature(here);
        let company = self.whereabouts(i, scene.land);
        let near_here = company.pull(scene.land, here);
        let most_company = (company.most() - near_here).max(0.0);
        // Someone single looks for people they might share a life with.
        let hopes = if self.is_seeking(i, scene.today) && !self.has_prospect(i, scene.today) {
            // The longer it takes, the more it is worth leaving home for.
            let grown = self.age_in_days(i, scene.today) as f32 / YEAR as f32;
            0.6 + 0.8 * smoothstep(17.0, 25.0, grown)
        } else {
            0.0
        };
        // A large place offers work and company that a hamlet does not.
        let ambition = 0.16 + 0.50 * traits.bold;
        let bustle = |people: f32| smoothstep(40.0, 900.0, people).sqrt();
        let here_bustle = bustle(people);
        // Leaving a home costs something, and going back to it is worth as much.
        let attached = |place: usize| {
            if living.home() == Some(place) {
                0.16 + 0.14 * scene.works.sites[place].shelter(people) - 0.10 * traits.curious
            } else {
                0.0
            }
        };
        let bitter = smoothstep(-4.0, -22.0, temperature);
        // Most journeys are not worth making, so an estimate that is never too
        // low comes first. It takes the best company as given, because where
        // everybody is takes long to work out.
        let hopeless = |goal: usize, days: f32, bounty: f32, water: f32, extra: f32| {
            let patience = 1.0 / (1.0 + 0.13 * days);
            let warmer = scene.environment.usual_temperature(goal) - here_warmth;
            let most = food_ahead * (bounty - here_bounty) / GOOD_DAY
                + (thirst + 0.10) * (water - here_water)
                + (cold + 0.05) * (warmer / 9.0).clamp(-1.0, 1.0)
                + most_company * (0.22 + 0.30 * traits.sociable)
                + (attached(goal) - attached(here));
            let costs = 0.035 * days
                + 0.04
                + 0.5 * tired
                + 0.03 * dependents
                + (0.02 + 0.25 * bitter) * caution;
            let resolve = if plan.goal == goal as u32 { RESOLVE } else { 0.0 };
            most * patience + extra + resolve - costs + MARGIN < bar.get()
        };
        let journey = |activity: Activity, goal: usize, days: f32, bounty: f32, water: f32| {
            let patience = 1.0 / (1.0 + 0.13 * days);
            let gain = (bounty - here_bounty) / GOOD_DAY;
            let warmer = scene.environment.usual_temperature(goal) - here_warmth;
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
                .because(Reason::Home, (attached(goal) - attached(here)) * patience)
                .because(Reason::Effort, -0.035 * days - 0.04 - 0.5 * tired - 0.03 * dependents)
                .because(Reason::Danger, -(0.02 + 0.25 * bitter) * caution)
        };
        let memory = &self.memories[i];
        let by_sea = vessel > Vessel::None && scene.land.is_by_the_sea(here);
        let further = if by_sea { BY_SEA } else { 1.0 };
        // Without a boat, nobody thinks of what lies across the water.
        let is_near = |goal: usize, regions: f32, reach: f32| {
            regions <= reach * further
                && (vessel > Vessel::None || scene.land.is_joined(here, goal))
                && (regions <= reach || scene.land.is_by_the_sea(goal))
        };
        for place in &memory.places {
            let Some(goal) = place.at().filter(|&goal| goal != here) else { continue };
            let regions = scene.land.distance(here, goal);
            if !is_near(goal, regions, REACH) {
                continue;
            }
            let days = guess_days(scene.land, vessel, here, goal, regions);
            let trust = place.trust(scene.today);
            let gathering = place.people / (place.people + 6.0);
            let worth = ambition * (bustle(place.people * trust) - here_bustle);
            let worth = worth / (1.0 + 0.1 * days);
            let others = hopes * gathering * trust / (1.0 + 0.1 * days);
            if hopeless(goal, days, place.bounty * trust, place.water, worth + others) {
                continue;
            }
            weigh(
                journey(Activity::Travel, goal, days, place.bounty * trust, place.water)
                    .because(Reason::Worth, worth)
                    .because(Reason::Company, others),
            );
        }
        let hauling = 0.25 + 0.4 * traits.bold;
        let haul_costs = |days: f32| {
            0.06 + 0.004 * days + 0.5 * tired + 0.04 * dependents + (0.02 + 0.3 * bitter) * caution
        };
        let haul = |goal: usize, worth: f32, days: f32| {
            start(Activity::Trade, goal)
                .because(Reason::Worth, hauling * worth.min(MOST_WORTH))
                .because(Reason::Effort, -0.06 - 0.004 * days - 0.5 * tired - 0.04 * dependents)
                .because(Reason::Danger, -(0.02 + 0.3 * bitter) * caution)
        };
        if living.duty > 0 {
            let goal = living.duty as usize - 1;
            let activity = if goal == here { Activity::Fight } else { Activity::March };
            weigh(
                start(activity, goal)
                    .because(Reason::Duty, 0.75 + 0.35 * traits.bold)
                    .because(Reason::Effort, -0.10 - 0.4 * tired)
                    .because(Reason::Danger, -(0.15 + 0.25 * bitter) * caution),
            );
        }
        if living.cargo.load().is_some() {
            // Somebody on the road with goods has to take them somewhere.
            let bound = if plan.activity == Activity::Trade {
                Some(plan.goal as usize)
            } else {
                living.home()
            };
            if let Some(goal) = bound.filter(|&goal| goal != here) {
                let regions = scene.land.distance(here, goal);
                let days = guess_days(scene.land, vessel, here, goal, regions);
                weigh(haul(goal, 0.5 + living.cargo.worth() / (days + 6.0) / GOOD_DAY, days));
            }
        } else if living.home() == Some(here) && site.is_settlement() {
            let (prices, spare) = (site.market.worths(), site.spare(people));
            let ease = site.ideas.times(Idea::Coinage, 1.25);
            for place in memory.places.iter().filter(|place| place.prices.is_known()) {
                let Some(goal) = place.at().filter(|&goal| goal != here) else { continue };
                let regions = scene.land.distance(here, goal);
                if !is_near(goal, regions, TRADE_REACH) {
                    continue;
                }
                // Even the best deal may not be worth the walk.
                let days = 2.0 * guess_days(scene.land, vessel, here, goal, regions) + 2.0;
                if hauling * MOST_WORTH - haul_costs(days) + RESOLVE + MARGIN < bar.get() {
                    continue;
                }
                let carts = site.carts() * hold(scene.land, vessel, here, goal);
                let Some(deal) = best_deal(prices, place.prices.unpack(), spare, carts) else {
                    continue;
                };
                let welcome = scene.realms.welcome(site.realm, scene.works.sites[goal].realm);
                if welcome == 0.0 {
                    continue;
                }
                let worth = ease * welcome * deal.gain * place.trust(scene.today) / days / GOOD_DAY;
                let most = hauling * worth.min(MOST_WORTH) - haul_costs(days);
                if most + RESOLVE + MARGIN >= bar.get() {
                    weigh(haul(goal, worth, days));
                }
            }
        }
        let shores = scene.land.lanes_from(here).filter(|lane| lane.cells <= vessel.reach());
        let shores = shores.map(|lane| (lane.other(here), vessel.days(lane.cells)));
        for (goal, days) in scene.land.ways(here).chain(shores) {
            let known = memory.of(goal).map_or(0.0, |place| place.trust(scene.today));
            if known > 0.45 {
                continue;
            }
            let (glimpse, water) = (scene.glimpse(goal), scene.water(goal));
            // Another country is worth more of a look than the next valley.
            let abroad = if scene.land.is_joined(here, goal) { 1.0 } else { ABROAD };
            let curiosity = abroad * restless * (1.0 - known);
            if hopeless(goal, days, glimpse, water, curiosity - 0.05 * caution) {
                continue;
            }
            weigh(
                journey(Activity::Explore, goal, days, glimpse, water)
                    .because(Reason::Curiosity, curiosity)
                    .because(Reason::Danger, -0.05 * caution),
            );
        }
        // Follow someone dear to where they went, even to an unknown place.
        for dear in company.iter().filter(|dear| dear.warmth > 0.45) {
            let goal = dear.now as usize;
            let regions = scene.land.distance(here, goal);
            if goal != here && is_near(goal, regions, REACH) && memory.of(goal).is_none() {
                weigh(journey(
                    Activity::Travel,
                    goal,
                    guess_days(scene.land, vessel, here, goal, regions),
                    here_bounty * 0.8,
                    scene.water(goal).min(here_water),
                ));
            }
        }
        decision
    }

    /// Where the people that person `i` cares about are, or are going.
    fn whereabouts(&self, i: usize, land: &Land) -> Company {
        let here = self.plans[i].here;
        let mut company = Company::default();
        for bond in self.bonds[i].iter() {
            let Some(other) = self.find(bond.id) else { continue };
            let plan = &self.plans[other];
            // Traders come back, so nobody needs to go after them.
            let bound = match plan.activity {
                Activity::Trade => self.livings[other].home().map_or(plan.goal, |home| home as u32),
                activity if activity.is_journey() => plan.goal,
                _ => plan.here,
            };
            company.dear[company.count] = Dear {
                at: land.spot(bound as usize),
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
    /// Where they are, or are going, as a column and row.
    at: [f32; 2],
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

    /// What a place would offer if everybody were there. None offers more.
    fn most(&self) -> f32 {
        self.sum(|_| 0.0)
    }

    /// How much of the company they care about is at a place, or on the way
    /// there. Bands hold together, and split, through this alone.
    fn pull(&self, land: &Land, region: usize) -> f32 {
        let [x, y] = land.spot(region);
        self.sum(|dear| if dear.comes_along { 0.0 } else { length(dear.at[0] - x, dear.at[1] - y) })
    }

    fn sum(&self, apart: impl Fn(&Dear) -> f32) -> f32 {
        let (mut closest, mut pull) = (0.0, 0.0);
        for dear in self.iter() {
            let pulled = dear.warmth * (1.0 - apart(dear) / 2.5).max(0.0);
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
