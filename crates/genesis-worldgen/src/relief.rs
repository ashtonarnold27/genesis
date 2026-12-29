//! Lighting data derived from the terrain once, so the GPU need not search the
//! height field for every pixel of every frame.

use genesis_core::math::smoothstep;
use genesis_core::{Grid, math};

#[derive(Clone)]
pub struct Relief {
    /// Change in elevation per cell, `(east, south)`, in metres.
    pub slope_x: Grid<f32>,
    pub slope_y: Grid<f32>,
    /// 1 in full sun, 0 in deep shadow, for a low sun in the north-west.
    pub sunlight: Grid<f32>,
    /// 0 in enclosed valleys, 0.5 on level ground, 1 on exposed ridges.
    pub exposure: Grid<f32>,
}

/// `surface` is the visible surface: water level over water, ground elsewhere.
pub fn compute(surface: &Grid<f32>) -> Relief {
    let (width, height) = (surface.width(), surface.height());
    let slope = |dx: i32, dy: i32| {
        Grid::from_fn(width, height, |x, y| {
            let (x, y) = (x as i32, y as i32);
            // Sobel weights: less directional than a plain difference.
            let across = |side: i32| {
                let at = |t: i32| *surface.clamped(x + side * dx + t * dy, y + side * dy + t * dx);
                at(-1) + 2.0 * at(0) + at(1)
            };
            (across(1) - across(-1)) / 8.0
        })
    };
    let wide = surface.blurred(5);
    Relief {
        slope_x: slope(1, 0),
        slope_y: slope(0, 1),
        sunlight: sunlight(surface),
        exposure: Grid::from_fn(width, height, |x, y| {
            let i = y * width + x;
            let above = surface[i] - wide[i];
            0.5 + 0.5 * above / (above.abs() + 90.0)
        }),
    }
}

/// Cast shadows by a single sweep away from the sun.
///
/// Each cell inherits the shadow height of the cell towards the sun, lowered by
/// the angle of the light. Averaging three nearby sun directions softens the
/// edges. The usual approach, tracing a ray from every cell, costs far more.
fn sunlight(surface: &Grid<f32>) -> Grid<f32> {
    const FALL_PER_CELL: f32 = 105.0;
    const DIRECTIONS: [(f32, f32); 3] = [(1.0, 1.0), (1.0, 0.55), (0.55, 1.0)];
    let mut light = Grid::filled(surface.width(), surface.height(), 0.0);
    for (dx, dy) in DIRECTIONS {
        let fall = FALL_PER_CELL * math::length(dx, dy);
        let mut shadow = surface.clone();
        for y in 1..surface.height() {
            for x in 1..surface.width() {
                let i = y * surface.width() + x;
                // One of the two offsets is a whole cell, so the sample always
                // lies in rows and columns that are already finished.
                let towards_sun = if dx >= dy {
                    math::lerp(shadow[i - 1], shadow[i - 1 - surface.width()], dy)
                } else {
                    math::lerp(shadow[i - surface.width()], shadow[i - surface.width() - 1], dx)
                };
                shadow[i] = surface[i].max(towards_sun - fall);
            }
        }
        for i in 0..light.len() {
            light[i] += smoothstep(260.0, 0.0, shadow[i] - surface[i]) / DIRECTIONS.len() as f32;
        }
    }
    light
}
