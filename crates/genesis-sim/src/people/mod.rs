//! The people of a world: bodies, choices, friendships, births and deaths.

mod body;
mod company;
mod founding;
mod journey;
mod lineage;
pub(crate) mod mind;
mod names;
mod ordeal;
pub mod record;
pub mod tongue;
mod voyage;
mod work;

use std::collections::BTreeMap;

use genesis_core::math::{exp, smoothstep};
use genesis_core::{Rng, Stream};

use crate::codec::{Fields, Reader, SnapshotError};
use crate::ecology::Ecology;
use crate::environment::Environment;
use crate::ideas::Ideas;
use crate::land::{CELLS_PER_DAY, Land};
use crate::market::Prices;
use crate::realms::Realms;
use crate::roads::Roads;
use crate::sea::Vessel;
use crate::works::Works;
use journey::Pathfinder;
pub use lineage::{Birth, Lineage};
use mind::Scene;
pub use ordeal::Sickness;
use record::*;
use tongue::Tongue;

const YEAR: u32 = 360;
/// Children younger than this go where their carer goes.
const GROWN: u32 = 13 * YEAR;
/// Days between looks at what else there is to do.
const RETHINK: u32 = 4;
const OLDEST: usize = 110;

/// The world as a day's work finds it, and changes it.
pub(crate) struct Surroundings<'a> {
    pub land: &'a Land,
    pub environment: &'a Environment,
    pub ecology: &'a mut Ecology,
    pub works: &'a mut Works,
    pub roads: &'a mut Roads,
    pub realms: &'a mut Realms,
}

impl Surroundings<'_> {
    fn scene(&self, today: u32) -> Scene<'_> {
        let Self { land, environment, ecology, works, realms, .. } = self;
        Scene { land, environment, ecology, works, realms, today }
    }
}

/// The order is part of the save format and the page protocol.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cause {
    Hunger = 0,
    Thirst = 1,
    Cold = 2,
    Injury = 3,
    Illness = 4,
    Age = 5,
    Plague = 6,
    Disaster = 7,
    War = 8,
    /// Went down with their boat.
    Sea = 9,
}

pub const CAUSES: usize = 10;

/// More than any world will see, even in ten thousand years.
const MOST_BIRTHS: u32 = 1 << 24;

/// One year of the whole population.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Census {
    /// Alive at the end of the year.
    pub alive: u32,
    pub births: u32,
    pub deaths: [u32; CAUSES],
    /// Regions with at least one person.
    pub regions: u32,
    pub settlements: u32,
    /// Grown people who know how to farm.
    pub farmers: u32,
    /// Worth of the goods that changed hands, in days of food.
    pub traded: u32,
    /// Grown people who are known for a craft.
    pub crafters: u32,
    pub realms: u32,
    /// Ideas that somebody in the world has had.
    pub ideas: u32,
    /// Times that somebody came ashore from a boat.
    pub voyages: u32,
    /// Languages that at least ten people speak.
    pub languages: u32,
}

impl Census {
    fn visit(&mut self, f: &mut impl Fields) {
        f.number(&mut self.alive);
        f.number(&mut self.births);
        self.deaths.iter_mut().for_each(|count| f.number(count));
        f.number(&mut self.regions);
        f.number(&mut self.settlements);
        f.number(&mut self.farmers);
        f.number(&mut self.traded);
        f.number(&mut self.crafters);
        f.number(&mut self.realms);
        f.number(&mut self.ideas);
        f.number(&mut self.voyages);
        f.number(&mut self.languages);
    }
}

/// Everyone alive, ordered by id. Entry `i` of each array is the same person.
#[derive(Clone)]
pub struct People {
    pub ids: Vec<Id>,
    pub bodies: Vec<Body>,
    pub traits: Vec<Traits>,
    pub families: Vec<Family>,
    pub livings: Vec<Living>,
    pub plans: Vec<Plan>,
    pub decisions: Vec<Decision>,
    pub memories: Vec<Memory>,
    pub bonds: Vec<Bonds>,
    pub stories: Vec<Story>,
    pub tongues: Vec<Tongue>,
    /// Completed years, then the one in progress.
    pub history: Vec<Census>,
    pub this_year: Census,
    born_so_far: u32,
    pub lineage: Lineage,

    /// Where to look for each person, by the order they were born in. It only
    /// saves a search: whoever is found there still has to show their id.
    seats: Vec<u32>,
    // Worked out again each day, and never saved.
    /// Children in the care of each person.
    dependents: Vec<u8>,
    /// People in each region.
    crowd: Vec<u16>,
    /// People sorted by region, and where each region begins in that list.
    roster: Vec<u32>,
    roster_start: Vec<u32>,

    // Fixed by the world.
    chance: Stream,
    /// Chance of dying in a year at each age.
    mortality: [f32; OLDEST + 1],
    storms: Stream,
    paths: Pathfinder,
}

impl People {
    pub(crate) fn new(
        seed: u64,
        land: &Land,
        ecology: &Ecology,
        environment: &Environment,
        works: &Works,
    ) -> Self {
        let mut people = Self::empty(seed, land);
        people.found(
            seed,
            &Scene { land, ecology, environment, works, realms: &Realms::default(), today: EPOCH },
        );
        people
    }

    pub(crate) fn empty(seed: u64, land: &Land) -> Self {
        let regions = land.regions.len();
        Self {
            ids: Vec::new(),
            bodies: Vec::new(),
            traits: Vec::new(),
            families: Vec::new(),
            livings: Vec::new(),
            plans: Vec::new(),
            decisions: Vec::new(),
            memories: Vec::new(),
            bonds: Vec::new(),
            stories: Vec::new(),
            tongues: Vec::new(),
            history: Vec::new(),
            this_year: Census::default(),
            born_so_far: 0,
            lineage: Lineage::default(),
            seats: Vec::new(),
            dependents: Vec::new(),
            crowd: vec![0; regions],
            roster: Vec::new(),
            roster_start: vec![0; regions + 1],
            chance: Stream::new(seed, "people"),
            storms: Stream::new(seed, "storms"),
            mortality: std::array::from_fn(|age| match age {
                0 => 0.09,
                1..=4 => 0.018,
                5..=39 => 0.006,
                _ => 0.006 * exp((age as f32 - 40.0) / 9.5),
            }),
            paths: Pathfinder::new(regions),
        }
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    /// Position of a living person in the arrays.
    pub fn find(&self, id: Id) -> Option<usize> {
        let seat = self.seats.get((id >> 3) as usize).copied()? as usize;
        (self.ids.get(seat) == Some(&id)).then_some(seat)
    }

    /// People in each region, as of this morning.
    pub fn crowd(&self) -> &[u16] {
        &self.crowd
    }

    pub fn dependents(&self, i: usize) -> u8 {
        self.dependents.get(i).copied().unwrap_or(0)
    }

    pub fn age_in_days(&self, i: usize, today: u32) -> u32 {
        today.saturating_sub(self.families[i].born)
    }

    pub(crate) fn is_grown(&self, i: usize, today: u32) -> bool {
        !self.is_child(i, today)
    }

    /// Everyone who was in a region this morning.
    pub(crate) fn at(&self, region: usize) -> impl Iterator<Item = usize> + '_ {
        let (from, to) = (self.roster_start[region], self.roster_start[region + 1]);
        self.roster[from as usize..to as usize].iter().map(|&i| i as usize)
    }

    /// How well these people fight on average, with what they have at home.
    pub(crate) fn arms_of(&self, group: &[usize], works: &Works) -> f32 {
        let arms = group.iter().filter_map(|&i| self.livings[i].home());
        let total: f32 = arms.map(|home| works.sites[home].arms()).sum();
        total / group.len().max(1) as f32
    }

    /// People whose home belongs to a realm.
    pub fn living_in(&self, works: &Works, realm: u32) -> usize {
        let homes = self.livings.iter().filter_map(Living::home);
        homes.filter(|&home| works.sites[home].realm == realm).count()
    }

    /// Notes a turning point in the life of somebody, if they are alive.
    pub(crate) fn mark(&mut self, id: Id, today: u32, moment: Moment) {
        if let Some(i) = self.find(id) {
            self.remember_moment(i, today, moment, NOBODY);
        }
    }

    fn is_child(&self, i: usize, today: u32) -> bool {
        self.age_in_days(i, today) < GROWN
    }

    /// Lives through one day. `gather` comes first.
    pub(crate) fn step(&mut self, around: &mut Surroundings<'_>, today: u32) {
        let mut leaving: Vec<(usize, Cause)> = Vec::new();
        let mut arriving: Vec<(usize, usize)> = Vec::new();
        let drowned = self.brave_the_sea(around, today);
        for i in 0..self.len() {
            if drowned.binary_search(&i).is_ok() {
                leaving.push((i, Cause::Sea));
                continue;
            }
            let mut rng = self.chance.rng((u64::from(self.ids[i]) << 32) | u64::from(today));
            self.mourn(i, today);
            if self.is_child(i, today) {
                self.follow(i, today);
                self.help_out(i, around.ecology, today);
            } else {
                self.think(i, around, today);
                self.act(i, around, today, &mut rng);
                self.meet(i, today, &mut rng);
            }
            self.feel(i, around, today);
            if let Some(cause) = self.may_die(i, around, today, &mut rng) {
                leaving.push((i, cause));
            } else if let Some(father) = self.may_bear(i, around.works, today, &mut rng) {
                arriving.push((i, father));
            }
        }
        for (mother, father) in arriving {
            self.bear(mother, father, today);
        }
        if !leaving.is_empty() {
            self.lose(&leaving, today);
        }
        if (today + 2 * 30 + 1).is_multiple_of(YEAR) {
            self.this_year.alive = self.len() as u32;
            self.this_year.regions = self.crowd.iter().filter(|&&n| n > 0).count() as u32;
            self.this_year.settlements = around.works.settlements().count() as u32;
            self.this_year.farmers = (0..self.len())
                .filter(|&i| self.livings[i].is_farmer() && !self.is_child(i, today))
                .count() as u32;
            self.this_year.crafters = (0..self.len())
                .filter(|&i| self.livings[i].trade().is_some_and(|(_, skill)| skill >= MASTERY))
                .count() as u32;
            self.this_year.realms = around.realms.realms.len() as u32;
            self.listen(around.works);
            self.this_year.ideas = around.realms.ideas.count_ones();
            self.history.push(std::mem::take(&mut self.this_year));
        }
    }

    /// What most say in each region with people in it, and how many are there.
    pub fn speech(&self) -> Vec<(usize, Tongue, u32)> {
        let mut crowds: BTreeMap<u32, Vec<Tongue>> = BTreeMap::new();
        for (plan, &tongue) in self.plans.iter().zip(&self.tongues) {
            crowds.entry(plan.here).or_default().push(tongue);
        }
        let common = |crowd: &[Tongue]| Tongue::common(crowd, crowd[0]);
        crowds
            .into_iter()
            .map(|(region, crowd)| (region as usize, common(&crowd), crowd.len() as u32))
            .collect()
    }

    /// Settlements come to call themselves what most of their people say, and
    /// the census counts the languages.
    fn listen(&mut self, works: &mut Works) {
        let speech = self.speech();
        for &(region, tongue, _) in &speech {
            let site = &mut works.sites[region];
            if site.is_settlement() {
                site.tongue = tongue;
            }
        }
        let spoken = tongue::languages(&speech);
        self.this_year.languages = spoken.iter().filter(|one| one.speakers >= 10).count() as u32;
    }

    /// Notes who is where, and who looks after whom.
    pub(crate) fn gather(&mut self) {
        let count = self.len();
        self.crowd.fill(0);
        for plan in &self.plans {
            self.crowd[plan.here as usize] += 1;
        }
        let mut total = 0;
        for (region, &here) in self.crowd.iter().enumerate() {
            self.roster_start[region] = total;
            total += u32::from(here);
        }
        self.roster_start[self.crowd.len()] = total;
        self.roster.clear();
        self.roster.resize(count, 0);
        let mut filled = std::mem::take(&mut self.paths.counts);
        filled.clear();
        filled.extend_from_slice(&self.roster_start);
        for (i, plan) in self.plans.iter().enumerate() {
            let slot = &mut filled[plan.here as usize];
            self.roster[*slot as usize] = i as u32;
            *slot += 1;
        }
        self.paths.counts = filled;

        self.dependents.clear();
        self.dependents.resize(count, 0);
        for i in 0..count {
            if let Some(carer) = self.find(self.families[i].carer) {
                self.dependents[carer] = self.dependents[carer].saturating_add(1);
            }
        }
    }

    /// Checks one friendship a day, and grieves if that person has died.
    fn mourn(&mut self, i: usize, today: u32) {
        let slot = (today as usize + i) % BONDS;
        let bond = self.bonds[i].all[slot];
        if bond.id == NOBODY {
            return;
        }
        if self.find(bond.id).is_none() {
            self.bonds[i].all[slot] = Bond::default();
            if self.families[i].partner == bond.id {
                self.families[i].partner = NOBODY;
            }
            if bond.tie != Tie::Friend || bond.warmth > 0.6 {
                self.bodies[i].lonely = (self.bodies[i].lonely + 0.5 * bond.warmth).min(1.0);
                self.remember_moment(i, today, Moment::Lost, bond.id);
            }
        } else if bond.tie == Tie::Friend {
            // Friendships cool unless they are kept up.
            let cooler = bond.warmth - 0.004;
            self.bonds[i].all[slot] =
                if cooler > 0.03 { Bond { warmth: cooler, ..bond } } else { Bond::default() };
        }
    }

    fn remember_moment(&mut self, i: usize, day: u32, moment: Moment, other: Id) {
        let region = self.plans[i].here;
        self.stories[i].add(Event { day, moment, other, region });
    }

    /// A child goes where their carer goes.
    fn follow(&mut self, i: usize, today: u32) {
        let carer = match self.find(self.families[i].carer) {
            Some(carer) => carer,
            None => {
                let Some(carer) = self.new_carer(i, today) else { return };
                self.families[i].carer = self.ids[carer];
                self.bonds[i].warm(self.ids[carer], 0.5);
                carer
            }
        };
        let (leader, plan) = (self.bodies[carer], self.plans[carer]);
        let stray = Stream::new(u64::from(self.ids[i]), "stray");
        let body = &mut self.bodies[i];
        let (dx, dy) = (stray.unit(1, 0) - 0.5, stray.unit(2, 0) - 0.5);
        (body.x, body.y) = (leader.x + dx * 0.5, leader.y + dy * 0.5);
        self.plans[i] = Plan { activity: Activity::Follow, goal: plan.goal, ..plan };

        // Growing up on a farm teaches farming without anyone noticing.
        let teacher = self.livings[carer];
        let living = &mut self.livings[i];
        living.home = teacher.home;
        living.seen.0 |= teacher.seen.0 & Ideas::OF_THE_SEA.0;
        for (skill, master) in living.crafts.iter_mut().zip(teacher.crafts) {
            if *skill < master * 0.5 {
                *skill += 0.000_15;
            }
        }
        if living.farming < teacher.farming * 0.8 {
            if living.taught_by == NOBODY {
                living.taught_by = self.ids[carer];
            }
            living.farming += 0.000_25;
        }
    }

    /// Older children gather some of what they eat.
    fn help_out(&mut self, i: usize, ecology: &mut Ecology, today: u32) {
        let here = self.plans[i].here as usize;
        let years = self.age_in_days(i, today) as f32 / YEAR as f32;
        let gained = 0.28 * ecology.forage_yield(here) * smoothstep(4.0, 13.0, years);
        let gained = gained.min(ecology.plants[here]);
        ecology.plants[here] -= gained;
        self.bodies[i].stock += gained;
    }

    /// Family first, then the warmest friend, then any grown-up nearby.
    fn new_carer(&self, i: usize, today: u32) -> Option<usize> {
        let grown = |&other: &usize| !self.is_child(other, today);
        let mut known: Vec<_> = self.bonds[i].iter().collect();
        known.sort_by(|a, b| {
            let rank = |bond: &Bond| (bond.tie != Tie::Friend) as u8 as f32 + bond.warmth;
            rank(b).total_cmp(&rank(a)).then(a.id.cmp(&b.id))
        });
        known
            .into_iter()
            .filter_map(|bond| self.find(bond.id))
            .find(grown)
            .or_else(|| self.neighbours_of(i).find(grown))
    }

    /// Everyone who was in the same region this morning.
    fn neighbours_of(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        let here = self.plans[i].here as usize;
        let (from, to) = (self.roster_start[here], self.roster_start[here + 1]);
        self.roster[from as usize..to as usize]
            .iter()
            .map(|&other| other as usize)
            .filter(move |&other| other != i)
    }

    /// Takes stock of the surroundings, and reconsiders when it is time.
    fn think(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) {
        if self.is_afloat(i, around.land) {
            // Nobody turns round in the middle of the sea.
            return;
        }
        let scene = &around.scene(today);
        let here = self.plans[i].here as usize;
        let site = &scene.works.sites[here];
        let place = Place {
            region: here as u32 + 1,
            seen: scene.today,
            bounty: scene.bounty(
                here,
                f32::from(self.crowd[here]),
                self.vessel(i, scene.works, here),
            ),
            water: scene.water(here),
            people: f32::from(self.crowd[here]),
            told_by: NOBODY,
            prices: if site.is_settlement() { site.market.tell() } else { Prices::default() },
        };
        self.memories[i].learn(place, scene.today);

        let (body, plan) = (&self.bodies[i], &self.plans[i]);
        let desperate = body.hunger.max(body.thirst).max(body.cold) > 0.55;
        let due = (scene.today + (self.ids[i] >> 3)).is_multiple_of(RETHINK);
        let grown_today = plan.activity == Activity::Follow;
        // Someone whose partner sets off has something to think about.
        let left_behind = !plan.activity.is_journey()
            && self.find(self.families[i].partner).is_some_and(|partner| {
                let activity = self.plans[partner].activity;
                activity.is_journey() && activity != Activity::Trade
            });
        if !(due || desperate || grown_today || left_behind) {
            return;
        }
        if grown_today {
            self.families[i].carer = NOBODY;
            self.remember_moment(i, scene.today, Moment::CameOfAge, NOBODY);
        }
        let decision = self.decide(scene, i);
        let choice = decision.options[0];
        self.decisions[i] = decision;
        let old = self.plans[i];
        if old.activity == choice.activity && old.goal == choice.goal {
            return;
        }
        let mut plan = Plan {
            activity: choice.activity,
            here: old.here,
            goal: choice.goal,
            next: old.here,
            since: scene.today,
        };
        if choice.activity.is_journey() {
            let goal = choice.goal as usize;
            let vessel = self.vessel(i, around.works, here);
            match self.paths.first_step(around.land, around.roads, here, goal, vessel) {
                Some(next) => {
                    plan.next = next as u32;
                    self.pack(i, around, here);
                    if choice.activity == Activity::Trade {
                        self.load(i, around, here, goal);
                    }
                }
                None => {
                    // There is no way there after all. Stop thinking of it.
                    self.memories[i].forget(choice.goal as usize);
                    plan.activity = Activity::Rest;
                    plan.goal = old.here;
                }
            }
        }
        self.plans[i] = plan;
    }

    fn walk(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32, rng: &mut Rng) {
        let Surroundings { land, environment, .. } = *around;
        let plan = self.plans[i];
        let next = plan.next as usize;
        let vessel = self.vessel(i, around.works, plan.here as usize);
        let at_sea = self.is_afloat(i, land);
        let snow = smoothstep(20.0, 160.0, environment.snow().data()[plan.here as usize]);
        let quality = around.roads.quality(land, plan.here as usize, next);
        let days = if at_sea {
            let vessel = vessel.max(Vessel::Boat);
            land.lanes_from(plan.here as usize)
                .find(|lane| lane.other(plan.here as usize) == next)
                .map_or(1.0, |lane| around.roads.sail(lane, vessel))
        } else {
            land.ways(plan.here as usize)
                .find(|&(region, _)| region == next)
                .map_or(1.0, |(_, days)| around.roads.shorten(days, quality))
        };
        let camp = land.regions[next].camp;
        let from = land.regions[plan.here as usize].camp;
        let apart = genesis_core::math::length(camp[0] - from[0], camp[1] - from[1]);
        // Hills and snow slow people down.
        let on_foot = CELLS_PER_DAY * (1.0 + 0.5 * quality) * (1.0 - 0.45 * snow);
        let pace = if at_sea { apart / days } else { (apart / days).min(on_foot) };
        let body = &mut self.bodies[i];
        body.fatigue += if at_sea { 0.03 } else { 0.085 };
        // There is always a line over the side.
        body.stock += if at_sea { 0.5 } else { 0.0 };
        let arrived = body.approach(camp.into(), pace);
        if !arrived {
            return;
        }
        let plan = &mut self.plans[i];
        let from_region = plan.here as usize;
        around.roads.tread(land, plan.here as usize, next);
        if self.livings[i].cargo.load().is_some() {
            let worth = self.livings[i].cargo.worth();
            around.roads.haul(land, plan.here as usize, next, worth);
        }
        plan.here = plan.next;
        if at_sea {
            self.land_on(i, land, from_region, today);
        }
        let plan = &mut self.plans[i];
        if plan.here != plan.goal {
            let (here, goal) = (plan.here as usize, plan.goal as usize);
            if let Some(next) = self.paths.first_step(land, around.roads, here, goal, vessel) {
                self.plans[i].next = next as u32;
                return;
            }
            self.plans[i].goal = here as u32;
        }
        let plan = &mut self.plans[i];
        let new = self.memories[i].of(plan.here as usize).is_none();
        let explored = plan.activity == Activity::Explore;
        let trading = plan.activity == Activity::Trade;
        plan.activity = Activity::Rest;
        plan.since = today;
        if new {
            self.bodies[i].restless *= 0.25;
            if explored {
                self.remember_moment(i, today, Moment::Discovered, NOBODY);
            }
        }
        let here = self.plans[i].here as usize;
        let is_home = self.livings[i].home() == Some(here);
        self.exchange_ideas(i, around, today, rng);
        if (trading || is_home)
            && self.unload(i, around, today)
            && let Some(home) = self.livings[i].home()
            && let Some(next) = self.paths.first_step(land, around.roads, here, home, vessel)
        {
            // Straight home again, with food from the hosts for the way.
            self.pack(i, around, here);
            let (here, goal, next) = (here as u32, home as u32, next as u32);
            self.plans[i] = Plan { activity: Activity::Trade, here, goal, next, since: today };
        }
    }

    /// Walks over all saved state.
    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let mut sizes = [self.len() as u32, self.history.len() as u32];
        sizes.iter_mut().for_each(|size| f.number(size));
        f.number(&mut self.born_so_far);
        self.this_year.visit(f);
        self.history.iter_mut().for_each(|census| census.visit(f));
        self.lineage.visit(f);
        for i in 0..self.len() {
            self.visit_person(i, f);
        }
    }

    pub(crate) fn read(&mut self, reader: &mut Reader<'_>) -> Result<(), SnapshotError> {
        let regions = self.crowd.len() as u32;
        let (people, years) = (reader.u32()?, reader.u32()?);
        self.bury_everyone();
        reader.number(&mut self.born_so_far);
        // Room is made for everyone who was ever born, so damage must not raise it.
        if self.born_so_far > MOST_BIRTHS {
            return Err(SnapshotError::Damaged);
        }
        self.this_year.visit(reader);
        for _ in 0..years {
            let mut census = Census::default();
            census.visit(reader);
            reader.check()?;
            self.history.push(census);
        }
        self.lineage.clear(self.born_so_far);
        self.lineage.visit(reader);
        reader.check()?;
        if !self.lineage.is_sound(regions) {
            return Err(SnapshotError::Damaged);
        }
        for i in 0..people as usize {
            let (family, plan) = (Family::default(), Plan::default());
            let (body, traits, tongue) = Default::default();
            self.admit(NOBODY, body, traits, tongue, family, plan, Bonds::default());
            self.visit_person(i, reader);
            reader.check()?;
            // Everything used as an index has to be one.
            let plan = &self.plans[i];
            let in_order = self.ids[i] != NOBODY
                && (i == 0 || self.ids[i - 1] < self.ids[i])
                && self.ids[i] >> 3 <= self.born_so_far;
            let on_map = plan.here.max(plan.goal).max(plan.next) < regions
                && self.livings[i].home <= regions
                && self.livings[i].duty <= regions
                && self.memories[i].places.iter().all(|place| place.region <= regions);
            let sound = self.livings[i].cargo.units >= 0.0 && self.livings[i].cargo.units < 1e4;
            if !in_order || !on_map || !sound || !self.tongues[i].is_sound() {
                return Err(SnapshotError::Damaged);
            }
            self.seat(i);
        }
        self.gather();
        Ok(())
    }

    fn visit_person(&mut self, i: usize, f: &mut impl Fields) {
        f.number(&mut self.ids[i]);
        self.bodies[i].visit(f);
        self.traits[i].visit(f);
        self.families[i].visit(f);
        self.livings[i].visit(f);
        self.plans[i].visit(f);
        self.decisions[i].visit(f);
        self.memories[i].visit(f);
        self.bonds[i].visit(f);
        self.stories[i].visit(f);
        self.tongues[i].visit(f);
    }

    fn bury_everyone(&mut self) {
        let everyone: Vec<_> = (0..self.len()).map(|i| (i, Cause::Age)).collect();
        self.bury(&everyone);
        self.history.clear();
    }
}

impl Body {
    /// Moves towards a point. Returns true on arrival.
    fn approach(&mut self, (x, y): (f32, f32), pace: f32) -> bool {
        let (dx, dy) = (x - self.x, y - self.y);
        let left = genesis_core::math::length(dx, dy);
        if left <= pace {
            (self.x, self.y) = (x, y);
            return true;
        }
        self.x += dx / left * pace;
        self.y += dy / left * pace;
        false
    }
}
