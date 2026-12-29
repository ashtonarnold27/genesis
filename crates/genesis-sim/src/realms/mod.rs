//! Leaders, realms and what passes between them.
//!
//! A settlement follows whoever its people think most of. Leaders weigh up
//! their neighbours the way people weigh up their day, as a plain sum of
//! motives, and out of that come pacts, unions and wars. Nothing holds a realm
//! together but the patience of its towns, so realms also fall apart.

use genesis_core::Stream;

use crate::civics::Civic;
use crate::codec::{Fields, Reader, SnapshotError};
use crate::ideas::Idea;
use crate::land::Land;
use crate::people::People;
use crate::people::record::{Id, NOBODY};
use crate::works::Works;

mod council;
mod rule;
mod war;

const YEAR: u32 = 360;
const MONTH: u32 = 30;
/// Grown residents that make a settlement a realm of its own.
const FOLLOWING: usize = 10;
/// How far apart settlements can be and still be neighbours, in regions.
const NEAR: f32 = 6.0;
/// Days between looks at the neighbours.
const COUNCIL: u32 = 4 * MONTH;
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
