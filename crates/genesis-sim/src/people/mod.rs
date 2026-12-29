//! The people of a world: bodies, choices, friendships, births and deaths.

mod founding;
mod journey;
pub(crate) mod mind;
mod names;
mod ordeal;
pub mod record;

use genesis_core::math::{exp, smoothstep};
use genesis_core::{Rng, Stream};

use crate::civics::Civic;
use crate::codec::{Fields, Reader, SnapshotError};
use crate::ecology::Ecology;
use crate::environment::Environment;
use crate::ideas::{Idea, Ideas};
use crate::land::{CELLS_PER_DAY, Land, Region};
use crate::market::{Prices, best_deal, swap};
use crate::realms::Realms;
use crate::roads::Roads;
use crate::works::{Works, growing};
use journey::Pathfinder;
use mind::{Scene, store_goal};
pub use names::{band_name, name, place_name};
pub use ordeal::Sickness;
use record::*;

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
}

pub const CAUSES: usize = 9;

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
    /// Completed years, then the one in progress.
    pub history: Vec<Census>,
    pub this_year: Census,
    born_so_far: u32,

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
            history: Vec::new(),
            this_year: Census::default(),
            born_so_far: 0,
            seats: Vec::new(),
            dependents: Vec::new(),
            crowd: vec![0; regions],
            roster: Vec::new(),
            roster_start: vec![0; regions + 1],
            chance: Stream::new(seed, "people"),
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
        for i in 0..self.len() {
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
        for &(i, cause) in &leaving {
            self.this_year.deaths[cause as usize] += 1;
            self.release(i);
        }
        if !leaving.is_empty() {
            self.bury(&leaving);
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
            self.this_year.ideas = around.realms.ideas.count_ones();
            self.history.push(std::mem::take(&mut self.this_year));
        }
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
        let scene = &around.scene(today);
        let here = self.plans[i].here as usize;
        let site = &scene.works.sites[here];
        let place = Place {
            region: here as u32 + 1,
            seen: scene.today,
            bounty: scene.bounty(here, f32::from(self.crowd[here])),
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
            match self.paths.first_step(around.land, around.roads, here, goal) {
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

    /// Takes goods from the common store to trade with.
    fn load(&mut self, i: usize, around: &mut Surroundings<'_>, here: usize, goal: usize) {
        if self.livings[i].cargo.load().is_some() {
            return;
        }
        let Some(place) = self.memories[i].of(goal) else { return };
        let site = &mut around.works.sites[here];
        let spare = site.spare(f32::from(self.crowd[here]));
        if let Some(deal) =
            best_deal(site.market.worths(), place.prices.unpack(), spare, site.carts())
        {
            let units = site.take(deal.bring, deal.load);
            self.livings[i].cargo = Cargo::new(deal.bring, units);
        }
    }

    /// Hands over a load: in exchange for another, or to the store at home.
    /// Returns true if there is still something to carry home.
    fn unload(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) -> bool {
        let here = self.plans[i].here as usize;
        let Some((good, units)) = self.livings[i].cargo.load() else { return false };
        let home = self.livings[i].home().unwrap_or(here);
        if home == here {
            around.works.sites[here].put(good, units);
            self.livings[i].cargo = Cargo::default();
            if self.stories[i].iter().all(|event| event.moment != Moment::Traded) {
                self.remember_moment(i, today, Moment::Traded, NOBODY);
            }
            return false;
        }
        let (prices, carts) = {
            let own = &around.works.sites[home];
            (own.market.worths(), own.carts())
        };
        let host = &mut around.works.sites[here];
        if !host.is_settlement() {
            return true;
        }
        let people = f32::from(self.crowd[here]);
        let Some((fetched, back, taken)) =
            swap(&host.market, host.spare(people), prices, (good, units), carts)
        else {
            return true;
        };
        let worth = back * host.market.worth(fetched);
        host.take(fetched, back);
        host.put(good, taken);
        host.commerce.note(home, (good, taken), (fetched, back), worth);
        host.market.adjust(host.stocks(), host.wanted(people));
        // What the hosts could not pay for is given up as a gift of goodwill.
        host.put(good, units - taken);
        self.livings[i].cargo = Cargo::new(fetched, back);
        self.this_year.traded += worth as u32;
        let own = &mut around.works.sites[home];
        own.commerce.note(here, (fetched, back), (good, taken), worth);
        true
    }

    /// Takes a share of the common store along for the journey.
    fn pack(&mut self, i: usize, around: &mut Surroundings<'_>, here: usize) {
        let site = &mut around.works.sites[here];
        let mouths = 1.0 + 0.7 * f32::from(self.dependents[i]);
        let share = site.store / f32::from(self.crowd[here].max(1)) * mouths;
        let wanted = (7.0 * mouths - self.bodies[i].stock).max(0.0);
        self.bodies[i].stock += site.draw(wanted.min(share));
    }

    /// Spends the day on whatever was decided.
    fn act(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32, rng: &mut Rng) {
        let Surroundings { land, environment, ref mut ecology, .. } = *around;
        let plan = self.plans[i];
        let here = plan.here as usize;
        if plan.activity.is_journey() {
            self.walk(i, around, today, rng);
            return;
        }
        let able = self.ability(i, today);
        let region = &land.regions[here];
        let mut gained = 0.0;
        let mut tiring = 0.0;
        match plan.activity {
            Activity::Forage => {
                gained = (ecology.forage_yield(here) * able).min(ecology.plants[here]);
                ecology.plants[here] -= gained;
                tiring = 0.06;
                self.may_invent(i, region, gained, today, rng);
            }
            Activity::Hunt => {
                // Most days bring nothing, and one good day feeds many.
                const FEAST: f32 = 6.0;
                if rng.unit() < ecology.hunt_yield(here) * able / FEAST {
                    gained = FEAST.min(ecology.game[here]);
                    ecology.game[here] -= gained;
                }
                if rng.unit() < 0.0009 {
                    self.bodies[i].health -= rng.range(0.15, 0.75);
                    self.remember_moment(i, today, Moment::Hurt, NOBODY);
                }
                tiring = 0.10;
            }
            Activity::Fish => {
                let temperature = environment.temperature(here);
                gained = (ecology.fish_yield(here, temperature) * able).min(ecology.fish[here]);
                ecology.fish[here] -= gained;
                tiring = 0.04;
            }
            Activity::Rest => tiring = -0.38,
            Activity::KeepWarm => {
                tiring = -0.12;
                self.bodies[i].cold -= 0.20 + 0.30 * region.wood;
            }
            Activity::Talk => {
                tiring = -0.12;
                self.bodies[i].lonely -= 0.35;
            }
            Activity::Farm => {
                let growing = growing(region, environment, here);
                let site = &mut around.works.sites[here];
                if let Some((work, _)) = site.work(region, growing) {
                    let help = site.use_tools(f32::from(self.crowd[here]));
                    site.till(region, work, able * help * (0.5 + 0.5 * self.livings[i].farming));
                }
                let living = &mut self.livings[i];
                living.farming += 0.001 * (1.0 - living.farming);
                tiring = 0.07;
                self.belong(i, here, today);
            }
            Activity::Build => {
                let id = self.ids[i];
                let people = f32::from(self.crowd[here]);
                let site = &mut around.works.sites[here];
                // Roofs come first, and then what everybody can use.
                let roofless = 1.0 - site.shelter(people + 2.0);
                match site.missing(people).filter(|&(_, need)| need > roofless) {
                    Some((civic, _)) => {
                        if site.raise(civic, able, region.wood) {
                            around.realms.praise(civic, site.realm, here, today);
                            self.remember_moment(i, today, Moment::Raised, civic as Id);
                        }
                    }
                    None => {
                        if site.build(region, able, id, today) {
                            self.remember_moment(i, today, Moment::Founded, NOBODY);
                        }
                    }
                }
                tiring = 0.08;
                self.belong(i, here, today);
            }
            Activity::CutTimber | Activity::DigOre | Activity::MakeTools | Activity::MakeCloth => {
                if let Some(good) = plan.activity.makes() {
                    let skill = &mut self.livings[i].crafts[good as usize - 1];
                    let people = f32::from(self.crowd[here]);
                    let effort =
                        able * (0.5 + 0.5 * *skill) * around.works.sites[here].knack(people);
                    let before = *skill;
                    *skill += 0.0025 * (1.0 - *skill);
                    let mastered = before < MASTERY && *skill >= MASTERY;
                    let lode = around.works.lodes[here];
                    around.works.sites[here].make(good, region, lode, effort, people);
                    if mastered {
                        self.remember_moment(i, today, Moment::Mastered, NOBODY);
                    }
                }
                tiring = 0.07;
                self.belong(i, here, today);
            }
            Activity::Travel
            | Activity::Explore
            | Activity::Trade
            | Activity::March
            | Activity::Follow => {}
            Activity::Fight => tiring = 0.09,
        }
        let luck = rng.unit();
        self.may_devise(i, around, plan.activity, luck, today);
        let body = &mut self.bodies[i];
        body.stock += gained;
        body.fatigue += tiring;
        let homes = around.works.sites[here].homes;
        self.potter(i, land, region, homes, today);
    }

    /// Whoever puts work into a place comes to see it as home.
    fn belong(&mut self, i: usize, here: usize, today: u32) {
        let home = here as u32 + 1;
        if self.livings[i].home != home {
            self.livings[i].home = home;
            self.remember_moment(i, today, Moment::Settled, NOBODY);
        }
    }

    /// Now and then someone who gathers a lot notices what seeds do. It takes
    /// a curious person, on good ground, where wild food is getting short.
    fn may_invent(&mut self, i: usize, region: &Region, found: f32, today: u32, rng: &mut Rng) {
        let thin = 1.0 - smoothstep(1.2, 3.0, found);
        let chance = 2.5e-5 * (0.2 + 1.6 * self.traits[i].curious) * region.fertility * thin;
        if !self.livings[i].is_farmer() && rng.unit() < chance {
            self.livings[i].farming = 0.5;
            self.remember_moment(i, today, Moment::Invented, NOBODY);
        }
    }

    /// Now and then someone at work in a settlement has an idea.
    fn may_devise(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        activity: Activity,
        luck: f32,
        today: u32,
    ) {
        let here = self.plans[i].here as usize;
        let site = &mut around.works.sites[here];
        if !site.is_settlement() {
            return;
        }
        if let Some(idea) = site.ideas.strike(activity, self.traits[i].curious, luck) {
            site.ideas.add(idea);
            around.realms.credit(idea, site.realm, here, today);
            self.remember_moment(i, today, Moment::Devised, idea as Id);
        }
    }

    /// A traveller tells of what they have seen, and sees what is done here.
    fn exchange_ideas(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        today: u32,
        rng: &mut Rng,
    ) {
        /// Chance that an idea takes hold when somebody brings it.
        const CATCHES_ON: f32 = 0.06;
        /// Days on the road that one arrival stands for.
        const DAYS: f32 = 15.0;
        let here = self.plans[i].here as usize;
        let known =
            self.livings[i].home().map_or(Ideas::default(), |h| around.works.sites[h].ideas);
        let site = &mut around.works.sites[here];
        if !site.is_settlement() {
            return;
        }
        let told = Ideas(self.livings[i].seen.0 | known.0);
        if let Some(idea) = site.ideas.learn_from(told)
            && rng.unit() < CATCHES_ON
        {
            site.ideas.add(idea);
        }
        self.livings[i].seen = site.ideas;
        if self.livings[i].cargo.load().is_some() {
            let luck = rng.unit() / DAYS;
            self.may_devise(i, around, Activity::Trade, luck, today);
        }
    }

    /// Moves about the camp during the day, further out when working.
    fn potter(&mut self, i: usize, land: &Land, region: &Region, homes: f32, today: u32) {
        let reach = match self.plans[i].activity {
            Activity::Forage => 2.6,
            Activity::Hunt => 3.6,
            Activity::Fish => 1.6,
            Activity::Farm => 2.0,
            Activity::CutTimber | Activity::DigOre => 2.6,
            // Among the houses, however far they reach.
            _ => 0.6 + 0.32 * homes.min(150.0).sqrt(),
        };
        let id = u64::from(self.ids[i]);
        // The same spot for some days, so that people walk rather than jitter.
        let spell = u64::from((today + self.ids[i] % 11) / 5);
        let wander = Stream::new(id, "potter");
        let dx = (wander.unit(spell, 0) + wander.unit(spell, 1) - 1.0) * reach;
        let dy = (wander.unit(spell, 2) + wander.unit(spell, 3) - 1.0) * reach;
        let target = (region.camp[0] + dx, region.camp[1] + dy);
        let target = if land.is_dry(target.0, target.1) { target } else { region.camp.into() };
        self.bodies[i].approach(target, 1.6);
    }

    /// How well someone gathers food, by age, character and condition.
    fn ability(&self, i: usize, today: u32) -> f32 {
        let years = self.age_in_days(i, today) as f32 / YEAR as f32;
        let body = &self.bodies[i];
        (0.72 + 0.42 * self.traits[i].diligent)
            * smoothstep(8.0, 18.0, years)
            * (1.0 - 0.6 * smoothstep(52.0, 78.0, years))
            * (0.55 + 0.45 * body.health)
            * (1.0 - 0.35 * body.fatigue)
    }

    fn walk(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32, rng: &mut Rng) {
        let Surroundings { land, environment, .. } = *around;
        let plan = self.plans[i];
        let next = plan.next as usize;
        let snow = smoothstep(20.0, 160.0, environment.snow().data()[plan.here as usize]);
        let quality = around.roads.quality(land, plan.here as usize, next);
        let days = land
            .ways(plan.here as usize)
            .find(|&(region, _)| region == next)
            .map_or(1.0, |(_, days)| around.roads.shorten(days, quality));
        let camp = land.regions[next].camp;
        let from = land.regions[plan.here as usize].camp;
        let apart = genesis_core::math::length(camp[0] - from[0], camp[1] - from[1]);
        // Hills and snow slow people down.
        let pace = (apart / days).min(CELLS_PER_DAY * (1.0 + 0.5 * quality)) * (1.0 - 0.45 * snow);
        let body = &mut self.bodies[i];
        body.fatigue += 0.085;
        let arrived = body.approach(camp.into(), pace);
        if !arrived {
            return;
        }
        let plan = &mut self.plans[i];
        around.roads.tread(land, plan.here as usize, next);
        if self.livings[i].cargo.load().is_some() {
            let worth = self.livings[i].cargo.worth();
            around.roads.haul(land, plan.here as usize, next, worth);
        }
        plan.here = plan.next;
        if plan.here != plan.goal {
            let (here, goal) = (plan.here as usize, plan.goal as usize);
            if let Some(next) = self.paths.first_step(land, around.roads, here, goal) {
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
            && let Some(next) = self.paths.first_step(land, around.roads, here, home)
        {
            // Straight home again, with food from the hosts for the way.
            self.pack(i, around, here);
            let (here, goal, next) = (here as u32, home as u32, next as u32);
            self.plans[i] = Plan { activity: Activity::Trade, here, goal, next, since: today };
        }
    }

    /// Runs into someone nearby: friendship, news, food, and sometimes love.
    fn meet(&mut self, i: usize, today: u32, rng: &mut Rng) {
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
        let talking = self.plans[i].activity == Activity::Talk;
        let warmth =
            0.03 * likeness * (0.5 + self.traits[i].sociable) * if talking { 3.0 } else { 1.0 };
        let mine = self.bonds[i].warm(them, warmth);
        self.bonds[other].warm(me, warmth);
        self.bodies[i].lonely -= 0.008 + 0.016 * mine;
        self.bodies[other].lonely = (self.bodies[other].lonely - 0.008).max(0.0);

        self.share_food(i, other, mine, today, rng);
        if self.is_child(other, today) {
            return;
        }
        // Each tells the other about one place they know.
        for (teller, hearer) in [(i, other), (other, i)] {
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
    fn teach(&mut self, from: usize, to: usize, bond: f32, today: u32) {
        let (master, pupil) = (self.livings[from], self.livings[to]);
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
    fn share_food(&mut self, i: usize, other: usize, bond: f32, today: u32, rng: &mut Rng) {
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
    fn is_seeking(&self, i: usize, today: u32) -> bool {
        self.families[i].partner == NOBODY
            && (17 * YEAR..48 * YEAR).contains(&self.age_in_days(i, today))
    }

    /// Whether these two could become a couple that raises children.
    fn could_pair(&self, i: usize, other: usize, today: u32) -> bool {
        let ages = [self.age_in_days(i, today), self.age_in_days(other, today)];
        let kin = |a: usize, b: usize| {
            self.bonds[a].with(self.ids[b]).is_some_and(|bond| bond.tie != Tie::Friend)
        };
        self.families[i].bearer != self.families[other].bearer
            && self.is_seeking(i, today)
            && self.is_seeking(other, today)
            && ages[0].abs_diff(ages[1]) < 15 * YEAR
            && !kin(i, other)
            && !kin(other, i)
    }

    fn has_prospect(&self, i: usize, today: u32) -> bool {
        self.neighbours_of(i).any(|other| self.could_pair(i, other, today))
    }

    fn may_pair(&mut self, i: usize, other: usize, bond: f32, today: u32, rng: &mut Rng) {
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

    /// Lets the day take its toll: food, water, weather and mood.
    fn feel(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) {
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

    fn may_die(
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
    fn may_bear(&self, i: usize, works: &Works, today: u32, rng: &mut Rng) -> Option<usize> {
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

    fn bear(&mut self, mother: usize, father: usize, today: u32) {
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
        let body = Body { x: place.x, y: place.y, health: 1.0, ..Body::default() };
        self.admit(id, body, traits, family, plan, bonds);
        let newest = self.len() - 1;
        self.remember_moment(newest, today, Moment::Born, mother_id);
    }

    fn next_id(&mut self, band: u32) -> Id {
        self.born_so_far += 1;
        (self.born_so_far << 3) | band
    }

    fn admit(
        &mut self,
        id: Id,
        body: Body,
        traits: Traits,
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
        self.dependents.push(0);
        self.seat(self.len() - 1);
    }

    fn seat(&mut self, i: usize) {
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

    fn bury(&mut self, leaving: &[(usize, Cause)]) {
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
        drop_at(&mut self.dependents, leaving);
        (0..self.len()).for_each(|i| self.seat(i));
    }

    /// Walks over all saved state.
    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let mut sizes = [self.len() as u32, self.history.len() as u32];
        sizes.iter_mut().for_each(|size| f.number(size));
        f.number(&mut self.born_so_far);
        self.this_year.visit(f);
        self.history.iter_mut().for_each(|census| census.visit(f));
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
        for i in 0..people as usize {
            let (family, plan) = (Family::default(), Plan::default());
            self.admit(NOBODY, Body::default(), Traits::default(), family, plan, Bonds::default());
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
            if !in_order || !on_map || !sound {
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
