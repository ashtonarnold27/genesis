//! Finding the way, on foot and by boat.

use std::cmp::Ordering;
use std::collections::BinaryHeap;

use crate::land::{Land, QUICKEST};
use crate::roads::Roads;
use crate::sea::Vessel;

/// Steps are given up after looking at this many regions. It is enough for any
/// detour worth making, and keeps a hopeless search cheap.
const PATIENCE: usize = 260;
/// The same with a boat, which opens up more ways.
const PATIENCE_AT_SEA: usize = 420;

#[derive(Clone, Copy, PartialEq)]
struct Lead {
    estimate: f32,
    region: u32,
}

impl Eq for Lead {}

impl Ord for Lead {
    fn cmp(&self, other: &Self) -> Ordering {
        // Reversed for a min-heap. Ties break by index, so that the order does
        // not depend on how the heap happens to be arranged.
        other.estimate.total_cmp(&self.estimate).then(other.region.cmp(&self.region))
    }
}

impl PartialOrd for Lead {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// A* over regions, with working memory that is reused between searches.
#[derive(Clone)]
pub struct Pathfinder {
    days: Vec<f32>,
    /// The search in which `days` was last written.
    stamp: Vec<u32>,
    search: u32,
    heap: BinaryHeap<Lead>,
    /// Spare list for the daily head count.
    pub counts: Vec<u32>,
}

impl Pathfinder {
    pub fn new(regions: usize) -> Self {
        Self {
            days: vec![0.0; regions],
            stamp: vec![0; regions],
            search: 0,
            heap: BinaryHeap::new(),
            counts: Vec::new(),
        }
    }

    /// The region to go to next in order to reach `goal`.
    pub fn first_step(
        &mut self,
        land: &Land,
        roads: &Roads,
        from: usize,
        goal: usize,
        vessel: Vessel,
    ) -> Option<usize> {
        if land.ways(from).any(|(next, _)| next == goal) {
            return Some(goal);
        }
        if vessel == Vessel::None && !land.is_joined(from, goal) {
            return None;
        }
        let patience = if vessel == Vessel::None { PATIENCE } else { PATIENCE_AT_SEA };
        self.search = self.search.wrapping_add(1);
        if self.search == 0 {
            self.stamp.fill(0);
            self.search = 1;
        }
        self.heap.clear();
        // Searching backwards from the goal makes the last step found the
        // first step to take.
        self.reach(goal, 0.0, land.distance(goal, from) * QUICKEST);
        for _ in 0..patience {
            let lead = self.heap.pop()?;
            let region = lead.region as usize;
            if region == from {
                break;
            }
            let so_far = self.days[region];
            for (next, days) in roads.ways(land, region).chain(roads.lanes(land, region, vessel)) {
                let total = so_far + days;
                if self.stamp[next] != self.search || total < self.days[next] {
                    self.reach(next, total, land.distance(next, from) * QUICKEST);
                }
            }
        }
        roads
            .ways(land, from)
            .chain(roads.lanes(land, from, vessel))
            .filter(|&(next, _)| self.stamp[next] == self.search && self.stamp[from] == self.search)
            .min_by(|&(a, days_a), &(b, days_b)| {
                let (a_total, b_total) = (self.days[a] + days_a, self.days[b] + days_b);
                a_total.total_cmp(&b_total).then(a.cmp(&b))
            })
            .map(|(next, _)| next)
    }

    fn reach(&mut self, region: usize, days: f32, remaining: f32) {
        self.days[region] = days;
        self.stamp[region] = self.search;
        self.heap.push(Lead { estimate: days + remaining, region: region as u32 });
    }
}
