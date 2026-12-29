//! What each region offers people, and how they can walk between regions.
//!
//! All of it follows from geography, so it is worked out once per world and
//! never saved.

use genesis_core::grid::NEIGHBOURS;
use genesis_core::math::{length, smoothstep};
use genesis_worldgen::{Biome, World};

use crate::environment::REGION_CELLS;
use crate::sea::{Lane, chart};

/// Cells that a person covers in a day on easy ground: about 14 km.
pub const CELLS_PER_DAY: f32 = 7.0;
/// The least time that crossing into the next region can take, in days.
pub const QUICKEST: f32 = 0.3;
/// Ways that are kept with the region they start from. `NEIGHBOURS` begins with
/// the four onward directions and ends with their opposites.
pub const WAYS_ONWARD: usize = 4;
/// Discharge, in m³/s, that makes a river worth camping beside.
const RIVER: f32 = 9.0;
/// Regions with less land than this have nowhere to live.
const LEAST_LAND: f32 = 0.12;

/// Yearly potential of a biome: plant food grown per day at full leaf, and
/// the game it can carry. Both are in days of food for one adult, per region.
const YIELD: [(f32, f32, f32); 16] = [
    // plants, game, wood
    (0.0, 0.0, 0.0),     // Ocean
    (0.0, 0.0, 0.0),     // Lake
    (0.0, 40.0, 0.0),    // Ice sheet
    (1.5, 1040.0, 0.2),  // Tundra
    (4.4, 1120.0, 1.0),  // Boreal forest
    (10.1, 1360.0, 1.0), // Temperate forest
    (10.6, 1120.0, 1.0), // Temperate rainforest
    (7.0, 2300.0, 0.4),  // Grassland
    (5.7, 1040.0, 0.7),  // Shrubland
    (1.3, 280.0, 0.3),   // Cold desert
    (0.9, 140.0, 0.2),   // Hot desert
    (9.2, 2400.0, 0.7),  // Savanna
    (11.9, 1200.0, 1.0), // Tropical forest
    (11.4, 840.0, 1.0),  // Tropical rainforest
    (0.9, 240.0, 0.2),   // Alpine rock
    (14.1, 1240.0, 0.8), // Wetland
];

#[derive(Clone, Copy, Default)]
pub struct Region {
    /// Where people gather: level ground, by water if there is any.
    pub camp: [f32; 2],
    /// Share of the region that is dry land.
    pub land: f32,
    /// Whether a river or lake holds fresh water all year.
    pub fresh_water: bool,
    pub wood: f32,
    /// Plant food grown per day in full leaf.
    pub plants: f32,
    /// The most game that can live here.
    pub game: f32,
    /// The most fish that can live here.
    pub fish: f32,
    /// How well crops do here, from 0 to 1.
    pub fertility: f32,
    /// Days of walking to each neighbour, in the order of `NEIGHBOURS`. Zero
    /// where water is in the way.
    pub walk: [f32; 8],
}

impl Region {
    pub fn is_habitable(&self) -> bool {
        self.land >= LEAST_LAND
    }
}

#[derive(Clone)]
pub struct Land {
    pub width: usize,
    pub height: usize,
    pub regions: Vec<Region>,
    /// Column and row of every region.
    spots: Vec<[f32; 2]>,
    /// The neighbours of every region, in the order of `NEIGHBOURS`. The map's
    /// edge counts as the region itself, and no way leads there.
    beside: Vec<[u32; 8]>,
    /// Ways over water, ordered by their two ends.
    pub lanes: Vec<Lane>,
    /// Which lanes begin or end in each region.
    quays: Vec<Vec<u32>>,
    seaside: Vec<bool>,
    /// The first region of the landmass that each region is part of: all that
    /// can be walked to from there.
    mainland: Vec<u32>,
    cells_wide: usize,
    cells_high: usize,
    dry: Vec<bool>,
}

impl Land {
    pub fn new(world: &World) -> Self {
        let (cells_wide, cells_high) = (world.biome.width(), world.biome.height());
        let (width, height) =
            (cells_wide.div_ceil(REGION_CELLS), cells_high.div_ceil(REGION_CELLS));
        let dry = world.biome.data().iter().map(|&b| b > Biome::Lake as u8).collect();
        let regions = (0..width * height).map(|i| survey(world, i % width, i / width)).collect();
        let spots = (0..width * height).map(|i| [(i % width) as f32, (i / width) as f32]).collect();
        let beside = Vec::new();
        let mut land = Self {
            width,
            height,
            regions,
            spots,
            beside,
            lanes: Vec::new(),
            quays: vec![Vec::new(); width * height],
            seaside: Vec::new(),
            mainland: Vec::new(),
            cells_wide,
            cells_high,
            dry,
        };
        land.beside = (0..width * height)
            .map(|i| std::array::from_fn(|k| land.neighbour(i, k).unwrap_or(i) as u32))
            .collect();
        land.find_ways(world);
        land.mainland = land.find_mainlands();
        land.lanes = chart(&land);
        for (i, lane) in (0..).zip(&land.lanes) {
            land.quays[lane.a as usize].push(i);
            land.quays[lane.b as usize].push(i);
        }
        land.seaside = (0..width * height)
            .map(|i| land.is_coast(i) || land.ways(i).any(|(next, _)| land.is_coast(next)))
            .collect();
        land
    }

    pub fn neighbour(&self, region: usize, direction: usize) -> Option<usize> {
        let (dx, dy, _) = NEIGHBOURS[direction];
        let x = (region % self.width) as i32 + dx;
        let y = (region / self.width) as i32 + dy;
        let inside = x >= 0 && y >= 0 && x < self.width as i32 && y < self.height as i32;
        inside.then(|| y as usize * self.width + x as usize)
    }

    /// Regions that can be walked to from here, with the days it takes.
    pub fn ways(&self, region: usize) -> impl Iterator<Item = (usize, f32)> + '_ {
        let ways = self.regions[region].walk.iter().zip(&self.beside[region]);
        ways.filter(|(days, _)| **days > 0.0).map(|(&days, &next)| (next as usize, days))
    }

    /// Lanes that begin or end here.
    pub fn lanes_from(&self, region: usize) -> impl Iterator<Item = &Lane> + '_ {
        self.quays[region].iter().map(|&lane| &self.lanes[lane as usize])
    }

    /// Whether boats can put to sea here.
    pub fn is_coast(&self, region: usize) -> bool {
        !self.quays[region].is_empty()
    }

    /// Whether boats lie here, or no further than the next region.
    pub fn is_by_the_sea(&self, region: usize) -> bool {
        self.seaside[region]
    }

    /// Whether two regions touch, or are the same.
    pub fn is_beside(&self, a: usize, b: usize) -> bool {
        let (width, near) = (self.width, |p: usize, q: usize| p.abs_diff(q) <= 1);
        near(a % width, b % width) && near(a / width, b / width)
    }

    /// Whether a way on foot or a lane leads straight from one region to
    /// another.
    pub fn can_go(&self, from: usize, to: usize) -> bool {
        self.ways(from).any(|(next, _)| next == to)
            || self.lanes_from(from).any(|lane| lane.other(from) == to)
    }

    /// Whether somebody could walk from one region to another, however long it
    /// takes.
    pub fn is_joined(&self, a: usize, b: usize) -> bool {
        self.mainland[a] == self.mainland[b]
    }

    /// The region and direction under which the way between two neighbours is
    /// kept. Both directions share it.
    pub fn way_between(&self, a: usize, b: usize) -> Option<(usize, usize)> {
        let onward = |from: usize, to: usize| {
            (0..WAYS_ONWARD).find(|&k| self.neighbour(from, k) == Some(to)).map(|k| (from, k))
        };
        onward(a, b).or_else(|| onward(b, a))
    }

    /// Distance in regions, as the crow flies.
    pub fn distance(&self, a: usize, b: usize) -> f32 {
        let ([ax, ay], [bx, by]) = (self.spot(a), self.spot(b));
        length(ax - bx, ay - by)
    }

    /// Column and row of a region.
    pub fn spot(&self, region: usize) -> [f32; 2] {
        self.spots[region]
    }

    pub fn is_dry(&self, x: f32, y: f32) -> bool {
        x >= 0.0
            && y >= 0.0
            && (x as usize) < self.cells_wide
            && (y as usize) < self.cells_high
            && self.dry[y as usize * self.cells_wide + x as usize]
    }

    fn find_mainlands(&self) -> Vec<u32> {
        let mut mainland: Vec<u32> = (0..self.regions.len() as u32).collect();
        let mut seen = vec![false; self.regions.len()];
        let mut found = Vec::new();
        for first in 0..self.regions.len() {
            if std::mem::replace(&mut seen[first], true) {
                continue;
            }
            found.push(first);
            while let Some(region) = found.pop() {
                mainland[region] = first as u32;
                for (next, _) in self.ways(region) {
                    if !std::mem::replace(&mut seen[next], true) {
                        found.push(next);
                    }
                }
            }
        }
        mainland
    }

    fn find_ways(&mut self, world: &World) {
        for region in 0..self.regions.len() {
            for (k, (dx, dy, _)) in NEIGHBOURS.into_iter().enumerate() {
                let Some(next) = self.neighbour(region, k) else { continue };
                // Each pair is measured once, so both directions agree.
                if next < region {
                    continue;
                }
                let days = self.measure(world, region, next);
                self.regions[region].walk[k] = days;
                let back = NEIGHBOURS.iter().position(|&(x, y, _)| (x, y) == (-dx, -dy));
                if let Some(back) = back {
                    self.regions[next].walk[back] = days;
                }
            }
        }
    }

    /// Days to walk between two camps, or zero if water blocks the way.
    fn measure(&self, world: &World, from: usize, to: usize) -> f32 {
        const SAMPLES: usize = 16;
        let (a, b) = (self.regions[from], self.regions[to]);
        if !a.is_habitable() || !b.is_habitable() {
            return 0.0;
        }
        let (dx, dy) = (b.camp[0] - a.camp[0], b.camp[1] - a.camp[1]);
        let mut wet = 0;
        let mut climb = 0.0;
        let mut last = None;
        for i in 0..=SAMPLES {
            let t = i as f32 / SAMPLES as f32;
            let (x, y) = (a.camp[0] + dx * t, a.camp[1] + dy * t);
            wet += usize::from(!self.is_dry(x, y));
            let height = world.elevation.clamped(x as i32, y as i32).max(0.0);
            climb += last.map_or(0.0, |last: f32| (height - last).abs());
            last = Some(height);
        }
        // A ford or a corner of a bay is passable. Open water is not.
        if wet > 2 {
            return 0.0;
        }
        (length(dx, dy) / CELLS_PER_DAY * (1.0 + climb / 1400.0)).max(QUICKEST)
    }
}

/// Describes one region from its cells.
fn survey(world: &World, rx: usize, ry: usize) -> Region {
    let (width, height) = (world.biome.width(), world.biome.height());
    let mut region = Region::default();
    let (mut shore, mut cells) = (0.0_f32, 0.0_f32);
    let mut best = f32::MIN;
    for y in ry * REGION_CELLS..((ry + 1) * REGION_CELLS).min(height) {
        for x in rx * REGION_CELLS..((rx + 1) * REGION_CELLS).min(width) {
            let i = y * width + x;
            cells += 1.0;
            let biome = world.biome[i];
            if biome <= Biome::Lake as u8 {
                region.fresh_water |= biome == Biome::Lake as u8;
                shore += 1.0;
                continue;
            }
            let river = world.discharge[i] >= RIVER;
            region.fresh_water |= river;
            shore += if river { 1.5 } else { 0.0 };
            let (plants, game, wood) = YIELD[biome as usize];
            region.land += 1.0;
            region.plants += plants;
            region.game += game;
            region.wood += wood;

            let slope = length(world.relief.slope_x[i], world.relief.slope_y[i]);
            let middle = REGION_CELLS as f32 * 0.5;
            let off = length(
                (x - rx * REGION_CELLS) as f32 + 0.5 - middle,
                (y - ry * REGION_CELLS) as f32 + 0.5 - middle,
            );
            let score = if river { 1.5 } else { 0.0 } - slope / 120.0 - off * 0.35;
            if score > best {
                best = score;
                region.camp = [x as f32 + 0.5, y as f32 + 0.5];
            }
        }
    }
    let share = 1.0 / cells.max(1.0);
    region.land *= share;
    region.plants *= share;
    region.game *= share;
    region.wood *= share;
    // Silt and river water make up for a dry climate.
    let river = if region.fresh_water { 0.35 } else { 0.0 };
    region.fertility = if region.land > 0.0 {
        (smoothstep(0.8, 9.0, region.plants / region.land) * 0.8 + river).min(1.0)
    } else {
        0.0
    };
    region.fish = if region.land > 0.0 { (shore * share * 5.0).min(1.0) * 1400.0 } else { 0.0 };
    region
}
