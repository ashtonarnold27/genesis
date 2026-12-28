//! Turns drainage into smooth river lines for drawing.

use genesis_core::{Grid, Stream};

use crate::hydrology::{Drainage, NO_RECEIVER};

/// Smallest discharge worth drawing, in cubic metres per second.
pub const MIN_DISCHARGE: f32 = 9.0;

/// River centre lines. Each path runs downstream.
#[derive(Clone, Debug, Default)]
pub struct Rivers {
    /// `x, y, discharge` per point, positions in cells.
    pub points: Vec<f32>,
    /// Number of points in each path.
    pub lengths: Vec<u32>,
    /// Where water crosses each cell of the map, `x, y`. Rivers pass through
    /// these same positions, so other lines can follow them exactly.
    pub crossings: Vec<(f32, f32)>,
}

/// Traces every river from its source to the sea or to the river it joins.
///
/// Flow follows cell centres, which looks like a staircase. Smoothing each
/// line on its own would pull tributaries away from the river they join, so the
/// whole network is relaxed together and junctions stay connected.
pub fn trace(seed: u64, discharge: &Grid<f32>, drainage: &Drainage, lake: &[bool]) -> Rivers {
    let cells = discharge.len();
    let is_river = |i: usize| discharge[i] >= MIN_DISCHARGE && !drainage.ocean[i];

    // The donor with the most water is the main stem.
    let mut main_donor = vec![NO_RECEIVER; cells];
    let mut river_cells = Vec::new();
    for &index in &drainage.order {
        let i = index as usize;
        if !is_river(i) {
            continue;
        }
        river_cells.push(i);
        let to = drainage.receiver[i];
        if to != NO_RECEIVER {
            let best = main_donor[to as usize];
            if best == NO_RECEIVER || discharge[i] > discharge[best as usize] {
                main_donor[to as usize] = index;
            }
        }
    }

    let jitter = Stream::new(seed, "river-meander");
    let mut place: Vec<(f32, f32)> = (0..cells)
        .map(|i| {
            let (x, y) = discharge.position(i);
            let offset = |axis| jitter.unit(i as u64, axis) - 0.5;
            (x as f32 + 0.5 + offset(0) * 0.9, y as f32 + 0.5 + offset(1) * 0.9)
        })
        .collect();
    for _ in 0..3 {
        let before = place.clone();
        for &i in &river_cells {
            let (up, down) = (main_donor[i], drainage.receiver[i]);
            if up == NO_RECEIVER || down == NO_RECEIVER {
                continue;
            }
            let (a, b, c) = (before[up as usize], before[i], before[down as usize]);
            place[i] = ((a.0 + 2.0 * b.0 + c.0) * 0.25, (a.1 + 2.0 * b.1 + c.1) * 0.25);
        }
    }

    let mut rivers = Rivers::default();
    let mut visited = vec![false; cells];
    let mut path = Vec::new();
    // Largest order last, so walking backwards starts at the furthest sources.
    for &source in river_cells.iter().rev() {
        if visited[source] {
            continue;
        }
        path.clear();
        let mut current = source;
        loop {
            path.push(current);
            let joined = visited[current];
            visited[current] = true;
            let next = drainage.receiver[current];
            if joined || drainage.ocean[current] || next == NO_RECEIVER {
                break;
            }
            current = next as usize;
        }
        // Lakes interrupt the line: their surface is drawn as water already.
        for reach in path.split(|&i| {
            lake[i] && drainage.receiver[i] != NO_RECEIVER && lake[drainage.receiver[i] as usize]
        }) {
            if reach.len() < 2 {
                continue;
            }
            rivers.lengths.push(reach.len() as u32);
            for (step, &i) in reach.iter().enumerate() {
                // A tributary keeps its own width where it meets a larger river.
                let previous = if step > 0 { discharge[reach[step - 1]] } else { discharge[i] };
                let flow = if step + 1 == reach.len() { previous } else { discharge[i] };
                rivers.points.extend([place[i].0, place[i].1, flow]);
            }
        }
    }
    rivers.crossings = place;
    rivers
}
