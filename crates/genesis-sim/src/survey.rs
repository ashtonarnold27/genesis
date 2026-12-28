//! Works out where a road runs between two camps.
//!
//! This is only for looking at. The simulation knows that a way exists and how
//! worn it is, and the line it takes on the map follows from the land alone.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

use genesis_core::grid::NEIGHBOURS;
use genesis_core::math::length;
use genesis_worldgen::World;

use crate::land::Land;

/// Cells that a road may stray outside the box around its two ends.
const MARGIN: i32 = 4;
/// Costs are whole numbers, so that ties break the same way everywhere.
const FINE: f32 = 64.0;

/// Finds routes, and remembers the ones it has found.
#[derive(Default)]
pub struct Surveyor {
    known: BTreeMap<(usize, usize), Vec<[f32; 2]>>,
}

impl Surveyor {
    /// Points along the gentlest dry line between two camps.
    pub fn route(&mut self, world: &World, land: &Land, from: usize, to: usize) -> &[[f32; 2]] {
        self.known.entry((from, to)).or_insert_with(|| {
            let (a, b) = (land.regions[from].camp, land.regions[to].camp);
            trace(world, land, a, b)
        })
    }
}

fn trace(world: &World, land: &Land, a: [f32; 2], b: [f32; 2]) -> Vec<[f32; 2]> {
    let cell = |p: [f32; 2]| (p[0] as i32, p[1] as i32);
    let (start, end) = (cell(a), cell(b));
    let (left, top) = (start.0.min(end.0) - MARGIN, start.1.min(end.1) - MARGIN);
    let wide = (start.0 - end.0).abs() + 2 * MARGIN + 1;
    let high = (start.1 - end.1).abs() + 2 * MARGIN + 1;
    let index = |(x, y): (i32, i32)| ((y - top) * wide + x - left) as usize;

    let mut cost = vec![u32::MAX; (wide * high) as usize];
    let mut before = vec![start; cost.len()];
    let mut heap = BinaryHeap::from([Reverse((0, start))]);
    cost[index(start)] = 0;
    while let Some(Reverse((so_far, at))) = heap.pop() {
        if at == end {
            break;
        }
        if so_far > cost[index(at)] {
            continue;
        }
        let height = world.elevation.clamped(at.0, at.1);
        for (dx, dy, distance) in NEIGHBOURS {
            let next = (at.0 + dx, at.1 + dy);
            if next.0 < left || next.1 < top || next.0 >= left + wide || next.1 >= top + high {
                continue;
            }
            let climb = (world.elevation.clamped(next.0, next.1) - height).abs() / distance;
            let wet = !land.is_dry(next.0 as f32, next.1 as f32);
            let effort = distance * (1.0 + climb / 60.0 + if wet { 14.0 } else { 0.0 });
            let total = so_far + (effort * FINE) as u32;
            if total < cost[index(next)] {
                cost[index(next)] = total;
                before[index(next)] = at;
                heap.push(Reverse((total, next)));
            }
        }
    }

    let mut cells = vec![end];
    while let Some(&last) = cells.last()
        && last != start
    {
        cells.push(before[index(last)]);
    }
    cells.reverse();
    let middle = |(x, y): (i32, i32)| [x as f32 + 0.5, y as f32 + 0.5];
    let mut points = vec![a];
    // Every other cell is enough, and hides the staircase of the grid.
    points.extend(cells.iter().skip(2).step_by(2).map(|&cell| middle(cell)));
    if points.len() > 1 && points.last().is_some_and(|p| length(p[0] - b[0], p[1] - b[1]) < 1.8) {
        points.pop();
    }
    points.push(b);
    points
}

#[cfg(test)]
mod tests {
    use genesis_worldgen::WorldParams;

    use super::*;

    #[test]
    fn roads_join_camps_and_keep_out_of_the_water() {
        let world =
            World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) });
        let land = Land::new(&world);
        let mut surveyor = Surveyor::default();
        let (mut wet, mut all) = (0, 0);
        for from in 0..land.regions.len() {
            for (to, _) in land.ways(from).filter(|&(to, _)| to > from) {
                let route = surveyor.route(&world, &land, from, to);
                assert_eq!(route.first(), Some(&land.regions[from].camp));
                assert_eq!(route.last(), Some(&land.regions[to].camp));
                wet += route.iter().filter(|p| !land.is_dry(p[0], p[1])).count();
                all += route.len();
            }
        }
        assert!(all > 1000 && wet * 50 < all, "{wet} of {all} points are in the water");
    }
}
