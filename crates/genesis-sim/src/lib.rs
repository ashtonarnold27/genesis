//! The running world: time, commands and the systems that change state.
//!
//! State is a pure function of the world parameters, the command log and the
//! tick. Nothing else may influence it: no clocks, no thread timing, no
//! unordered collections. See `docs/adr/0002-command-log.md`.

pub mod acts;
pub mod calendar;
pub mod civics;
mod codec;
pub mod crafts;
mod deeds;
pub mod ecology;
pub mod environment;
pub mod fires;
mod ground;
pub mod ideas;
pub mod land;
pub mod market;
pub mod people;
pub mod realms;
pub mod roads;
pub mod sea;
pub mod survey;
pub mod works;

use std::sync::Arc;

use genesis_core::{Grid, StateHasher, Stream};
use genesis_worldgen::World;

pub use acts::{Act, Deed, Toll};
pub use calendar::Date;
pub use codec::SnapshotError;
use codec::{Reader, Writer};
use ecology::Ecology;
use environment::Environment;
use fires::Fires;
use ground::{Atlas, Draft, Ground};
use land::Land;
use people::record::EPOCH;
use people::{People, Surroundings};
use realms::Realms;
use roads::Roads;
use works::Works;

/// Raise this whenever the same inputs would produce different state.
pub const ENGINE_VERSION: u32 = 10;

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
    /// Does something to one place.
    Act(Act),
}

impl Command {
    /// A kind and four numbers, for the log's outside form.
    pub fn to_code(self) -> (u32, [f32; 4]) {
        match self {
            Self::SetClimate { warmth, rainfall } => (0, [warmth, rainfall, 0.0, 0.0]),
            Self::Act(Act { deed, x, y, radius, strength }) => {
                (deed as u32, [x, y, radius, strength])
            }
        }
    }

    pub fn from_code(kind: u32, [a, b, c, d]: [f32; 4]) -> Option<Self> {
        if kind == 0 {
            return Some(Self::SetClimate { warmth: a, rainfall: b });
        }
        let deed = Deed::from_code(kind)?;
        Some(Self::Act(Act { deed, x: a, y: b, radius: c, strength: d }))
    }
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
    atlas: Arc<Atlas>,
    /// The land as it is now.
    ground: Arc<Ground>,
    /// The same land for walking and living on.
    land: Arc<Land>,
    /// Changes to the land whose consequences are not worked out yet.
    draft: Option<Draft>,
    /// Whether the land has changed since life last took notice, which it does
    /// at the start of a day.
    unsettled: bool,
    /// For everything that acts leave to chance.
    fate: Stream,
    ecology: Ecology,
    fires: Fires,
    works: Works,
    roads: Roads,
    people: People,
    realms: Realms,
    /// The luck of wars, fixed by the world.
    fortune: Stream,
}

impl Simulation {
    pub fn new(world: &World) -> Self {
        let atlas = Arc::new(Atlas::new(world));
        let ground = atlas.first.clone();
        let land = ground.land.clone();
        let environment = Environment::new(world, ground.norms.clone());
        let ecology = Ecology::new(&land);
        let (works, roads) = (Works::new(world.params.seed, &land), Roads::new(&land));
        let people = People::new(world.params.seed, &land, &ecology, &environment, &works);
        Self {
            world_hash: world.hash(),
            tick: 0,
            log: Vec::new(),
            environment,
            fires: Fires::new(&land),
            atlas,
            ground,
            land,
            draft: None,
            unsettled: false,
            fate: Stream::new(world.params.seed, "fate"),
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

    /// The land as it was made, before anyone changed it.
    pub fn first_land(&self) -> &Land {
        &self.atlas.first.land
    }

    /// Geography as it is now. Call `refresh` first if land may have changed.
    pub fn world(&self) -> &World {
        &self.ground.world
    }

    /// Height of the ground with all changes, even those whose consequences
    /// are not worked out yet.
    pub fn elevation(&self) -> &Grid<f32> {
        self.draft.as_ref().map_or(&self.ground.world.elevation, |draft| &draft.canvas.elevation)
    }

    /// A number that differs whenever the land does.
    pub fn land_key(&self) -> u64 {
        let mut hasher = StateHasher::new();
        self.hash_land(&mut hasher);
        hasher.finish()
    }

    /// Land is not saved, because it follows from these acts.
    fn hash_land(&self, hasher: &mut StateHasher) {
        for entry in &self.log {
            if let Command::Act(act) = entry.command
                && act.dab().is_some()
            {
                hasher.write_u64(u64::from(act.deed as u8));
                hasher.write_f32s(&[act.x, act.y, act.radius, act.strength]);
            }
        }
    }

    pub fn fires(&self) -> &Fires {
        &self.fires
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
    pub fn apply(&mut self, command: Command) -> Toll {
        match command {
            Command::SetClimate { warmth, rainfall } => {
                let finite = |v: f32, fallback: f32| if v.is_finite() { v } else { fallback };
                let warmth = finite(warmth, 0.0).clamp(-15.0, 15.0);
                let rainfall = finite(rainfall, 1.0).clamp(0.0, 3.0);
                self.environment.set_climate(warmth, rainfall);
                let command = Command::SetClimate { warmth, rainfall };
                // Only the last setting of a day has any effect, so earlier ones
                // from the same day are not worth remembering.
                if self.log.last().is_some_and(|last| {
                    last.tick == self.tick && matches!(last.command, Command::SetClimate { .. })
                }) {
                    self.log.pop();
                }
                self.log.push(LoggedCommand { tick: self.tick, command });
                Toll::default()
            }
            Command::Act(act) => {
                let world = &self.ground.world;
                let act = act.sanitised(world.elevation.width(), world.elevation.height());
                self.log.push(LoggedCommand { tick: self.tick, command: Command::Act(act) });
                // Its victims stand on the land that earlier acts left behind.
                let toll = if act.deed.is_brush() { Toll::default() } else { self.perform(act) };
                if act.dab().is_some() {
                    self.draft.get_or_insert_with(|| Draft::of(&self.ground)).add(act);
                    self.unsettled = true;
                }
                toll
            }
        }
    }

    /// Works out what changes to the land lead to. Time does this by itself, so
    /// it only matters for looking at the world in between.
    pub fn refresh(&mut self) {
        if let Some(draft) = self.draft.take() {
            self.stand_on(draft.finish(&self.atlas));
        }
    }

    fn stand_on(&mut self, ground: Arc<Ground>) {
        self.environment.fit(ground.norms.clone());
        self.land = ground.land.clone();
        self.ground = ground;
    }

    /// Lets everything alive and everything built follow the changed land.
    fn settle(&mut self) {
        if !self.unsettled {
            return;
        }
        self.refresh();
        self.unsettled = false;
        self.ecology.fit(&self.land);
        self.roads.fit(&self.land);
        self.fires.fit(&self.land);
        for (site, region) in self.works.sites.iter_mut().zip(&self.land.regions) {
            if !region.is_habitable() {
                *site = works::Site::default();
            }
        }
        let today = self.today();
        self.people.find_footing(&self.land, today);
    }

    pub fn advance(&mut self, days: u64) {
        for _ in 0..days {
            self.settle();
            self.environment.step(self.tick);
            self.ecology.step(&self.land, &self.environment);
            self.fires.step(
                &self.land,
                &self.environment,
                &mut self.ecology,
                &mut self.works,
                self.fate,
                self.tick,
            );
            self.people.gather();
            let today = self.today();
            self.people.suffer(&self.land, &self.roads, &self.fires, today, self.fate);
            self.works.step(&self.land, &self.environment, self.people.crowd());
            self.roads.step();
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
        self.hash_land(&mut hasher);
        hasher.write_u64(u64::from(self.unsettled));
        self.environment.hash_into(&mut hasher);
        self.fires.clone().visit(&mut hasher);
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
            let (kind, numbers) = entry.command.to_code();
            writer.u64(entry.tick);
            writer.u32(kind);
            numbers.into_iter().for_each(|number| writer.f32(number));
        }
        writer.u32(u32::from(self.unsettled));
        self.fires.clone().visit(&mut writer);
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
            let kind = reader.u32()?;
            let numbers = [reader.f32()?, reader.f32()?, reader.f32()?, reader.f32()?];
            let command = Command::from_code(kind, numbers).ok_or(SnapshotError::Damaged)?;
            if tick > simulation.tick {
                return Err(SnapshotError::Damaged);
            }
            simulation.log.push(LoggedCommand { tick, command });
        }
        simulation.unsettled = reader.u32()? != 0;
        simulation.fires.read(&mut reader)?;
        simulation.environment.read(&mut reader)?;
        simulation.ecology.visit(&mut reader);
        simulation.works.read(&mut reader)?;
        simulation.roads.read(&mut reader)?;
        simulation.people.read(&mut reader)?;
        let regions = simulation.land.regions.len();
        simulation.realms.read(&mut reader, regions)?;
        reader.finish()?;
        simulation.rebuild_ground();
        Ok(simulation)
    }

    /// Finds or works out the land that belongs to the log.
    fn rebuild_ground(&mut self) {
        let (width, height) = {
            let map = &self.atlas.first.world.elevation;
            (map.width(), map.height())
        };
        let shaping = self.log.iter().filter_map(|entry| match entry.command {
            // Whoever altered the bytes may have altered the numbers too.
            Command::Act(act) => act.dab().map(|_| act.sanitised(width, height)),
            Command::SetClimate { .. } => None,
        });
        let acts: Vec<Act> = shaping.collect();
        let ground = match self.atlas.find(&acts) {
            Some(known) => known,
            None => Draft::from_acts(&self.atlas, acts).finish(&self.atlas),
        };
        self.stand_on(ground);
    }
}
