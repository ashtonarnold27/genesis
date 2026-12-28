//! Browser bindings. This crate only converts types; the rules live elsewhere.
//!
//! Every array is returned as its own typed array rather than a view into
//! WebAssembly memory, so the worker can transfer it to the page and later
//! memory growth cannot invalidate it.

mod textures;

use genesis_core::seed_from_text;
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
        Ok(Engine { simulation: Simulation::new(&world), world })
    }
}

/// A finished world and its running simulation.
#[wasm_bindgen]
pub struct Engine {
    world: World,
    simulation: Simulation,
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

    pub fn snapshot(&self) -> Vec<u8> {
        self.simulation.snapshot()
    }

    /// Continues from a snapshot of this same world.
    pub fn restore(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.simulation = Simulation::restore(&self.world, bytes)?;
        Ok(())
    }
}
