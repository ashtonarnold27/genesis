//! Rivers cutting valleys while the crust rises.

use genesis_core::grid::NEIGHBOURS;
use genesis_core::{Grid, Stream};

use crate::hydrology::{Drainage, NO_RECEIVER, drain};

/// How strongly rivers cut. Higher values give lower, more open land.
const ERODIBILITY: f32 = 0.105;
/// Share of each closed basin filled by sediment per step.
const SEDIMENT: f32 = 0.4;
/// Soil creep, which rounds off hilltops.
const CREEP: f32 = 0.035;

/// A flow-direction bias that is fixed for a given cell and direction.
pub fn roughness(seed: u64) -> impl Fn(usize, usize) -> f32 {
    let stream = Stream::new(seed, "flow-roughness");
    move |index, direction| 0.7 + 0.6 * stream.unit(index as u64, direction as u64)
}

/// Advances the landscape by one step of uplift and erosion.
///
/// Solves the stream power law, `dh/dt = uplift - k * sqrt(area) * slope`, with
/// the implicit scheme of Braun and Willett (2013). Because each cell uses the
/// already updated height of its receiver, a cell can never cut below the cell
/// it drains into, however large the step. An explicit scheme would need
/// hundreds of small steps to do the same job without blowing up.
pub fn step(
    elevation: &mut Grid<f32>,
    uplift: &Grid<f32>,
    runoff: &Grid<f32>,
    roughness: impl Fn(usize, usize) -> f32,
) -> Drainage {
    let drainage = drain(elevation, roughness);
    let area = drainage.accumulate(|i| runoff[i]);

    for &index in &drainage.order {
        let index = index as usize;
        let to = drainage.receiver[index];
        if drainage.ocean[index] || to == NO_RECEIVER {
            continue;
        }
        let to = to as usize;
        let raised = elevation[index] + uplift[index];
        let water = drainage.surface[index];
        if water > elevation[index] {
            // Under a lake: rivers drop their load instead of cutting.
            elevation[index] = raised + (water - elevation[index]) * SEDIMENT;
            continue;
        }
        let distance = if is_diagonal(elevation, index, to) { NEIGHBOURS[1].2 } else { 1.0 };
        let base = if drainage.ocean[to] { 0.0 } else { elevation[to] };
        let cut = ERODIBILITY * area[index].sqrt() / distance;
        elevation[index] = ((raised + cut * base) / (1.0 + cut)).max(0.05);
    }
    creep(elevation, &drainage.ocean);
    drainage
}

fn is_diagonal(grid: &Grid<f32>, a: usize, b: usize) -> bool {
    let (ax, ay) = grid.position(a);
    let (bx, by) = grid.position(b);
    ax != bx && ay != by
}

fn creep(elevation: &mut Grid<f32>, ocean: &[bool]) {
    let before = elevation.clone();
    for index in 0..before.len() {
        if ocean[index] {
            continue;
        }
        let here = before[index];
        let mut pull = 0.0;
        for (k, &(_, _, distance)) in NEIGHBOURS.iter().enumerate() {
            if let Some(n) = before.neighbour(index, k) {
                pull += (before[n].max(0.0) - here) / distance;
            }
        }
        elevation[index] = (here + pull * CREEP).max(0.05);
    }
}
