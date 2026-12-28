//! Weather, snow, soil water and plant growth, one region at a time.
//!
//! A region is a block of cells. Weather varies slowly across space, so working
//! per region keeps a simulated year down to a few milliseconds, and the
//! renderer refines the result with the full-resolution terrain.

use genesis_core::math::{cos, lerp, smoothstep, to_unorm8};
use genesis_core::{Grid, Noise, StateHasher};
use genesis_worldgen::{Biome, World};

use crate::calendar::{DAYS_PER_YEAR, day_of_year};
use crate::codec::{Reader, SnapshotError, Writer};

/// Cells along each side of a region.
pub const REGION_CELLS: usize = 8;

/// Snow deeper than this counts as full cover, in millimetres of water.
const FULL_COVER: f32 = 45.0;
/// Snow beyond this turns to ice and flows away.
const MAX_SNOW: f32 = 2500.0;
/// Snow melted per day and degree above freezing, in millimetres of water.
const MELT_RATE: f32 = 3.2;
/// Water the soil can hold, in millimetres.
const SOIL_CAPACITY: f32 = 160.0;
/// Weather is worked out at every fourth region and blended in between. The
/// smallest front spans eighteen regions, so nothing is lost.
const WEATHER_STEP: usize = 4;
/// Range of temperatures that the exported view can represent.
const VIEW_SHIFT: f32 = 40.0;

#[derive(Clone)]
pub struct Environment {
    // Fixed by the world.
    mean_temperature: Grid<f32>,
    temperature_swing: Grid<f32>,
    daily_rain: Grid<f32>,
    /// Whether any of the region is land. Snow and soil do not matter at sea.
    has_land: Vec<bool>,
    fronts: Noise,
    showers: Noise,

    // Set by commands.
    warmth: f32,
    rainfall: f32,

    // Changes every day.
    /// Departure from the yearly mean, in degrees Celsius.
    departure: Grid<f32>,
    /// Lying snow in millimetres of water.
    snow: Grid<f32>,
    /// Water in the soil in millimetres.
    soil: Grid<f32>,
    /// How green the plants are, from 0 to 1.
    greenness: Grid<f32>,
}

impl Environment {
    pub(crate) fn new(world: &World) -> Self {
        let mean_temperature = average_by_region(&world.temperature);
        let (width, height) = (mean_temperature.width(), mean_temperature.height());
        let rain = average_by_region(&world.rainfall);
        let blank = Grid::filled(width, height, 0.0);
        let mut environment = Self {
            temperature_swing: average_by_region(&world.temperature_swing),
            daily_rain: Grid::from_fn(width, height, |x, y| {
                rain[y * width + x] / DAYS_PER_YEAR as f32
            }),
            has_land: (0..width * height)
                .map(|i| {
                    let (rx, ry) = (i % width * REGION_CELLS, i / width * REGION_CELLS);
                    (0..REGION_CELLS * REGION_CELLS).any(|k| {
                        let (x, y) = (rx + k % REGION_CELLS, ry + k / REGION_CELLS);
                        *world.biome.clamped(x as i32, y as i32) != Biome::Ocean as u8
                    })
                })
                .collect(),
            fronts: Noise::new(world.params.seed, "weather-fronts"),
            showers: Noise::new(world.params.seed, "weather-showers"),
            warmth: 0.0,
            rainfall: 1.0,
            departure: blank.clone(),
            // Lands that stay frozen all year begin with their ice in place.
            snow: Grid::from_fn(width, height, |x, y| {
                let i = y * width + x;
                let summer = mean_temperature[i] + world_swing(world, x, y);
                smoothstep(4.0, -2.0, summer) * MAX_SNOW * 0.5
            }),
            soil: Grid::filled(width, height, SOIL_CAPACITY * 0.5),
            greenness: blank,
            mean_temperature,
        };
        // Live through one unrecorded year, so that history opens with settled
        // snow, soil and leaves instead of a bare, half-dry world.
        for day in 0..DAYS_PER_YEAR {
            environment.step(day);
        }
        environment
    }

    pub fn width(&self) -> usize {
        self.snow.width()
    }

    pub fn height(&self) -> usize {
        self.snow.height()
    }

    pub fn warmth(&self) -> f32 {
        self.warmth
    }

    pub fn rainfall(&self) -> f32 {
        self.rainfall
    }

    pub fn snow(&self) -> &Grid<f32> {
        &self.snow
    }

    pub fn greenness(&self) -> &Grid<f32> {
        &self.greenness
    }

    /// Today's temperature in degrees Celsius.
    pub fn temperature(&self, region: usize) -> f32 {
        self.mean_temperature[region] + self.departure[region]
    }

    /// The temperature that a region has over a whole year.
    pub fn usual_temperature(&self, region: usize) -> f32 {
        self.mean_temperature[region] + self.warmth
    }

    /// How easily drinking water is found away from rivers, from 0 to 1.
    pub fn surface_water(&self, region: usize) -> f32 {
        let springs = smoothstep(0.06, 0.28, self.soil[region] / SOIL_CAPACITY);
        springs.max(smoothstep(1.0, 8.0, self.snow[region]))
    }

    pub(crate) fn set_climate(&mut self, warmth: f32, rainfall: f32) {
        self.warmth = warmth;
        self.rainfall = rainfall;
    }

    /// Advances one day.
    pub(crate) fn step(&mut self, tick: u64) {
        let turn = day_of_year(tick) as f32 / DAYS_PER_YEAR as f32;
        // The hottest and coldest days lag the solstices by about a month.
        let season = -cos((turn - 0.08) * std::f32::consts::TAU);
        // Weather systems drift east as the days pass. Wrapping keeps the
        // coordinates small, and therefore exact, over thousands of years.
        let drift = (tick % (1 << 16)) as f32 * 0.11;
        let sway = (tick % (1 << 16)) as f32 * 0.023;
        let width = self.snow.width();
        let across = width / WEATHER_STEP + 2;
        let down = self.snow.height() / WEATHER_STEP + 2;
        let sky: Vec<(f32, f32)> = (0..across * down)
            .map(|k| {
                let x = (k % across * WEATHER_STEP) as f32;
                let y = (k / across * WEATHER_STEP) as f32;
                (
                    self.fronts.sample(x * 0.055 - drift, y * 0.055 + sway),
                    self.showers.sample(x * 0.09 - drift * 1.3, y * 0.09 - sway),
                )
            })
            .collect();

        for i in 0..self.snow.len() {
            let (x, y) = (i % width, i / width);
            let k = y / WEATHER_STEP * across + x / WEATHER_STEP;
            let share = |v: usize| (v % WEATHER_STEP) as f32 / WEATHER_STEP as f32;
            let (tx, ty) = (share(x), share(y));
            let blend = |part: fn((f32, f32)) -> f32| {
                let upper = lerp(part(sky[k]), part(sky[k + 1]), tx);
                let lower = lerp(part(sky[k + across]), part(sky[k + across + 1]), tx);
                lerp(upper, lower, ty)
            };
            let front = blend(|(front, _)| front);
            let shower = blend(|(_, shower)| shower);

            let swing = self.temperature_swing[i];
            let departure = self.warmth + swing * season + front * (2.0 + 0.3 * swing);
            let temperature = self.mean_temperature[i] + departure;
            self.departure[i] = departure;
            if !self.has_land[i] {
                continue;
            }

            // Showers average out to 1 over time.
            let water = self.daily_rain[i] * self.rainfall * (1.0 + 2.2 * shower).max(0.0);
            let mut snow = self.snow[i];
            let mut soil = self.soil[i];
            if temperature < 0.5 {
                snow += water;
            } else {
                soil += water;
            }
            let melt = (MELT_RATE * temperature.max(0.0)).min(snow);
            snow = (snow - melt).min(MAX_SNOW);
            soil += melt;
            let thirst = 0.16 * (temperature + 2.0).max(0.0) * (0.25 + soil / SOIL_CAPACITY);
            soil = (soil - thirst).clamp(0.0, SOIL_CAPACITY);
            self.snow[i] = snow;
            self.soil[i] = soil;

            let warmth = smoothstep(2.0, 13.0, temperature);
            let target = warmth * smoothstep(0.02, 0.35, soil / SOIL_CAPACITY);
            // Leaves open faster than they fall.
            let rate = if target > self.greenness[i] { 0.055 } else { 0.03 };
            self.greenness[i] += (target - self.greenness[i]) * rate;
        }
    }

    /// Four bytes per region for drawing: snow cover, greenness, soil water and
    /// departure from the mean temperature (128 is none, one step is 40/127 C).
    pub fn view(&self) -> Vec<u8> {
        (0..self.snow.len())
            .flat_map(|i| {
                [
                    to_unorm8(self.snow[i] / FULL_COVER),
                    to_unorm8(self.greenness[i]),
                    to_unorm8(self.soil[i] / SOIL_CAPACITY),
                    to_unorm8(0.5 + 0.5 * self.departure[i] / VIEW_SHIFT),
                ]
            })
            .collect()
    }

    pub(crate) fn hash_into(&self, hasher: &mut StateHasher) {
        hasher.write_f32s(&[self.warmth, self.rainfall]);
        for field in [&self.departure, &self.snow, &self.soil, &self.greenness] {
            hasher.write_f32s(field.data());
        }
    }

    pub(crate) fn write(&self, writer: &mut Writer) {
        writer.f32(self.warmth);
        writer.f32(self.rainfall);
        for field in [&self.departure, &self.snow, &self.soil, &self.greenness] {
            writer.f32s(field.data());
        }
    }

    pub(crate) fn read(&mut self, reader: &mut Reader<'_>) -> Result<(), SnapshotError> {
        self.warmth = reader.f32()?;
        self.rainfall = reader.f32()?;
        for field in [&mut self.departure, &mut self.snow, &mut self.soil, &mut self.greenness] {
            reader.f32s_into(field.data_mut())?;
        }
        Ok(())
    }
}

/// Swing at the middle of a region.
fn world_swing(world: &World, x: usize, y: usize) -> f32 {
    let middle = |v: usize| (v * REGION_CELLS + REGION_CELLS / 2) as i32;
    *world.temperature_swing.clamped(middle(x), middle(y))
}

fn average_by_region(field: &Grid<f32>) -> Grid<f32> {
    let (width, height) =
        (field.width().div_ceil(REGION_CELLS), field.height().div_ceil(REGION_CELLS));
    Grid::from_fn(width, height, |rx, ry| {
        let mut sum = 0.0;
        for y in 0..REGION_CELLS {
            for x in 0..REGION_CELLS {
                let at = |r: usize, offset: usize| (r * REGION_CELLS + offset) as i32;
                sum += field.clamped(at(rx, x), at(ry, y));
            }
        }
        sum / (REGION_CELLS * REGION_CELLS) as f32
    })
}
