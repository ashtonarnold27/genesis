//! Changing a finished world by hand.
//!
//! Dabs of a brush change only a [`Canvas`]: the height of the ground, and the
//! rain that somebody added or took away. [`World::reshaped`] then works out
//! everything that follows, with the same rules that made the world. A dammed
//! valley fills up, a crater becomes a lake, and a new mountain range casts a
//! rain shadow, though nothing here says so.

use std::sync::Arc;

use genesis_core::math::{bump, length, smoothstep};
use genesis_core::{Grid, Noise};

use crate::climate::{self, LAPSE_RATE, Temperature};
use crate::{World, WorldParams, erosion, hydrology};

/// Metres that a full-strength dab lifts level ground.
const LIFT: f32 = 230.0;
/// Millimetres of yearly rain that a full-strength dab adds.
const RAIN: f32 = 420.0;
const LOWEST: f32 = -6000.0;
const HIGHEST: f32 = 7000.0;
/// Rows of the small map on which wind and rain are followed.
const RAIN_ROWS: usize = 160;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Brush {
    Raise,
    Lower,
    Smooth,
    /// More rain, from now on.
    Moisten,
    /// Less rain, from now on.
    Parch,
    /// The mountain that an eruption leaves behind.
    Cone,
    /// The hole that a meteor leaves behind, with its rim.
    Crater,
}

/// One touch of a brush. Lengths are in cells.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dab {
    pub brush: Brush,
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    /// From 0 to 1.
    pub strength: f32,
}

/// What people can change about the land, before its consequences.
#[derive(Clone)]
pub struct Canvas {
    pub elevation: Grid<f32>,
    /// Yearly rain added by hand, in millimetres.
    rain: Grid<f32>,
    /// Where rain fell before anyone changed anything.
    calm: Arc<Grid<f32>>,
    crags: Noise,
}

impl Canvas {
    pub fn new(world: &World) -> Self {
        let (width, height) = (world.elevation.width(), world.elevation.height());
        Self {
            elevation: world.elevation.clone(),
            rain: Grid::filled(width, height, 0.0),
            calm: Arc::new(small_rain(&world.params, &world.elevation)),
            crags: Noise::new(world.params.seed, "crags"),
        }
    }

    /// Applies one touch of a brush.
    pub fn dab(&mut self, dab: Dab) {
        let Dab { brush, x, y, radius, strength } = dab;
        let (width, height) = (self.elevation.width(), self.elevation.height());
        // A crater throws up a rim outside its own edge.
        let reach = if brush == Brush::Crater { radius * 1.6 } else { radius };
        let from = |centre: f32| (centre - reach).max(0.0) as usize;
        let to = |centre: f32, most: usize| ((centre + reach).max(0.0) as usize + 2).min(most);
        let before = (brush == Brush::Smooth).then(|| self.elevation.clone());
        let middle = *self.elevation.clamped(x as i32, y as i32);
        for cy in from(y)..to(y, height) {
            for cx in from(x)..to(x, width) {
                let i = cy * width + cx;
                let distance = length(cx as f32 + 0.5 - x, cy as f32 + 0.5 - y);
                let weight = strength * bump(distance.min(radius), radius);
                let here = self.elevation[i];
                let (u, v) = (cx as f32 / height as f32, cy as f32 / height as f32);
                let next = match brush {
                    Brush::Raise => {
                        // Broken ground, or every new mountain would be a dome.
                        let crag = self.crags.ridged(u * 26.0, v * 26.0, 5);
                        let climb = LIFT * (0.35 + 1.5 * crag * crag);
                        // The deep sea would take all day at the pace of hills.
                        here + weight * (climb + 0.35 * (-here).max(0.0))
                    }
                    Brush::Lower => here - weight * (LIFT + 0.12 * here.abs()),
                    Brush::Smooth => {
                        let around = before.as_ref().map_or(here, |old| mean_around(old, cx, cy));
                        here + (around - here) * weight
                    }
                    Brush::Moisten | Brush::Parch => {
                        let sign = if brush == Brush::Moisten { 1.0 } else { -1.0 };
                        self.rain[i] = (self.rain[i] + sign * RAIN * weight).clamp(-4500.0, 4500.0);
                        continue;
                    }
                    Brush::Cone => cone(here, distance / radius, strength, {
                        self.crags.ridged(u * 44.0, v * 44.0, 4)
                    }),
                    Brush::Crater => crater(here, middle, distance / radius, radius, strength),
                };
                self.elevation[i] = next.clamp(LOWEST, HIGHEST);
            }
        }
    }
}

/// Average height of the cells nearby.
fn mean_around(elevation: &Grid<f32>, x: usize, y: usize) -> f32 {
    let mut sum = 0.0;
    for dy in -2..=2 {
        for dx in -2..=2 {
            sum += elevation.clamped(x as i32 + dx, y as i32 + dy);
        }
    }
    sum / 25.0
}

/// `t` runs from 0 at the middle to 1 at the foot.
fn cone(here: f32, t: f32, strength: f32, gully: f32) -> f32 {
    if t >= 1.0 {
        return here;
    }
    let height = 900.0 + 2300.0 * strength;
    let slope = (1.0 - t) * (1.0 - t) * (1.0 + 0.6 * t);
    let vent = 0.22 * smoothstep(0.13, 0.04, t);
    // Under water the mountain first has to reach the surface.
    let ground = here + (-here).max(0.0) * smoothstep(1.0, 0.55, t);
    ground + height * (slope - vent) * (0.82 + 0.3 * gully * smoothstep(0.1, 0.4, t))
}

/// `t` is the distance from the middle, in radii.
fn crater(here: f32, middle: f32, t: f32, radius: f32, strength: f32) -> f32 {
    let depth = (240.0 + 32.0 * radius) * (0.4 + 0.6 * strength);
    let rim = 0.26 * depth * bump(t - 1.0, 0.6);
    if t < 1.0 {
        // The floor is level, whatever stood there.
        let level = here + (middle - here) * (1.0 - t * t);
        level - depth * (1.0 - t * t) + rim
    } else {
        here + rim
    }
}

/// Follows wind and rain over a small version of the map.
fn small_rain(params: &WorldParams, elevation: &Grid<f32>) -> Grid<f32> {
    let shrink = (elevation.height() / RAIN_ROWS).max(1);
    let small = elevation.resized(elevation.width() / shrink, elevation.height() / shrink);
    climate::relative_rain(params, &small)
}

impl World {
    /// The world as it is after its land was changed by hand.
    pub fn reshaped(&self, canvas: &Canvas) -> Self {
        let params = self.params.clone();
        let (width, height) = (params.width, params.height);
        let mut elevation = canvas.elevation.clone();
        let first = hydrology::drain(&elevation, erosion::roughness(params.seed));
        let lake = hydrology::settle_lakes(&mut elevation, &first);
        let drainage = hydrology::drain(&elevation, erosion::roughness(params.seed));
        let ocean = Grid::from_fn(width, height, |x, y| drainage.ocean[y * width + x]);
        let coast = hydrology::coast_distance(&ocean);

        // Wind follows the new land. Places keep what made their old climate
        // their own, and change by as much as the wind says they should.
        let rain = small_rain(&params, &elevation);
        let change = Grid::from_fn(rain.width(), rain.height(), |x, y| {
            let i = y * rain.width() + x;
            (rain[i] / canvas.calm[i].max(1e-6)).clamp(0.1, 8.0)
        })
        .resized(width, height);
        let rainfall = Grid::from_fn(width, height, |x, y| {
            let i = y * width + x;
            (self.rainfall[i] * change[i] + canvas.rain[i]).clamp(1.0, 6000.0)
        });
        let mean = Grid::from_fn(width, height, |x, y| {
            let i = y * width + x;
            let climbed = elevation[i].max(0.0) - self.elevation[i].max(0.0);
            self.temperature[i] - LAPSE_RATE * climbed
        });
        let climate = Temperature { mean, swing: climate::swing(&coast) };
        let plate = self.plate.clone();
        Self::assemble(params, elevation, drainage, &lake, coast, climate, rainfall, plate)
    }
}
