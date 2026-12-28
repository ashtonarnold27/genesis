//! Where water goes: drainage paths, lakes and discharge.

use genesis_core::Grid;
use genesis_core::grid::NEIGHBOURS;

/// Marks a cell that drains off the map or into the sea.
pub const NO_RECEIVER: u32 = u32::MAX;

/// Height resolution of the flood queue, in metres.
const BUCKET_METRES: f32 = 0.25;
const BUCKETS: usize = 1 << 16;

/// Drainage for one elevation field.
pub struct Drainage {
    /// The cell each cell drains into.
    pub receiver: Vec<u32>,
    /// Every cell, ordered so that receivers come before their donors.
    pub order: Vec<u32>,
    /// Water surface: the elevation itself, or higher inside a closed basin.
    pub surface: Grid<f32>,
    /// Connected to the map edge at or below sea level.
    pub ocean: Vec<bool>,
}

/// Floods the map inwards from its edge, lowest ground first.
///
/// This merges two published algorithms. Priority-Flood (Barnes et al. 2014)
/// visits cells from the sea upwards and fills closed basins. That visiting
/// order is exactly the downstream-to-upstream order that the Braun and Willett
/// (2013) erosion solver needs, so one pass yields basins, flow paths and
/// solver order together.
///
/// A bucket queue replaces the usual heap, which makes the pass linear in the
/// number of cells. Heights inside one 25 cm bucket are not sorted, so a cell
/// only ever picks a receiver that has already left the queue. That keeps the
/// ordering valid by construction, and rules out cycles.
///
/// `roughness` returns a factor near 1 for a cell and direction. Varying it
/// breaks up the straight diagonal valleys that eight-way flow would produce.
pub fn drain(elevation: &Grid<f32>, roughness: impl Fn(usize, usize) -> f32) -> Drainage {
    let cells = elevation.len();
    let mut receiver = vec![NO_RECEIVER; cells];
    let mut parent = vec![NO_RECEIVER; cells];
    let mut order = Vec::with_capacity(cells);
    let mut surface = elevation.clone();
    let mut ocean = vec![false; cells];
    let mut queued = vec![false; cells];
    let mut done = vec![false; cells];

    let mut queue = BucketQueue::new(cells);
    let bucket_of = |height: f32| ((height.max(0.0) / BUCKET_METRES) as usize + 1).min(BUCKETS - 1);

    // The connected ocean drains first, in breadth-first order.
    let mut sea = Vec::new();
    for index in 0..cells {
        if elevation.is_border(index) {
            queued[index] = true;
            if elevation[index] <= 0.0 {
                sea.push(index);
            } else {
                queue.push(bucket_of(elevation[index]), index);
            }
        }
    }
    let mut cursor = 0;
    while cursor < sea.len() {
        let index = sea[cursor];
        cursor += 1;
        ocean[index] = true;
        done[index] = true;
        surface[index] = 0.0;
        order.push(index as u32);
        for k in 0..8 {
            let Some(n) = elevation.neighbour(index, k) else { continue };
            if queued[n] {
                continue;
            }
            queued[n] = true;
            if elevation[n] <= 0.0 {
                sea.push(n);
            } else {
                parent[n] = index as u32;
                queue.push(bucket_of(elevation[n]), n);
            }
        }
    }

    let mut bucket = 0;
    while bucket < BUCKETS {
        let Some(index) = queue.pop(bucket) else {
            bucket += 1;
            continue;
        };
        done[index] = true;
        order.push(index as u32);

        let level = surface[index];
        let mut steepest = 0.0;
        let mut choice = parent[index];
        for (k, &(_, _, distance)) in NEIGHBOURS.iter().enumerate() {
            let Some(n) = elevation.neighbour(index, k) else { continue };
            if done[n] {
                let slope = (level - surface[n]) / distance;
                if slope > 0.0 {
                    let slope = slope * roughness(index, k);
                    if slope > steepest {
                        steepest = slope;
                        choice = n as u32;
                    }
                }
            } else if !queued[n] {
                queued[n] = true;
                parent[n] = index as u32;
                let height = elevation[n].max(level);
                surface[n] = height;
                // Never behind the cursor, or the cell would be lost.
                queue.push(bucket_of(height).max(bucket), n);
            }
        }
        receiver[index] = choice;
    }

    Drainage { receiver, order, surface, ocean }
}

/// First-in, first-out lists, one per height bucket, sharing one link array.
///
/// The order within a bucket matters. Level ground lands in a single bucket,
/// and serving it last-in, first-out sends rivers snaking back and forth.
struct BucketQueue {
    first: Vec<u32>,
    last: Vec<u32>,
    next: Vec<u32>,
}

impl BucketQueue {
    fn new(cells: usize) -> Self {
        Self {
            first: vec![NO_RECEIVER; BUCKETS],
            last: vec![NO_RECEIVER; BUCKETS],
            next: vec![NO_RECEIVER; cells],
        }
    }

    #[inline]
    fn push(&mut self, bucket: usize, index: usize) {
        if self.first[bucket] == NO_RECEIVER {
            self.first[bucket] = index as u32;
        } else {
            self.next[self.last[bucket] as usize] = index as u32;
        }
        self.last[bucket] = index as u32;
    }

    #[inline]
    fn pop(&mut self, bucket: usize) -> Option<usize> {
        let index = self.first[bucket];
        if index == NO_RECEIVER {
            return None;
        }
        self.first[bucket] = self.next[index as usize];
        Some(index as usize)
    }
}

impl Drainage {
    /// Adds each cell's `source` to everything downstream of it.
    pub fn accumulate(&self, source: impl Fn(usize) -> f32) -> Vec<f32> {
        let mut flow: Vec<f32> = (0..self.receiver.len()).map(source).collect();
        for &index in self.order.iter().rev() {
            let to = self.receiver[index as usize];
            if to != NO_RECEIVER {
                flow[to as usize] += flow[index as usize];
            }
        }
        flow
    }
}

/// Keeps basins that are deep and wide enough to be lakes, and fills the rest
/// with sediment. Returns the lake mask.
pub fn settle_lakes(elevation: &mut Grid<f32>, drainage: &Drainage) -> Vec<bool> {
    const MIN_CELLS: usize = 10;
    const MIN_DEPTH: f32 = 3.0;

    let cells = elevation.len();
    let mut lake = vec![false; cells];
    let mut seen = vec![false; cells];
    let mut basin = Vec::new();
    for start in 0..cells {
        let is_wet = |i: usize| !drainage.ocean[i] && drainage.surface[i] > elevation[i] + 0.01;
        if seen[start] || !is_wet(start) {
            continue;
        }
        basin.clear();
        basin.push(start);
        seen[start] = true;
        let mut deepest = 0.0_f32;
        let mut cursor = 0;
        while cursor < basin.len() {
            let index = basin[cursor];
            cursor += 1;
            deepest = deepest.max(drainage.surface[index] - elevation[index]);
            for k in 0..8 {
                if let Some(n) = elevation.neighbour(index, k)
                    && !seen[n]
                    && is_wet(n)
                {
                    seen[n] = true;
                    basin.push(n);
                }
            }
        }
        let keep = basin.len() >= MIN_CELLS && deepest >= MIN_DEPTH;
        for &index in &basin {
            if keep {
                lake[index] = true;
            } else {
                elevation[index] = drainage.surface[index];
            }
        }
    }
    lake
}

/// Distance in cells to the nearest coast: positive on land, negative at sea.
pub fn coast_distance(ocean: &Grid<bool>) -> Grid<f32> {
    let far = (ocean.width() + ocean.height()) as f32;
    let mut to_sea = Grid::from_fn(ocean.width(), ocean.height(), |x, y| {
        if ocean[y * ocean.width() + x] { 0.0 } else { far }
    });
    let mut to_land = Grid::from_fn(ocean.width(), ocean.height(), |x, y| {
        if ocean[y * ocean.width() + x] { far } else { 0.0 }
    });
    chamfer(&mut to_sea);
    chamfer(&mut to_land);
    for i in 0..to_sea.len() {
        to_sea[i] = if to_sea[i] > 0.0 { to_sea[i] - 0.5 } else { 0.5 - to_land[i] };
    }
    to_sea
}

/// Two-pass distance transform: accurate to about 8%, in linear time.
fn chamfer(field: &mut Grid<f32>) {
    let cells = field.len();
    let relax = |field: &mut Grid<f32>, index: usize, directions: [usize; 4]| {
        let mut best = field[index];
        for k in directions {
            if let Some(n) = field.neighbour(index, k) {
                best = best.min(field[n] + NEIGHBOURS[k].2);
            }
        }
        field[index] = best;
    };
    for index in 0..cells {
        relax(field, index, [4, 5, 6, 7]);
    }
    for index in (0..cells).rev() {
        relax(field, index, [0, 1, 2, 3]);
    }
}
