//! Procedural geography in which features explain each other.
//!
//! Plates decide where land and mountains are. Mountains steer the rain. Rain
//! feeds the rivers, and rivers carve the mountains. See
//! `docs/adr/0003-world-generation.md` for the reasoning.

pub mod biome;
pub mod climate;
pub mod edit;
pub mod erosion;
pub mod hydrology;
pub mod params;
pub mod plates;
pub mod relief;
pub mod rivers;

use genesis_core::math::{lerp, smoothstep};
use genesis_core::{Grid, Noise, StateHasher};

pub use biome::Biome;
pub use edit::{Brush, Canvas, Dab};
pub use params::{CELL_KM, WorldParams};
use relief::Relief;
use rivers::Rivers;

/// Erosion runs on a grid this many times coarser first, where each step is
/// cheap and valleys can cross the whole map in few steps.
const COARSE: usize = 2;
const COARSE_STEPS: u32 = 34;
/// Coarse steps taken before rain is allowed to influence erosion.
const DRY_STEPS: u32 = 14;
const FINE_STEPS: u32 = 7;

/// A finished world. Everything the simulation and the renderer start from.
#[derive(Clone)]
pub struct World {
    pub params: WorldParams,
    /// Metres above sea level. Negative under the sea; lake beds are included.
    pub elevation: Grid<f32>,
    /// Height of the visible surface, which is the water level over water.
    pub surface: Grid<f32>,
    /// Yearly mean in degrees Celsius.
    pub temperature: Grid<f32>,
    /// Half the difference between midsummer and midwinter.
    pub temperature_swing: Grid<f32>,
    /// Millimetres per year.
    pub rainfall: Grid<f32>,
    /// Cubic metres per second leaving each cell.
    pub discharge: Grid<f32>,
    pub biome: Grid<u8>,
    pub plate: Grid<u8>,
    /// Cells to the nearest coast: positive on land, negative at sea.
    pub coast: Grid<f32>,
    /// The cell each cell drains into, or [`hydrology::NO_RECEIVER`].
    pub receiver: Vec<u32>,
    pub rivers: Rivers,
    pub relief: Relief,
}

impl World {
    /// Generates a world in one call.
    pub fn generate(params: WorldParams) -> Self {
        let mut generator = Generator::new(params);
        loop {
            if let Some(world) = generator.advance() {
                return world;
            }
        }
    }

    /// Follows water downstream from a cell until it leaves the map or reaches
    /// the sea. The starting cell is included.
    pub fn downstream(&self, start: usize) -> Vec<u32> {
        let mut path = Vec::new();
        let mut current = start as u32;
        while let Some(&next) = self.receiver.get(current as usize) {
            path.push(current);
            current = next;
        }
        path
    }

    /// A fingerprint of every field that the simulation can observe.
    pub fn hash(&self) -> u64 {
        let mut hasher = StateHasher::new();
        self.params.hash_into(&mut hasher);
        for field in [
            &self.elevation,
            &self.surface,
            &self.temperature,
            &self.temperature_swing,
            &self.rainfall,
            &self.discharge,
        ] {
            hasher.write_f32s(field.data());
        }
        hasher.write_bytes(self.biome.data());
        hasher.write_bytes(self.plate.data());
        hasher.write_f32s(&self.rivers.points);
        hasher.finish()
    }
}

/// The part of the pipeline that is running, for progress displays.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Plates = 0,
    Erosion = 1,
    Climate = 2,
    Valleys = 3,
    Rivers = 4,
    Biomes = 5,
}

/// Builds a world in small steps, so a caller can report progress between them.
pub struct Generator {
    params: WorldParams,
    stage: Stage,
    step: u32,
    plate: Grid<u8>,
    uplift: Grid<f32>,
    elevation: Grid<f32>,
    /// Rain relative to the land average, which weights erosion.
    runoff: Grid<f32>,
    rainfall: Grid<f32>,
}

impl Generator {
    pub fn new(params: WorldParams) -> Self {
        Self {
            params: params.sanitised(),
            stage: Stage::Plates,
            step: 0,
            plate: Grid::filled(0, 0, 0),
            uplift: Grid::filled(0, 0, 0.0),
            elevation: Grid::filled(0, 0, 0.0),
            runoff: Grid::filled(0, 0, 0.0),
            rainfall: Grid::filled(0, 0, 0.0),
        }
    }

    pub fn stage(&self) -> Stage {
        self.stage
    }

    /// Completed share of the work, from 0 to 1.
    pub fn progress(&self) -> f32 {
        let (from, to, steps) = match self.stage {
            Stage::Plates => (0.0, 0.08, 1),
            Stage::Erosion => (0.08, 0.5, COARSE_STEPS),
            Stage::Climate => (0.5, 0.56, 1),
            Stage::Valleys => (0.56, 0.84, FINE_STEPS),
            Stage::Rivers => (0.84, 0.92, 1),
            Stage::Biomes => (0.92, 1.0, 1),
        };
        lerp(from, to, self.step as f32 / steps as f32)
    }

    /// Does one unit of work. Returns the world once everything is finished.
    pub fn advance(&mut self) -> Option<World> {
        match self.stage {
            Stage::Plates => {
                self.raise_plates();
                self.enter(Stage::Erosion);
            }
            Stage::Erosion => {
                if self.step == DRY_STEPS {
                    self.update_rain();
                }
                self.erode();
                if self.step == COARSE_STEPS {
                    self.enter(Stage::Climate);
                }
            }
            Stage::Climate => {
                self.update_rain();
                self.refine();
                self.enter(Stage::Valleys);
            }
            Stage::Valleys => {
                self.erode();
                if self.step == FINE_STEPS {
                    self.enter(Stage::Rivers);
                }
            }
            Stage::Rivers => {
                self.carve_lake_beds();
                self.enter(Stage::Biomes);
            }
            Stage::Biomes => return Some(self.finish()),
        }
        None
    }

    fn enter(&mut self, stage: Stage) {
        self.stage = stage;
        self.step = 0;
    }

    fn raise_plates(&mut self) {
        let (width, height) = (self.params.width / COARSE, self.params.height / COARSE);
        let tectonics = plates::simulate(&self.params, width, height);

        // Sea level is whatever height leaves the requested share of land dry.
        // Every seed then has a sensible coastline, however its plates fell.
        let mut sorted = tectonics.base.data().to_vec();
        let cut = ((1.0 - self.params.land_fraction) * (sorted.len() - 1) as f32) as usize;
        let sea = *sorted.select_nth_unstable_by(cut, f32::total_cmp).1;

        let hills = Noise::new(self.params.seed, "hills");
        self.elevation = Grid::from_fn(width, height, |x, y| {
            let above = tectonics.base[y * width + x] - sea;
            if above > 0.0 { above * 420.0 + 0.5 } else { (above * 5200.0).min(-1.0) }
        });
        self.uplift = Grid::from_fn(width, height, |x, y| {
            let (u, v) = (x as f32 / height as f32, y as f32 / height as f32);
            let squeeze = tectonics.uplift[y * width + x];
            let rolling = smoothstep(-0.25, 0.65, hills.fbm(u * 5.0, v * 5.0, 4));
            let mountains = self.params.mountains * (squeeze * 58.0 + squeeze * squeeze * 24.0);
            1.1 + 11.0 * rolling * rolling * self.params.mountains + mountains
        });
        self.plate = tectonics.plate;
        self.runoff = Grid::filled(width, height, 1.0);
    }

    fn erode(&mut self) {
        erosion::step(
            &mut self.elevation,
            &self.uplift,
            &self.runoff,
            erosion::roughness(self.params.seed),
        );
        self.step += 1;
    }

    /// Recomputes rain for the present terrain. Wetter slopes then erode faster.
    fn update_rain(&mut self) {
        let (width, height) = (self.elevation.width(), self.elevation.height());
        let shrink = height * COARSE / 160;
        let small =
            self.elevation.resized(width * COARSE / shrink.max(1), height * COARSE / shrink.max(1));
        self.rainfall = climate::rainfall(&self.params, &small);
        let mean = climate::MEAN_LAND_RAIN * self.params.rainfall;
        let rain = self.rainfall.resized(width, height);
        self.runoff =
            Grid::from_fn(width, height, |x, y| (rain[y * width + x] / mean).clamp(0.15, 3.0));
    }

    /// Moves to full resolution and adds the detail the coarse grid lacked.
    fn refine(&mut self) {
        let (width, height) = (self.params.width, self.params.height);
        let detail = Noise::new(self.params.seed, "terrain-detail");
        let shore = Noise::new(self.params.seed, "shore-detail");
        let coarse = self.elevation.resized(width, height);
        let uplift = self.uplift.resized(width, height);
        self.elevation = Grid::from_fn(width, height, |x, y| {
            let i = y * width + x;
            let (u, v) = (x as f32 / height as f32, y as f32 / height as f32);
            let here = coarse[i];
            let rough = 0.12 * here.max(0.0) + uplift[i] * 1.6;
            let bumps = detail.fbm(u * 60.0, v * 60.0, 4) * rough;
            // Only the shallowest water and lowest land can change sides.
            let coastal = smoothstep(130.0, 0.0, here.abs());
            here + bumps + coastal * 60.0 * shore.fbm(u * 26.0, v * 26.0, 5)
        });
        self.uplift = uplift;
        self.runoff = self.runoff.resized(width, height);
        let plate = &self.plate;
        self.plate =
            Grid::from_fn(width, height, |x, y| plate[(y / COARSE) * plate.width() + x / COARSE]);
    }

    /// Erosion fills every basin sooner or later. Hollows scooped out near the
    /// end stand in for glaciers and rifts, which keep real lakes alive.
    fn carve_lake_beds(&mut self) {
        let hollows = Noise::new(self.params.seed, "lake-beds");
        let height = self.elevation.height() as f32;
        for i in 0..self.elevation.len() {
            let here = self.elevation[i];
            if here <= 6.0 {
                continue;
            }
            let (x, y) = self.elevation.position(i);
            let n = hollows.fbm(x as f32 / height * 13.0, y as f32 / height * 13.0, 3);
            let depth = smoothstep(0.42, 0.62, n) * 190.0 * smoothstep(0.35, 1.1, self.runoff[i]);
            self.elevation[i] = here - depth.min(here - 4.0);
        }
    }

    fn finish(&mut self) -> World {
        let params = self.params.clone();
        let (width, height) = (params.width, params.height);
        let mut elevation = std::mem::replace(&mut self.elevation, Grid::filled(0, 0, 0.0));

        // Find the lakes, fill the puddles, then route water over the result.
        let first = hydrology::drain(&elevation, erosion::roughness(params.seed));
        let lake = hydrology::settle_lakes(&mut elevation, &first);
        let drainage = hydrology::drain(&elevation, erosion::roughness(params.seed));

        let ocean = Grid::from_fn(width, height, |x, y| drainage.ocean[y * width + x]);
        let coast = hydrology::coast_distance(&ocean);
        shape_sea_floor(&params, &mut elevation, &coast);

        let climate = climate::temperature(&params, &elevation, &coast);
        let patchy = Noise::new(params.seed, "rain-detail");
        let broad = self.rainfall.resized(width, height);
        let rainfall = Grid::from_fn(width, height, |x, y| {
            let (u, v) = (x as f32 / height as f32, y as f32 / height as f32);
            broad[y * width + x] * (1.0 + 0.22 * patchy.fbm(u * 18.0, v * 18.0, 4))
        });

        let plate = std::mem::replace(&mut self.plate, Grid::filled(0, 0, 0));
        World::assemble(params, elevation, drainage, &lake, coast, climate, rainfall, plate)
    }
}

impl World {
    /// Works out everything that follows from the shape of the land and its
    /// climate: rivers, light and biomes.
    #[allow(clippy::too_many_arguments)]
    fn assemble(
        params: WorldParams,
        elevation: Grid<f32>,
        drainage: hydrology::Drainage,
        lake: &[bool],
        coast: Grid<f32>,
        climate: climate::Temperature,
        rainfall: Grid<f32>,
        plate: Grid<u8>,
    ) -> Self {
        let (width, height) = (params.width, params.height);
        // What is left of the rain after evaporation, as a flow of water.
        let cell_area = CELL_KM * CELL_KM * 1e6;
        let discharge = drainage.accumulate(|i| {
            if drainage.ocean[i] {
                return 0.0;
            }
            let demand = 24.0 * (climate.mean[i] + 9.0).max(2.0);
            let kept = rainfall[i] / (rainfall[i] + demand);
            rainfall[i] * kept / 1000.0 * cell_area / 31_557_600.0
        });
        let discharge = Grid::from_fn(width, height, |x, y| discharge[y * width + x]);
        let rivers = rivers::trace(params.seed, &discharge, &drainage, lake);

        let relief = relief::compute(&drainage.surface);
        let biome = Grid::from_fn(width, height, |x, y| {
            let i = y * width + x;
            if drainage.ocean[i] {
                return Biome::Ocean as u8;
            }
            if lake[i] {
                return Biome::Lake as u8;
            }
            let (sx, sy) = (relief.slope_x[i], relief.slope_y[i]);
            let slope = (sx * sx + sy * sy).sqrt();
            let (t, s) = (climate.mean[i], climate.swing[i]);
            biome::classify(t, s, rainfall[i], elevation[i], slope) as u8
        });

        Self {
            params,
            elevation,
            surface: drainage.surface,
            temperature: climate.mean,
            temperature_swing: climate.swing,
            rainfall,
            discharge,
            biome,
            plate,
            coast,
            receiver: drainage.receiver,
            rivers,
            relief,
        }
    }
}

/// Shapes the sea floor as a shallow shelf that falls away to the deep.
fn shape_sea_floor(params: &WorldParams, elevation: &mut Grid<f32>, coast: &Grid<f32>) {
    let banks = Noise::new(params.seed, "shelf");
    let height = elevation.height() as f32;
    for i in 0..elevation.len() {
        if coast[i] >= 0.0 {
            continue;
        }
        let (x, y) = elevation.position(i);
        let (u, v) = (x as f32 / height, y as f32 / height);
        let offshore = -coast[i];
        let shelf = 26.0 * (1.0 + 0.75 * banks.fbm(u * 5.0, v * 5.0, 4));
        let shallow = 4.0 + 5.5 * offshore;
        let deep = 260.0
            + (-elevation[i]).min(5200.0) * 0.85
            + 420.0 * (1.0 + banks.fbm(u * 16.0 + 9.0, v * 16.0, 4));
        elevation[i] = -lerp(shallow, deep, smoothstep(shelf * 0.35, shelf * 2.0, offshore));
    }
}
