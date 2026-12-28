//! Browser bindings. This crate only converts types; the rules live elsewhere.
//!
//! Every array is returned as its own typed array rather than a view into
//! WebAssembly memory, so the worker can transfer it to the page and later
//! memory growth cannot invalidate it.

mod citizen;
mod politics;
mod settlement;
mod textures;

use genesis_core::seed_from_text;
use genesis_sim::people::{place_name, record::band_of};
use genesis_sim::survey::Surveyor;
use genesis_sim::{Command, ENGINE_VERSION, Simulation};
use genesis_worldgen::{Generator, World, WorldParams};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(js_name = engineVersion)]
pub fn engine_version() -> u32 {
    ENGINE_VERSION
}

/// Generates a world in short steps, so the worker can report progress.
#[wasm_bindgen]
pub struct WorldBuilder {
    generator: Generator,
    world: Option<World>,
}

#[wasm_bindgen]
impl WorldBuilder {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        seed: &str,
        width: usize,
        height: usize,
        plates: usize,
        land_fraction: f32,
        warmth: f32,
        rainfall: f32,
        mountains: f32,
    ) -> Self {
        let seed = seed_from_text(seed);
        let params =
            WorldParams { seed, width, height, plates, land_fraction, warmth, rainfall, mountains };
        Self { generator: Generator::new(params), world: None }
    }

    /// Does one step of work. Returns true once the world is finished.
    pub fn advance(&mut self) -> bool {
        if self.world.is_none() {
            self.world = self.generator.advance();
        }
        self.world.is_some()
    }

    pub fn stage(&self) -> u8 {
        self.generator.stage() as u8
    }

    pub fn progress(&self) -> f32 {
        if self.world.is_some() { 1.0 } else { self.generator.progress() }
    }

    /// Hands over the finished world, ready to run.
    pub fn finish(self) -> Result<Engine, JsError> {
        let world = self.world.ok_or_else(|| JsError::new("the world is not finished"))?;
        let origin = Simulation::new(&world);
        let (simulation, surveyor) = (origin.clone(), Surveyor::default());
        Ok(Engine { simulation, origin, world, surveyor })
    }
}

/// Paths fainter than this are not worth drawing.
const SEEN: f32 = 0.08;

/// A finished world and its running simulation.
#[wasm_bindgen]
pub struct Engine {
    world: World,
    /// The first day, kept so that going back in time is quick.
    origin: Simulation,
    simulation: Simulation,
    surveyor: Surveyor,
}

#[wasm_bindgen]
impl Engine {
    pub fn width(&self) -> usize {
        self.world.elevation.width()
    }

    pub fn height(&self) -> usize {
        self.world.elevation.height()
    }

    /// Fingerprint of the generated world, as 16 hexadecimal digits.
    #[wasm_bindgen(js_name = worldHash)]
    pub fn world_hash(&self) -> String {
        format!("{:016x}", self.world.hash())
    }

    /// Fingerprint of the running simulation, as 16 hexadecimal digits.
    #[wasm_bindgen(js_name = stateHash)]
    pub fn state_hash(&self) -> String {
        format!("{:016x}", self.simulation.hash())
    }

    /// Half floats: elevation in km, slope east, slope south, shore distance.
    #[wasm_bindgen(js_name = terrainTexture)]
    pub fn terrain_texture(&self) -> Vec<u16> {
        textures::terrain(&self.world)
    }

    /// Bytes: temperature, rainfall, sunlight, exposure.
    #[wasm_bindgen(js_name = climateTexture)]
    pub fn climate_texture(&self) -> Vec<u8> {
        textures::climate(&self.world)
    }

    pub fn elevation(&self) -> Vec<f32> {
        self.world.elevation.data().to_vec()
    }

    pub fn temperature(&self) -> Vec<f32> {
        self.world.temperature.data().to_vec()
    }

    pub fn rainfall(&self) -> Vec<f32> {
        self.world.rainfall.data().to_vec()
    }

    pub fn discharge(&self) -> Vec<f32> {
        self.world.discharge.data().to_vec()
    }

    pub fn biome(&self) -> Vec<u8> {
        self.world.biome.data().to_vec()
    }

    pub fn plate(&self) -> Vec<u8> {
        self.world.plate.data().to_vec()
    }

    /// `x, y, discharge` for each river point.
    #[wasm_bindgen(js_name = riverPoints)]
    pub fn river_points(&self) -> Vec<f32> {
        self.world.rivers.points.clone()
    }

    #[wasm_bindgen(js_name = riverLengths)]
    pub fn river_lengths(&self) -> Vec<u32> {
        self.world.rivers.lengths.clone()
    }

    /// The line that water follows from a cell to the sea, as `x, y` pairs.
    pub fn downstream(&self, cell: usize) -> Vec<f32> {
        let crossing = |&i: &u32| <[f32; 2]>::from(self.world.rivers.crossings[i as usize]);
        self.world.downstream(cell).iter().flat_map(crossing).collect()
    }

    // The simulation.

    pub fn advance(&mut self, days: u32) {
        self.simulation.advance(u64::from(days));
    }

    /// Days since the beginning. A double is exact for 24 trillion years.
    pub fn tick(&self) -> f64 {
        self.simulation.tick() as f64
    }

    #[wasm_bindgen(js_name = setClimate)]
    pub fn set_climate(&mut self, warmth: f32, rainfall: f32) {
        self.simulation.apply(Command::SetClimate { warmth, rainfall });
    }

    #[wasm_bindgen(js_name = climateWarmth)]
    pub fn climate_warmth(&self) -> f32 {
        self.simulation.environment().warmth()
    }

    #[wasm_bindgen(js_name = climateRainfall)]
    pub fn climate_rainfall(&self) -> f32 {
        self.simulation.environment().rainfall()
    }

    #[wasm_bindgen(js_name = regionsWide)]
    pub fn regions_wide(&self) -> usize {
        self.simulation.environment().width()
    }

    #[wasm_bindgen(js_name = regionsHigh)]
    pub fn regions_high(&self) -> usize {
        self.simulation.environment().height()
    }

    /// Bytes per region: snow, greenness, soil water, temperature departure.
    pub fn weather(&self) -> Vec<u8> {
        self.simulation.environment().view()
    }

    // The people.

    /// `id, x, y, activity` for everyone alive, ordered by id.
    pub fn people(&self) -> Vec<f32> {
        let people = self.simulation.people();
        let mut out = Vec::with_capacity(people.len() * 4);
        for (i, body) in people.bodies.iter().enumerate() {
            let activity = f32::from(people.plans[i].activity as u8);
            out.extend([people.ids[i] as f32, body.x, body.y, activity]);
        }
        out
    }

    /// Bytes per region: wild food, people (five steps each), fields (one step
    /// for six plots), trade (one step for 20 days of food).
    pub fn life(&self) -> Vec<u8> {
        let (ecology, people) = (self.simulation.ecology(), self.simulation.people());
        let works = self.simulation.works();
        let crowd = people.crowd().iter().enumerate();
        crowd
            .flat_map(|(region, &people)| {
                let fields = (works.sites[region].fields / 6.0).min(255.0) as u8;
                let trade = (works.sites[region].commerce.volume() / 20.0).ceil().min(255.0) as u8;
                [ecology.view(region), people.saturating_mul(5).min(255) as u8, fields, trade]
            })
            .collect()
    }

    /// Sixteen numbers for each completed year: people alive, births, deaths
    /// from hunger, thirst, cold, injury, illness, age and war, regions lived in,
    /// settlements, farmers, worth of trade and people known for a craft,
    /// realms and ideas.
    pub fn history(&self) -> Vec<u32> {
        let years = self.simulation.people().history.iter();
        years
            .flat_map(|year| {
                let [a, b, c, d, e, f, g] = year.deaths;
                let place =
                    [year.regions, year.settlements, year.farmers, year.traded, year.crafters];
                let place = place.into_iter().chain([year.realms, year.ideas]);
                let life = [year.alive, year.births, a, b, c, d, e, f, g];
                life.into_iter().chain(place)
            })
            .collect()
    }

    /// `region, x, y, people, homes, fields, sown, growth, named, realm` for each place
    /// that people have worked on, ordered by region.
    pub fn sites(&self) -> Vec<f32> {
        let (land, crowd) = (self.simulation.land(), self.simulation.people().crowd());
        let sites = self.simulation.works().sites.iter().enumerate();
        sites
            .filter(|(_, site)| site.is_used())
            .flat_map(|(region, site)| {
                let [x, y] = land.regions[region].camp;
                let people = f32::from(crowd[region]);
                let realm = self.simulation.realms().find(site.realm);
                let realm = realm.map_or(0.0, |realm| realm.id as f32);
                let named = f32::from(u8::from(site.is_settlement()));
                let work = [site.homes, site.fields, site.sown, site.growth, named, realm];
                [region as f32, x, y, people].into_iter().chain(work)
            })
            .collect()
    }

    /// The name of the settlement in a region, or nothing if there is none.
    #[wasm_bindgen(js_name = settlementName)]
    pub fn settlement_name(&self, region: usize) -> Option<String> {
        let site = self.simulation.works().sites.get(region)?;
        let (seed, band) = (self.world.params.seed, band_of(site.founder));
        site.is_settlement().then(|| place_name(seed, self.simulation.land(), region, band))
    }

    /// One region's works as JSON, or nothing if there are none.
    pub fn site(&self, region: usize) -> Option<String> {
        settlement::describe(&self.simulation, self.world.params.seed, region)
    }

    /// `x, y, quality` for each point of each road.
    #[wasm_bindgen(js_name = roadPoints)]
    pub fn road_points(&mut self) -> Vec<f32> {
        let (land, mut points) = (self.simulation.land(), Vec::new());
        for road in self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN) {
            let route = self.surveyor.route(&self.world, land, road.from, road.to);
            points.extend(route.iter().flat_map(|&[x, y]| [x, y, road.quality]));
        }
        points
    }

    /// Points in each road, in the order of `road_points`.
    #[wasm_bindgen(js_name = roadLengths)]
    pub fn road_lengths(&mut self) -> Vec<u32> {
        let land = self.simulation.land();
        let roads = self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN);
        roads
            .map(|road| self.surveyor.route(&self.world, land, road.from, road.to).len() as u32)
            .collect()
    }

    /// Every realm as JSON.
    pub fn realms(&self) -> String {
        politics::realms(&self.teller())
    }

    /// What is told of the realms so far, oldest first, as JSON.
    pub fn annals(&self) -> String {
        politics::annals(&self.teller())
    }

    fn teller(&self) -> citizen::Teller<'_> {
        citizen::Teller { simulation: &self.simulation, seed: self.world.params.seed }
    }

    /// Worth of the goods carried along each road lately, in the same order.
    #[wasm_bindgen(js_name = roadFreight)]
    pub fn road_freight(&self) -> Vec<f32> {
        let land = self.simulation.land();
        let roads = self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN);
        roads.map(|road| road.freight).collect()
    }

    /// One person as JSON, or nothing if they are not alive.
    pub fn citizen(&self, id: u32) -> Option<String> {
        citizen::describe(&self.simulation, self.world.params.seed, id)
    }

    /// `day, warmth, rainfall` for each command so far, oldest first.
    pub fn log(&self) -> Vec<f64> {
        let entries = self.simulation.log().iter();
        entries
            .flat_map(|entry| {
                let Command::SetClimate { warmth, rainfall } = entry.command;
                [entry.tick as f64, f64::from(warmth), f64::from(rainfall)]
            })
            .collect()
    }

    pub fn snapshot(&self) -> Vec<u8> {
        self.simulation.snapshot()
    }

    /// Continues from a snapshot of this same world.
    pub fn restore(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.simulation = Simulation::restore_from(&self.origin, bytes)?;
        Ok(())
    }
}
