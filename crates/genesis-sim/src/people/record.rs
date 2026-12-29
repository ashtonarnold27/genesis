//! What is known about one person.
//!
//! State is kept as one array per group of fields that are used together. A
//! daily step reads nearly all of a person's body but none of their memories,
//! so splitting there keeps the common loop compact.

use crate::codec::Fields;
use crate::ideas::Ideas;
use crate::market::{GOODS, Good, Prices};

/// Ids never repeat. The lowest three bits hold the founding band that a
/// person descends from through their mothers. Zero means nobody.
pub type Id = u32;
pub const NOBODY: Id = 0;
pub const BANDS: u32 = 5;

pub fn band_of(id: Id) -> u32 {
    id & 7
}

/// Everything on a scale from 0 (fine) to 1 (desperate), except where noted.
#[derive(Clone, Copy, Debug, Default)]
pub struct Body {
    /// Position in cells.
    pub x: f32,
    pub y: f32,
    /// Food carried, in days for one adult.
    pub stock: f32,
    pub hunger: f32,
    pub thirst: f32,
    pub cold: f32,
    pub fatigue: f32,
    pub lonely: f32,
    pub restless: f32,
    /// 1 is healthy. A person dies at 0.
    pub health: f32,
    /// Day they last caught the plague, counted like birthdays. Zero is never.
    pub infected: u32,
}

impl Body {
    pub fn visit(&mut self, f: &mut impl Fields) {
        for value in [
            &mut self.x,
            &mut self.y,
            &mut self.stock,
            &mut self.hunger,
            &mut self.thirst,
            &mut self.cold,
            &mut self.fatigue,
            &mut self.lonely,
            &mut self.restless,
            &mut self.health,
        ] {
            f.float(value);
        }
        f.number(&mut self.infected);
    }
}

/// Lasting character, each from 0 to 1. Children take after their parents.
#[derive(Clone, Copy, Debug, Default)]
pub struct Traits {
    pub curious: f32,
    pub sociable: f32,
    pub bold: f32,
    pub generous: f32,
    pub diligent: f32,
}

impl Traits {
    pub fn to_array(self) -> [f32; 5] {
        [self.curious, self.sociable, self.bold, self.generous, self.diligent]
    }

    pub fn from_array([curious, sociable, bold, generous, diligent]: [f32; 5]) -> Self {
        Self { curious, sociable, bold, generous, diligent }
    }

    /// How alike two people are, from 0 to 1.
    pub fn likeness(self, other: Self) -> f32 {
        let (a, b) = (self.to_array(), other.to_array());
        let apart: f32 = a.iter().zip(b).map(|(a, b)| (a - b).abs()).sum();
        1.0 - apart / 5.0
    }

    pub fn visit(&mut self, f: &mut impl Fields) {
        let mut values = self.to_array();
        values.iter_mut().for_each(|value| f.float(value));
        *self = Self::from_array(values);
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Family {
    /// Day of birth, counted from the beginning of the world plus
    /// [`EPOCH`], because founders were born before it.
    pub born: u32,
    /// Whether this person can bear children.
    pub bearer: bool,
    pub partner: Id,
    /// Who looks after this person, while they are a child.
    pub carer: Id,
    /// Day the latest child was born, on the same scale as `born`.
    pub last_birth: u32,
}

pub const EPOCH: u32 = 100 * 360;

impl Family {
    pub fn visit(&mut self, f: &mut impl Fields) {
        let mut bearer = u32::from(self.bearer);
        f.number(&mut self.born);
        f.number(&mut bearer);
        f.number(&mut self.partner);
        f.number(&mut self.carer);
        f.number(&mut self.last_birth);
        self.bearer = bearer != 0;
    }
}

/// Where someone belongs, and what they know how to do.
#[derive(Clone, Copy, Debug, Default)]
pub struct Living {
    /// Region index plus one. Zero for those who live wherever they are.
    pub home: u32,
    /// Skill at growing food, from 0 to 1.
    pub farming: f32,
    pub taught_by: Id,
    /// Skill at making each good besides food, from 0 to 1.
    pub crafts: [f32; GOODS - 1],
    /// What they are carrying to trade, or are bringing home.
    pub cargo: Cargo,
    /// Region index plus one of the war they are called to, or zero.
    pub duty: u32,
    /// Ideas they have seen at work somewhere.
    pub seen: Ideas,
}

/// A load of one good. Nothing is carried if there are no units of it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cargo {
    /// Index of the good.
    pub good: u32,
    pub units: f32,
}

impl Cargo {
    pub fn new(good: Good, units: f32) -> Self {
        Self { good: good as u32, units }
    }

    pub fn load(&self) -> Option<(Good, f32)> {
        Good::from_index(self.good).filter(|_| self.units > 0.0).map(|good| (good, self.units))
    }

    /// What the load is usually worth, in days of food.
    pub fn worth(&self) -> f32 {
        self.load().map_or(0.0, |(good, units)| units * good.usual_worth())
    }
}

/// Skill at which someone is known for a craft.
pub const MASTERY: f32 = 0.6;

/// Skill at which someone can be said to know how to farm.
pub const KNOWS_FARMING: f32 = 0.3;

impl Living {
    pub fn home(&self) -> Option<usize> {
        (self.home > 0).then(|| self.home as usize - 1)
    }

    pub fn is_farmer(&self) -> bool {
        self.farming >= KNOWS_FARMING
    }

    /// The craft they are best at, if any, with their skill at it.
    pub fn trade(&self) -> Option<(Good, f32)> {
        let mut best = None;
        for (&skill, good) in self.crafts.iter().zip(Good::ALL.into_iter().skip(1)) {
            if skill > best.map_or(0.0, |(_, skill)| skill) {
                best = Some((good, skill));
            }
        }
        best
    }

    pub fn visit(&mut self, f: &mut impl Fields) {
        f.number(&mut self.home);
        f.float(&mut self.farming);
        f.number(&mut self.taught_by);
        self.crafts.iter_mut().for_each(|skill| f.float(skill));
        f.number(&mut self.cargo.good);
        f.float(&mut self.cargo.units);
        f.number(&mut self.duty);
        f.number(&mut self.seen.0);
    }
}

/// The order is part of the save format and of the page protocol.
#[repr(u8)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Activity {
    #[default]
    Rest = 0,
    Forage = 1,
    Hunt = 2,
    Fish = 3,
    KeepWarm = 4,
    Talk = 5,
    /// Walking to a place they know.
    Travel = 6,
    /// Walking to see somewhere new.
    Explore = 7,
    /// Going along with whoever looks after them.
    Follow = 8,
    /// Whatever the fields need.
    Farm = 9,
    Build = 10,
    /// Making something other than food.
    CutTimber = 11,
    DigOre = 12,
    MakeTools = 13,
    MakeCloth = 14,
    /// Carrying goods to another settlement, or home from one.
    Trade = 15,
    /// Walking to a war, and fighting in it.
    March = 16,
    Fight = 17,
}

impl Activity {
    pub const ALL: [Self; 18] = [
        Self::Rest,
        Self::Forage,
        Self::Hunt,
        Self::Fish,
        Self::KeepWarm,
        Self::Talk,
        Self::Travel,
        Self::Explore,
        Self::Follow,
        Self::Farm,
        Self::Build,
        Self::CutTimber,
        Self::DigOre,
        Self::MakeTools,
        Self::MakeCloth,
        Self::Trade,
        Self::March,
        Self::Fight,
    ];

    /// The work that makes a good, for each good besides food.
    pub const CRAFTS: [(Good, Self); GOODS - 1] = [
        (Good::Timber, Self::CutTimber),
        (Good::Ore, Self::DigOre),
        (Good::Tools, Self::MakeTools),
        (Good::Cloth, Self::MakeCloth),
    ];

    pub fn makes(self) -> Option<Good> {
        Self::CRAFTS.into_iter().find(|&(_, activity)| activity == self).map(|(good, _)| good)
    }

    pub fn is_journey(self) -> bool {
        matches!(self, Self::Travel | Self::Explore | Self::Trade | Self::March)
    }
}

/// What someone is doing, and where.
#[derive(Clone, Copy, Debug, Default)]
pub struct Plan {
    pub activity: Activity,
    /// The region they are in.
    pub here: u32,
    /// The region the plan is about.
    pub goal: u32,
    /// The next region on the way there.
    pub next: u32,
    /// Day the plan was made.
    pub since: u32,
}

impl Plan {
    pub fn visit(&mut self, f: &mut impl Fields) {
        let mut activity = self.activity as u32;
        f.number(&mut activity);
        self.activity = Activity::ALL.get(activity as usize).copied().unwrap_or_default();
        for value in [&mut self.here, &mut self.goal, &mut self.next, &mut self.since] {
            f.number(value);
        }
    }
}

/// The considerations that a choice weighs up. The order is part of the page
/// protocol.
#[repr(usize)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    Food = 0,
    Water = 1,
    Warmth = 2,
    Rest = 3,
    Company = 4,
    Curiosity = 5,
    Effort = 6,
    Danger = 7,
    /// People tend to finish what they start.
    Resolve = 8,
    /// The pull of the place they live in.
    Home = 9,
    /// Food for later rather than for today.
    Future = 10,
    /// What the work or the goods are worth to the place they live in.
    Worth = 11,
    /// Being called up by a ruler.
    Duty = 12,
}

pub const REASONS: usize = 13;

/// One thing a person could do, with what speaks for and against it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Choice {
    pub activity: Activity,
    pub goal: u32,
    pub weights: [f32; REASONS],
}

impl Choice {
    pub fn score(&self) -> f32 {
        self.weights.iter().sum()
    }

    pub fn because(mut self, reason: Reason, weight: f32) -> Self {
        self.weights[reason as usize] += weight;
        self
    }

    fn visit(&mut self, f: &mut impl Fields) {
        let mut activity = self.activity as u32;
        f.number(&mut activity);
        self.activity = Activity::ALL.get(activity as usize).copied().unwrap_or_default();
        f.number(&mut self.goal);
        self.weights.iter_mut().for_each(|weight| f.float(weight));
    }
}

/// How many options a person remembers having weighed, the chosen one first.
pub const OPTIONS: usize = 3;

/// A decision as it was made. Keeping the real numbers, instead of working out
/// a plausible story later, is what makes the explanation true.
#[derive(Clone, Copy, Debug, Default)]
pub struct Decision {
    pub day: u32,
    pub count: u32,
    pub options: [Choice; OPTIONS],
}

impl Decision {
    pub fn visit(&mut self, f: &mut impl Fields) {
        f.number(&mut self.day);
        f.number(&mut self.count);
        self.count = self.count.min(OPTIONS as u32);
        self.options.iter_mut().for_each(|option| option.visit(f));
    }

    /// The score that an option has to beat to be kept.
    pub fn bar(&self) -> f32 {
        if self.count as usize == OPTIONS {
            self.options[OPTIONS - 1].score()
        } else {
            f32::NEG_INFINITY
        }
    }

    /// Adds an option, keeping only the best few in order.
    pub fn consider(&mut self, option: Choice) {
        // Most options are worse than all that were kept, so that is checked first.
        let score = option.score();
        if self.bar() >= score {
            return;
        }
        // Several friends in one place are still one place to go.
        let kept = &self.options[..self.count as usize];
        if kept.iter().any(|o| o.activity == option.activity && o.goal == option.goal) {
            return;
        }
        let mut at = self.count as usize;
        while at > 0 && self.options[at - 1].score() < score {
            at -= 1;
        }
        self.options[at..].rotate_right(1);
        self.options[at] = option;
        self.count = (self.count + 1).min(OPTIONS as u32);
    }
}

/// Somewhere a person knows, as they last heard it was.
#[derive(Clone, Copy, Debug, Default)]
pub struct Place {
    /// Region index plus one. Zero marks an empty slot.
    pub region: u32,
    /// Day this was last seen, by them or by whoever told them.
    pub seen: u32,
    /// Food to be had in a day's work.
    pub bounty: f32,
    pub water: f32,
    /// How many people were there.
    pub people: f32,
    /// Who told them, or nobody if they saw it themselves.
    pub told_by: Id,
    /// What things were worth there, if it had a market.
    pub prices: Prices,
}

impl Place {
    pub fn at(&self) -> Option<usize> {
        (self.region > 0).then(|| self.region as usize - 1)
    }

    /// How far a memory can be trusted, fading over a year or two.
    pub fn trust(&self, today: u32) -> f32 {
        let age = today.saturating_sub(self.seen) as f32;
        260.0 / (260.0 + age)
    }
}

pub const PLACES: usize = 8;

#[derive(Clone, Copy, Debug, Default)]
pub struct Memory {
    pub places: [Place; PLACES],
}

/// Where the least of these is, by some measure, and how much that is.
fn least_of<T>(items: &[T], measure: impl Fn(&T) -> f32) -> (usize, f32) {
    items
        .iter()
        .map(measure)
        .enumerate()
        .fold((0, f32::INFINITY), |least, this| if this.1 < least.1 { this } else { least })
}

impl Memory {
    pub fn visit(&mut self, f: &mut impl Fields) {
        for place in &mut self.places {
            f.number(&mut place.region);
            f.number(&mut place.seen);
            f.float(&mut place.bounty);
            f.float(&mut place.water);
            f.float(&mut place.people);
            f.number(&mut place.told_by);
            f.number(&mut place.prices.0);
        }
    }

    pub fn of(&self, region: usize) -> Option<&Place> {
        self.places.iter().find(|place| place.at() == Some(region))
    }

    /// Stores a place, in place of the least useful one if there is no room.
    /// Returns true if it was new to them.
    pub fn learn(&mut self, place: Place, today: u32) -> bool {
        if let Some(known) = self.places.iter_mut().find(|p| p.region == place.region) {
            if place.seen >= known.seen {
                *known = place;
            }
            return false;
        }
        let worth = |p: &Place| {
            if p.region == 0 {
                -1.0
            } else {
                let market = if p.prices.is_known() { 1.2 } else { 0.0 };
                (p.bounty + p.water * 0.5 + p.people * 0.05 + market + 0.2) * p.trust(today)
            }
        };
        self.places[least_of(&self.places, worth).0] = place;
        true
    }

    pub fn forget(&mut self, region: usize) {
        if let Some(place) = self.places.iter_mut().find(|p| p.at() == Some(region)) {
            *place = Place::default();
        }
    }
}

/// The order is part of the page protocol.
#[repr(u8)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Tie {
    #[default]
    Friend = 0,
    Partner = 1,
    Parent = 2,
    Child = 3,
    Sibling = 4,
}

impl Tie {
    const ALL: [Self; 5] = [Self::Friend, Self::Partner, Self::Parent, Self::Child, Self::Sibling];
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Bond {
    pub id: Id,
    /// From 0 to 1.
    pub warmth: f32,
    pub tie: Tie,
}

pub const BONDS: usize = 8;

#[derive(Clone, Copy, Debug, Default)]
pub struct Bonds {
    pub all: [Bond; BONDS],
}

impl Bonds {
    pub fn visit(&mut self, f: &mut impl Fields) {
        for bond in &mut self.all {
            let mut tie = bond.tie as u32;
            f.number(&mut bond.id);
            f.float(&mut bond.warmth);
            f.number(&mut tie);
            bond.tie = Tie::ALL.get(tie as usize).copied().unwrap_or_default();
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = &Bond> {
        self.all.iter().filter(|bond| bond.id != NOBODY)
    }

    pub fn with(&self, id: Id) -> Option<&Bond> {
        self.iter().find(|bond| bond.id == id)
    }

    /// Warms a bond, starting one if they have room for it in their life.
    pub fn warm(&mut self, id: Id, by: f32) -> f32 {
        if let Some(bond) = self.all.iter_mut().find(|bond| bond.id == id) {
            bond.warmth = (bond.warmth + by * (1.0 - bond.warmth)).min(1.0);
            return bond.warmth;
        }
        self.add(Bond { id, warmth: by, tie: Tie::Friend });
        by
    }

    /// Adds a bond, letting go of the faintest friendship if needed.
    pub fn add(&mut self, bond: Bond) {
        if let Some(known) = self.all.iter_mut().find(|known| known.id == bond.id) {
            *known = bond;
            return;
        }
        let ease = |b: &Bond| match (b.id, b.tie) {
            (NOBODY, _) => -1.0,
            (_, Tie::Friend) => b.warmth,
            (_, Tie::Sibling) => 1.0 + b.warmth,
            (_, Tie::Parent | Tie::Child) => 2.0 + b.warmth,
            (_, Tie::Partner) => 4.0,
        };
        let (faintest, least) = least_of(&self.all, ease);
        if least < ease(&bond) {
            self.all[faintest] = bond;
        }
    }
}

/// Turning points in a life. The order is part of the page protocol.
#[repr(u8)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Moment {
    #[default]
    Nothing = 0,
    Born = 1,
    CameOfAge = 2,
    Paired = 3,
    HadChild = 4,
    Lost = 5,
    Starving = 6,
    /// Someone fed them when they had nothing.
    WasFed = 7,
    Discovered = 8,
    Hurt = 9,
    Freezing = 10,
    Parched = 11,
    /// Worked out how to grow food, with nobody to learn it from.
    Invented = 12,
    /// Learned to farm from someone.
    Learned = 13,
    /// Made their home somewhere.
    Settled = 14,
    /// Built the home that turned a camp into a settlement.
    Founded = 15,
    /// Came home from their first trade.
    Traded = 16,
    /// Became known for a craft.
    Mastered = 17,
    /// Was chosen to lead a settlement.
    Led = 18,
    /// Led a settlement out of its realm.
    Rebelled = 19,
    WentToWar = 20,
    /// Had an idea. `other` says which one.
    Devised = 21,
    /// Finished a building that everybody in town uses. `other` says which one.
    Raised = 22,
    /// Set foot on a shore that nobody can walk to from where they came from.
    Crossed = 23,
    /// Lived through a disaster that could have killed them.
    Survived = 24,
    /// Got over the plague.
    Recovered = 25,
    /// Lost the ground under their feet.
    Fled = 26,
    /// Lost their boat, and reached the shore alive.
    Shipwrecked = 27,
}

impl Moment {
    const ALL: [Self; 28] = [
        Self::Nothing,
        Self::Born,
        Self::CameOfAge,
        Self::Paired,
        Self::HadChild,
        Self::Lost,
        Self::Starving,
        Self::WasFed,
        Self::Discovered,
        Self::Hurt,
        Self::Freezing,
        Self::Parched,
        Self::Invented,
        Self::Learned,
        Self::Settled,
        Self::Founded,
        Self::Traded,
        Self::Mastered,
        Self::Led,
        Self::Rebelled,
        Self::WentToWar,
        Self::Devised,
        Self::Raised,
        Self::Crossed,
        Self::Survived,
        Self::Recovered,
        Self::Fled,
        Self::Shipwrecked,
    ];

    fn from_code(code: u32) -> Self {
        Self::ALL.into_iter().find(|&moment| moment as u32 == code).unwrap_or_default()
    }

    /// Moments that matter less give way first when a life grows full.
    fn weight(self) -> u32 {
        match self {
            Self::Nothing => 0,
            Self::Discovered | Self::Hurt => 1,
            Self::Starving | Self::WasFed | Self::Freezing | Self::Parched | Self::Survived => 2,
            Self::CameOfAge | Self::Lost | Self::Learned | Self::Settled | Self::Recovered => 3,
            Self::Traded | Self::Mastered | Self::Led | Self::Raised => 3,
            Self::HadChild | Self::Paired | Self::Fled => 4,
            Self::Crossed | Self::Shipwrecked => 4,
            Self::Rebelled | Self::WentToWar => 4,
            Self::Born | Self::Invented | Self::Founded | Self::Devised => 5,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Event {
    pub day: u32,
    pub moment: Moment,
    /// The other person involved, if any, or the idea that they had.
    pub other: Id,
    pub region: u32,
}

pub const EVENTS: usize = 12;

/// A short biography, oldest first.
#[derive(Clone, Copy, Debug, Default)]
pub struct Story {
    pub events: [Event; EVENTS],
}

impl Story {
    pub fn visit(&mut self, f: &mut impl Fields) {
        for event in &mut self.events {
            let mut moment = event.moment as u32;
            f.number(&mut event.day);
            f.number(&mut moment);
            f.number(&mut event.other);
            f.number(&mut event.region);
            event.moment = Moment::from_code(moment);
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = &Event> {
        self.events.iter().filter(|event| event.moment != Moment::Nothing)
    }

    pub fn add(&mut self, event: Event) {
        let alike = |e: &Event| {
            e.moment == event.moment && e.moment.weight() <= 2 && event.day < e.day + 360
        };
        // A hard winter is one memory, not thirty.
        if self.events.iter().any(alike) {
            return;
        }
        let mut lightest = 0;
        for i in 1..EVENTS {
            if self.events[i].moment.weight() < self.events[lightest].moment.weight() {
                lightest = i;
            }
        }
        self.events[lightest..].rotate_left(1);
        self.events[EVENTS - 1] = event;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn option(goal: u32, weight: f32) -> Choice {
        Choice { activity: Activity::Travel, goal, ..Default::default() }
            .because(Reason::Food, weight)
    }

    #[test]
    fn a_decision_keeps_the_best_options_in_order() {
        let mut decision = Decision::default();
        for (goal, weight) in [(1, 0.2), (2, 0.9), (2, 0.9), (3, 0.1), (4, 0.5), (5, 0.7)] {
            decision.consider(option(goal, weight));
        }
        assert_eq!(decision.count, 3);
        assert_eq!(decision.options.map(|option| option.goal), [2, 5, 4]);
    }

    #[test]
    fn friendships_give_way_but_family_stays() {
        let mut bonds = Bonds::default();
        bonds.add(Bond { id: 1, warmth: 0.8, tie: Tie::Partner });
        bonds.add(Bond { id: 2, warmth: 0.1, tie: Tie::Child });
        for id in 10..40 {
            bonds.warm(id, 0.2 + id as f32 * 0.01);
        }
        assert!(bonds.with(1).is_some() && bonds.with(2).is_some());
        assert!(bonds.with(39).is_some() && bonds.with(10).is_none());
        assert_eq!(bonds.iter().count(), BONDS);
    }

    #[test]
    fn memory_keeps_the_most_useful_places() {
        let place = |region, bounty| Place { region, seen: 100, bounty, ..Default::default() };
        let mut memory = Memory::default();
        assert!(memory.learn(place(1, 0.0), 100));
        for region in 2..=9 {
            memory.learn(place(region, 2.0), 100);
        }
        assert!(memory.of(0).is_none(), "the barren place should be forgotten first");
        assert!(memory.of(8).is_some());
        assert!(!memory.learn(place(9, 1.0), 100), "a known place is not new");
        assert_eq!(memory.of(8).unwrap().bounty, 1.0);
    }

    #[test]
    fn a_full_life_remembers_what_mattered() {
        let mut story = Story::default();
        let event = |day, moment| Event { day, moment, ..Default::default() };
        story.add(event(1, Moment::Born));
        story.add(event(5000, Moment::Paired));
        for year in 0..40 {
            story.add(event(6000 + year * 400, Moment::Starving));
        }
        let kept: Vec<Moment> = story.iter().map(|event| event.moment).collect();
        assert_eq!(kept.len(), EVENTS);
        assert_eq!(kept[..2], [Moment::Born, Moment::Paired]);
    }
}
