//! The running world: time, commands and the systems that change state.
//!
//! State is a pure function of the world parameters, the command log and the
//! tick. Nothing else may influence it: no clocks, no thread timing, no
//! unordered collections. See `docs/adr/0002-command-log.md`.

pub mod calendar;
mod codec;
pub mod crafts;
pub mod ecology;
pub mod environment;
pub mod ideas;
pub mod land;
pub mod market;
pub mod people;
pub mod realms;
pub mod roads;
pub mod survey;
pub mod works;

use genesis_core::{StateHasher, Stream};
use genesis_worldgen::World;

pub use calendar::Date;
pub use codec::SnapshotError;
use codec::{Reader, Writer};
use ecology::Ecology;
use environment::Environment;
use land::Land;
use people::record::EPOCH;
use people::{People, Surroundings};
use realms::Realms;
use roads::Roads;
use works::Works;

/// Raise this whenever the same inputs would produce different state.
pub const ENGINE_VERSION: u32 = 6;

/// An outside influence on the world. Commands are the only way in.
///
/// Pausing and changing speed are not commands: they change how fast a person
/// watches history, not what happens in it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Command {
    /// Shifts the climate for good, until the next such command.
    SetClimate {
        /// Degrees Celsius relative to the generated climate.
        warmth: f32,
        /// Multiplier on the generated rainfall.
        rainfall: f32,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LoggedCommand {
    pub tick: u64,
    pub command: Command,
}

/// One timeline of one world. A tick is one day.
#[derive(Clone)]
pub struct Simulation {
    world_hash: u64,
    tick: u64,
    log: Vec<LoggedCommand>,
    environment: Environment,
    land: Land,
    ecology: Ecology,
    works: Works,
    roads: Roads,
    people: People,
    realms: Realms,
    /// The luck of wars, fixed by the world.
    fortune: Stream,
}

impl Simulation {
    pub fn new(world: &World) -> Self {
        let environment = Environment::new(world);
        let land = Land::new(world);
        let ecology = Ecology::new(&land);
        let (works, roads) = (Works::new(world.params.seed, &land), Roads::new(&land));
        let people = People::new(world.params.seed, &land, &ecology, &environment, &works);
        Self {
            world_hash: world.hash(),
            tick: 0,
            log: Vec::new(),
            environment,
            land,
            ecology,
            works,
            roads,
            people,
            realms: Realms::default(),
            fortune: Stream::new(world.params.seed, "realms"),
        }
    }

    /// Rebuilds a timeline from nothing but its command log.
    pub fn replay(world: &World, log: &[LoggedCommand], until: u64) -> Self {
        let mut simulation = Self::new(world);
        for entry in log.iter().take_while(|entry| entry.tick <= until) {
            simulation.advance(entry.tick - simulation.tick);
            simulation.apply(entry.command);
        }
        simulation.advance(until - simulation.tick);
        simulation
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    pub fn date(&self) -> Date {
        Date::from_tick(self.tick)
    }

    pub fn log(&self) -> &[LoggedCommand] {
        &self.log
    }

    pub fn environment(&self) -> &Environment {
        &self.environment
    }

    pub fn land(&self) -> &Land {
        &self.land
    }

    pub fn ecology(&self) -> &Ecology {
        &self.ecology
    }

    pub fn works(&self) -> &Works {
        &self.works
    }

    pub fn roads(&self) -> &Roads {
        &self.roads
    }

    pub fn people(&self) -> &People {
        &self.people
    }

    pub fn realms(&self) -> &Realms {
        &self.realms
    }

    /// Today on the scale that people's lives are recorded in.
    pub fn today(&self) -> u32 {
        EPOCH.saturating_add(u32::try_from(self.tick).unwrap_or(u32::MAX))
    }

    /// Applies a command now and records it in history.
    pub fn apply(&mut self, command: Command) {
        match command {
            Command::SetClimate { warmth, rainfall } => {
                let finite = |v: f32, fallback: f32| if v.is_finite() { v } else { fallback };
                let warmth = finite(warmth, 0.0).clamp(-15.0, 15.0);
                let rainfall = finite(rainfall, 1.0).clamp(0.0, 3.0);
                self.environment.set_climate(warmth, rainfall);
                let command = Command::SetClimate { warmth, rainfall };
                // Only the last setting of a day has any effect, so earlier ones
                // from the same day are not worth remembering.
                if self.log.last().is_some_and(|last| last.tick == self.tick) {
                    self.log.pop();
                }
                self.log.push(LoggedCommand { tick: self.tick, command });
            }
        }
    }

    pub fn advance(&mut self, days: u64) {
        for _ in 0..days {
            self.environment.step(self.tick);
            self.ecology.step(&self.land, &self.environment);
            self.people.gather();
            self.works.step(&self.land, &self.environment, self.people.crowd());
            self.roads.step();
            let today = self.today();
            self.realms.step(&self.land, &mut self.works, &mut self.people, &self.fortune, today);
            let mut surroundings = Surroundings {
                land: &self.land,
                environment: &self.environment,
                ecology: &mut self.ecology,
                works: &mut self.works,
                roads: &mut self.roads,
                realms: &mut self.realms,
            };
            self.people.step(&mut surroundings, today);
            self.tick += 1;
        }
    }

    /// A fingerprint of the complete state. Equal hashes mean equal futures.
    pub fn hash(&self) -> u64 {
        let mut hasher = StateHasher::new();
        hasher.write_u64(self.world_hash);
        hasher.write_u64(self.tick);
        self.environment.hash_into(&mut hasher);
        self.ecology.clone().visit(&mut hasher);
        self.works.clone().visit(&mut hasher);
        self.roads.clone().visit(&mut hasher);
        self.people.clone().visit(&mut hasher);
        self.realms.clone().visit(&mut hasher);
        hasher.finish()
    }

    /// Everything needed to continue, apart from the world itself, which is
    /// cheaper to regenerate than to store.
    pub fn snapshot(&self) -> Vec<u8> {
        let mut writer = Writer::new();
        writer.u32(ENGINE_VERSION);
        writer.u64(self.world_hash);
        writer.u64(self.tick);
        writer.u32(self.log.len() as u32);
        for entry in &self.log {
            let Command::SetClimate { warmth, rainfall } = entry.command;
            writer.u64(entry.tick);
            writer.f32(warmth);
            writer.f32(rainfall);
        }
        self.environment.write(&mut writer);
        self.ecology.clone().visit(&mut writer);
        self.works.clone().visit(&mut writer);
        self.roads.clone().visit(&mut writer);
        self.people.clone().visit(&mut writer);
        self.realms.clone().visit(&mut writer);
        writer.finish()
    }

    /// Continues from a snapshot of the same world.
    pub fn restore(world: &World, bytes: &[u8]) -> Result<Self, SnapshotError> {
        Self::restore_from(&Self::new(world), bytes)
    }

    /// Like `restore`, but takes everything fixed by the world from its first
    /// day. That is dozens of times faster, which scrubbing depends on.
    pub fn restore_from(origin: &Self, bytes: &[u8]) -> Result<Self, SnapshotError> {
        debug_assert!(origin.tick == 0 && origin.log.is_empty(), "the origin must be untouched");
        let mut reader = Reader::new(bytes)?;
        if reader.u32()? != ENGINE_VERSION {
            return Err(SnapshotError::WrongVersion);
        }
        let mut simulation = origin.clone();
        if reader.u64()? != simulation.world_hash {
            return Err(SnapshotError::WrongWorld);
        }
        simulation.tick = reader.u64()?;
        for _ in 0..reader.u32()? {
            let tick = reader.u64()?;
            let command = Command::SetClimate { warmth: reader.f32()?, rainfall: reader.f32()? };
            simulation.log.push(LoggedCommand { tick, command });
        }
        simulation.environment.read(&mut reader)?;
        simulation.ecology.visit(&mut reader);
        simulation.works.read(&mut reader)?;
        simulation.roads.read(&mut reader)?;
        simulation.people.read(&mut reader)?;
        let regions = simulation.land.regions.len();
        simulation.realms.read(&mut reader, regions)?;
        reader.finish()?;
        Ok(simulation)
    }
}
