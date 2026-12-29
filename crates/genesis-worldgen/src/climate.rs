//! Temperature, wind and rain.
//!
//! A real map this size would span only a few degrees of latitude. Genesis
//! compresses latitude so that every world runs from subarctic to tropical.

use genesis_core::math::{cos, exp, length, lerp, sin, smoothstep, unlerp};
use genesis_core::{Grid, Noise};

use crate::params::WorldParams;

/// Cooling with height, in degrees Celsius per metre.
pub(crate) const LAPSE_RATE: f32 = 0.0062;
/// Average rainfall over land before the rainfall setting, in millimetres.
pub const MEAN_LAND_RAIN: f32 = 960.0;

/// Latitude in degrees (negative in the south) at a vertical position from 0 (top) to 1 (bottom).
pub fn latitude(v: f32) -> f32 {
    lerp(66.0, -8.0, v)
}

/// Mean yearly temperature at sea level.
fn sea_level_temperature(latitude: f32) -> f32 {
    28.0 - 0.0084 * latitude * latitude
}

/// Prevailing wind as `(east, south)`: trade winds in the tropics, westerlies
/// in the middle latitudes and easterlies near the pole.
fn prevailing_wind(latitude: f32) -> (f32, f32) {
    let trades = smoothstep(31.0, 20.0, latitude);
    let polar = smoothstep(58.0, 68.0, latitude);
    let westerlies = smoothstep(27.0, 40.0, latitude) * (1.0 - polar);
    let east = westerlies - trades - 0.6 * polar;
    (east, -0.42 * east)
}

/// Tendency to rain from large-scale rising or sinking air: wet near the
/// equator, dry around 27 degrees, moderate beyond.
fn uplift_belt(latitude: f32) -> f32 {
    let tropics = smoothstep(25.0, 9.0, latitude.abs()) * 1.9;
    let temperate = smoothstep(30.0, 46.0, latitude) * 1.05;
    0.4 + tropics + temperate
}

/// Rainfall in millimetres per year on the grid of `elevation`, scaled so that
/// the land gets its usual amount.
pub fn rainfall(params: &WorldParams, elevation: &Grid<f32>) -> Grid<f32> {
    let rain = relative_rain(params, elevation);
    let (mut sum, mut count) = (0.0_f32, 0.0_f32);
    for i in 0..rain.len() {
        if elevation[i] > 0.0 {
            sum += rain[i];
            count += 1.0;
        }
    }
    let mean = (sum / count.max(1.0)).max(1e-6);
    let to_mm = MEAN_LAND_RAIN * params.rainfall / mean;
    let mut rain = rain;
    rain.data_mut().iter_mut().for_each(|fallen| *fallen = (*fallen * to_mm).clamp(8.0, 4500.0));
    rain
}

/// Where rain falls and how much, in units that only compare places.
///
/// Parcels of air are carried by the wind for long enough to cross the map.
/// They pick up water over the sea and lose it where they rise. Rain shadows
/// are not coded anywhere: they appear because air arrives already dry.
pub fn relative_rain(params: &WorldParams, elevation: &Grid<f32>) -> Grid<f32> {
    let (width, height) = (elevation.width(), elevation.height());
    let scale = height as f32 / 160.0;
    let terrain = elevation.blurred((1.5 * scale) as usize);
    let swirl = Noise::new(params.seed, "wind-swirl");

    struct Air {
        from: (f32, f32),
        capacity: f32,
        lift: f32,
        belt: f32,
        sea: bool,
    }
    let air = Grid::from_fn(width, height, |x, y| {
        let v = (y as f32 + 0.5) / height as f32;
        let u = (x as f32 + 0.5) / height as f32;
        let latitude = latitude(v);
        let (east, south) = prevailing_wind(latitude);
        let turn = 0.6 * swirl.fbm(u * 2.4, v * 2.4, 3);
        let (s, c) = (sin(turn), cos(turn));
        let gust = 0.25 * swirl.sample(u * 3.1 + 40.0, v * 3.1);
        let wind = (east * c - south * s + gust, east * s + south * c + gust * 0.6);
        // At least a light breeze, so no place is cut off from all moisture.
        let speed = length(wind.0, wind.1).max(1e-4);
        let boost = speed.max(0.35) / speed * scale;
        let wind = (wind.0 * boost, wind.1 * boost);

        let (xi, yi) = (x as i32, y as i32);
        let ground = |dx: i32, dy: i32| terrain.clamped(xi + dx, yi + dy).max(0.0);
        let slope_x = (ground(1, 0) - ground(-1, 0)) * 0.5;
        let slope_y = (ground(0, 1) - ground(0, -1)) * 0.5;
        let height_here = ground(0, 0);
        let temperature =
            sea_level_temperature(latitude) + params.warmth - LAPSE_RATE * height_here;
        Air {
            from: (x as f32 - wind.0, y as f32 - wind.1),
            capacity: exp(0.055 * temperature),
            lift: (wind.0 * slope_x + wind.1 * slope_y).max(0.0),
            belt: uplift_belt(latitude),
            sea: *elevation.clamped(xi, yi) <= 0.0,
        }
    });

    let mut moisture = Grid::from_fn(width, height, |x, y| 0.6 * air[y * width + x].capacity);
    let mut rain = Grid::filled(width, height, 0.0_f32);
    let mut arriving = moisture.clone();
    let steps = 230;
    let settle = 150;
    for tick in 0..steps {
        for i in 0..arriving.len() {
            let a = &air[i];
            let mut water = moisture.sample(a.from.0, a.from.1);
            if a.sea {
                water += (a.capacity - water).max(0.0) * 0.09;
            }
            let excess = (water - a.capacity).max(0.0) * 0.5;
            let share = (0.0065 * a.belt + 0.00075 * a.lift).min(0.35);
            let fallen = excess + (water - excess) * share;
            // Plants return part of the rain to the air.
            let returned = if a.sea { 0.0 } else { fallen * 0.42 };
            arriving[i] = water - fallen + returned;
            if tick >= settle {
                rain[i] += fallen;
            }
        }
        std::mem::swap(&mut moisture, &mut arriving);
    }

    rain.blurred((2.0 * scale) as usize)
}

pub struct Temperature {
    /// Yearly mean in degrees Celsius.
    pub mean: Grid<f32>,
    /// Half the difference between midsummer and midwinter.
    pub swing: Grid<f32>,
}

pub fn temperature(params: &WorldParams, elevation: &Grid<f32>, coast: &Grid<f32>) -> Temperature {
    let local = Noise::new(params.seed, "temperature");
    let height = elevation.height() as f32;
    let mean = Grid::from_fn(elevation.width(), elevation.height(), |x, y| {
        let (u, v) = ((x as f32 + 0.5) / height, (y as f32 + 0.5) / height);
        let ground = elevation[y * elevation.width() + x].max(0.0);
        sea_level_temperature(latitude(v)) + params.warmth - LAPSE_RATE * ground
            + 1.8 * local.fbm(u * 4.0, v * 4.0, 3)
    });
    Temperature { mean, swing: swing(coast) }
}

/// Half the difference between midsummer and midwinter. The sea evens out the
/// seasons.
pub fn swing(coast: &Grid<f32>) -> Grid<f32> {
    let height = coast.height() as f32;
    Grid::from_fn(coast.width(), coast.height(), |x, y| {
        let latitude = latitude((y as f32 + 0.5) / height);
        let inland = unlerp(-20.0, 110.0, coast[y * coast.width() + x]);
        (1.0 + 0.26 * latitude.abs()) * lerp(0.55, 1.2, inland)
    })
}
