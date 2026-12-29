//! Ways over water, for those who have boats.
//!
//! A lane joins two coasts in a straight line over open water. Between a few
//! hundred coasts there are thousands of such lines, and most of them say what
//! others say already. So only a frame of them is kept: a line stays if going
//! round by the others, or on foot, would take clearly longer.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use genesis_core::math::length;

use crate::environment::REGION_CELLS;
use crate::ideas::{Idea, Ideas};
use crate::land::{CELLS_PER_DAY, Land};

/// Days to load, launch and land a boat.
const LAUNCH: f32 = 0.7;
/// How much longer than a direct lane a detour may be before the lane is worth
/// keeping.
const DETOUR: f32 = 1.3;
/// Cells of dry land between a camp and the boats.
const ASHORE: usize = 8;
/// Directions in which each coast looks for the nearest other one.
const COMPASS: usize = 16;
/// Counts days in whole parts, so that ties break the same way everywhere.
const FINE: f32 = 256.0;

/// What somebody can go to sea in. Better ones come later.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Vessel {
    #[default]
    None,
    Boat,
    Ship,
}

impl Vessel {
    /// The best that people with these ideas can build.
    pub fn of(ideas: Ideas) -> Self {
        if ideas.has(Idea::Sails) {
            Self::Ship
        } else if ideas.has(Idea::Boats) {
            Self::Boat
        } else {
            Self::None
        }
    }

    /// The longest lane that anyone dares to take, in cells.
    pub const fn reach(self) -> f32 {
        match self {
            Self::None => 0.0,
            Self::Boat => 60.0,
            Self::Ship => 190.0,
        }
    }

    /// Cells covered in a day.
    const fn speed(self) -> f32 {
        match self {
            Self::None | Self::Boat => 15.0,
            Self::Ship => 22.0,
        }
    }

    /// Days on a lane of this length.
    pub fn days(self, cells: f32) -> f32 {
        LAUNCH + cells / self.speed()
    }

    /// How much more a trader can bring along than on foot.
    pub const fn hold(self) -> f32 {
        match self {
            Self::None => 1.0,
            Self::Boat => 2.0,
            Self::Ship => 4.0,
        }
    }

    /// Chance of going down in a day of the worst weather.
    pub const fn risk(self) -> f32 {
        match self {
            Self::None | Self::Boat => 0.05,
            Self::Ship => 0.022,
        }
    }

    /// A guess at the days between two places on the coast. People make it
    /// without a chart: so far as the crow flies, and some more for capes.
    pub fn guess(self, regions: f32) -> f32 {
        1.0 + regions * 1.3 * REGION_CELLS as f32 / self.speed()
    }
}

/// A line over open water between two coasts.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lane {
    /// The two regions, the smaller first.
    pub a: u32,
    pub b: u32,
    pub cells: f32,
}

impl Lane {
    pub fn other(&self, region: usize) -> usize {
        if self.a as usize == region { self.b as usize } else { self.a as usize }
    }
}

/// Where the way between two camps meets the water at each end.
pub fn landings(land: &Land, a: usize, b: usize) -> [[f32; 2]; 2] {
    let (from, to) = (land.regions[a].camp, land.regions[b].camp);
    let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
    let steps = (length(dx, dy) * 4.0).max(1.0) as usize;
    let at = |step: usize| {
        let t = step as f32 / steps as f32;
        [from[0] + dx * t, from[1] + dy * t]
    };
    let is_wet = |&step: &usize| !land.is_dry(at(step)[0], at(step)[1]);
    let first = (0..=steps).find(is_wet).unwrap_or(0);
    let last = (0..=steps).rev().find(is_wet).unwrap_or(steps);
    [at(first), at(last)]
}

/// Finds the lanes of a land, ordered by their two ends.
pub(crate) fn chart(land: &Land) -> Vec<Lane> {
    let coasts: Vec<usize> = (0..land.regions.len())
        .filter(|&i| land.regions[i].is_habitable() && land.regions[i].land < 1.0)
        .collect();
    let mut found: Vec<Lane> =
        coasts.iter().flat_map(|&from| nearest_shores(land, &coasts, from)).collect();
    // The shortest come first, because longer ones can be made up of them.
    found.sort_by(|p, q| p.cells.total_cmp(&q.cells).then((p.a, p.b).cmp(&(q.a, q.b))));
    found.dedup();
    let mut frame = Frame::new(land.regions.len());
    let mut kept: Vec<Lane> = Vec::new();
    for lane in found {
        let days = Vessel::Boat.days(lane.cells);
        if !frame.has_way(land, lane, DETOUR * days) {
            frame.lanes[lane.a as usize].push((lane.b, days));
            frame.lanes[lane.b as usize].push((lane.a, days));
            kept.push(lane);
        }
    }
    kept.sort_by_key(|lane| (lane.a, lane.b));
    kept
}

/// The closest coast over open water in each direction of the compass.
fn nearest_shores(land: &Land, coasts: &[usize], from: usize) -> Vec<Lane> {
    let [x, y] = land.regions[from].camp;
    let mut near: Vec<(f32, usize)> = coasts
        .iter()
        .filter(|&&to| to != from && !land.is_beside(from, to))
        .map(|&to| (length(land.regions[to].camp[0] - x, land.regions[to].camp[1] - y), to))
        .filter(|&(cells, _)| cells <= Vessel::Ship.reach())
        .collect();
    near.sort_by(|p, q| p.0.total_cmp(&q.0).then(p.1.cmp(&q.1)));
    let mut seen = [false; COMPASS];
    let mut lanes = Vec::new();
    for (cells, to) in near {
        let camp = land.regions[to].camp;
        let point = bearing(camp[0] - x, camp[1] - y);
        if !seen[point] && is_open(land, [x, y], camp, cells) {
            seen[point] = true;
            lanes.push(Lane { a: from.min(to) as u32, b: from.max(to) as u32, cells });
        }
    }
    lanes
}

/// Which of sixteen directions this is.
fn bearing(dx: f32, dy: f32) -> usize {
    // The tangent of a sixteenth of a turn.
    const NARROW: f32 = 0.414_213_56;
    let (wide, high) = (dx.abs(), dy.abs());
    let steep = high > wide;
    let slight = wide.min(high) < NARROW * wide.max(high);
    usize::from(dx < 0.0)
        | usize::from(dy < 0.0) << 1
        | usize::from(steep) << 2
        | usize::from(slight) << 3
}

/// Whether the way between two camps is all water, apart from the walk down to
/// the boats at either end.
fn is_open(land: &Land, a: [f32; 2], b: [f32; 2], cells: f32) -> bool {
    let steps = cells as usize;
    let is_dry = |step: usize| {
        let t = step as f32 / steps.max(1) as f32;
        land.is_dry(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    };
    let left = (0..=ASHORE.min(steps)).find(|&step| !is_dry(step));
    let right = (0..=ASHORE.min(steps)).find(|&step| !is_dry(steps - step));
    let (Some(left), Some(right)) = (left, right) else { return false };
    left + right < steps && !(left..=steps - right).any(is_dry)
}

/// The lanes kept so far, with room to search them over and over.
struct Frame {
    lanes: Vec<Vec<(u32, f32)>>,
    best: Vec<u32>,
    stamp: Vec<u32>,
    search: u32,
    heap: BinaryHeap<Reverse<(u32, u32)>>,
}

impl Frame {
    fn new(regions: usize) -> Self {
        Self {
            lanes: vec![Vec::new(); regions],
            best: vec![0; regions],
            stamp: vec![0; regions],
            search: 0,
            heap: BinaryHeap::new(),
        }
    }

    /// Whether the ends of a lane are already joined, by land or by water, in
    /// this many days.
    fn has_way(&mut self, land: &Land, lane: Lane, days: f32) -> bool {
        self.search += 1;
        self.heap.clear();
        let (goal, limit) = (lane.b as usize, (days * FINE) as u32);
        let end = land.regions[goal].camp;
        self.reach(lane.a, 0);
        while let Some(Reverse((so_far, at))) = self.heap.pop() {
            if at == lane.b {
                return true;
            }
            if so_far > self.best[at as usize] {
                continue;
            }
            let steps = land.ways(at as usize).map(|(next, days)| (next as u32, days));
            for (next, days) in steps.chain(self.lanes[at as usize].clone()) {
                let total = so_far + (days * FINE) as u32;
                let [x, y] = land.regions[next as usize].camp;
                let left = length(end[0] - x, end[1] - y) / Vessel::Boat.speed();
                let fresh = self.stamp[next as usize] != self.search;
                if total + (left * FINE) as u32 <= limit
                    && (fresh || total < self.best[next as usize])
                {
                    self.reach(next, total);
                }
            }
        }
        false
    }

    fn reach(&mut self, region: u32, total: u32) {
        self.best[region as usize] = total;
        self.stamp[region as usize] = self.search;
        self.heap.push(Reverse((total, region)));
    }
}

const _: () = assert!(CELLS_PER_DAY < Vessel::Boat.speed());

#[cfg(test)]
mod tests {
    use genesis_worldgen::{World, WorldParams};

    use super::*;

    fn world() -> Land {
        Land::new(&World::generate(WorldParams { width: 512, height: 320, ..WorldParams::new(5) }))
    }

    #[test]
    fn lanes_cross_open_water_and_nothing_else() {
        let land = world();
        assert!(land.lanes.len() > 20, "only {} lanes", land.lanes.len());
        for lane in &land.lanes {
            let (a, b) = (land.regions[lane.a as usize], land.regions[lane.b as usize]);
            assert!(lane.a < lane.b && !land.is_beside(lane.a as usize, lane.b as usize));
            assert!(a.is_habitable() && b.is_habitable());
            assert!(lane.cells <= Vessel::Ship.reach());
            let middle = [(a.camp[0] + b.camp[0]) * 0.5, (a.camp[1] + b.camp[1]) * 0.5];
            assert!(!land.is_dry(middle[0], middle[1]));
        }
    }

    #[test]
    fn a_lane_can_be_taken_from_both_ends() {
        let land = world();
        for lane in &land.lanes {
            for end in [lane.a, lane.b] {
                assert!(land.lanes_from(end as usize).any(|found| found == lane));
            }
        }
    }

    #[test]
    fn every_direction_has_a_name() {
        let turns = (0..64).map(|k| k as f32 / 64.0 * std::f32::consts::TAU + 0.01);
        let mut names: Vec<_> = turns
            .map(|turn| bearing(genesis_core::math::cos(turn), genesis_core::math::sin(turn)))
            .collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names, (0..COMPASS).collect::<Vec<_>>());
    }
}
