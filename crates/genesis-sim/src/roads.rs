//! Paths that form where people walk.
//!
//! Every crossing wears the way a little smoother, a smoother way is quicker,
//! and a quicker way is chosen more often. Left alone, it grows over again.

use genesis_core::math::length;

use crate::codec::{Fields, Reader, SnapshotError};
use crate::land::{Land, WAYS_ONWARD};
use crate::sea::{Lane, Vessel};

/// Crossings that make a path half as good as a road can be.
const HALF_WORN: f32 = 26.0;
/// Share of the wear that grows over in a day.
const REGROWTH: f32 = 0.0011;
/// Below this, nothing is left to see.
const FAINTEST: f32 = 0.4;
/// Share of the trade on a road that is forgotten in a day.
const FORGETTING: f32 = 0.006;
/// How much of the walking time the best road saves.
const SAVING: f32 = 0.45;
/// The same for a lane whose waters everybody knows.
const PILOTING: f32 = 0.2;

#[derive(Clone)]
pub struct Roads {
    /// Wear of the ways from each region to its onward neighbours.
    wear: Vec<[f32; WAYS_ONWARD]>,
    /// Worth of the goods carried along each way lately, in days of food.
    freight: Vec<[f32; WAYS_ONWARD]>,
    /// Lanes over water that are in use, ordered by their two ends.
    lanes: Vec<Wake>,
}

/// What is left of the boats that went between two coasts.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Wake {
    a: u32,
    b: u32,
    wear: f32,
    freight: f32,
}

/// One stretch of road between neighbouring regions.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    pub from: usize,
    pub to: usize,
    /// From 0 (untouched) towards 1 (a road).
    pub quality: f32,
    /// Worth of the goods carried along it lately, in days of food.
    pub freight: f32,
}

impl Roads {
    pub fn new(land: &Land) -> Self {
        let ways = vec![[0.0; WAYS_ONWARD]; land.regions.len()];
        Self { wear: ways.clone(), freight: ways, lanes: Vec::new() }
    }

    /// Notes that somebody walked from one region to the next.
    pub fn tread(&mut self, land: &Land, from: usize, to: usize) {
        if let Some((region, way)) = land.way_between(from, to) {
            self.wear[region][way] += 1.0;
        } else {
            self.wake(from, to).wear += 1.0;
        }
    }

    /// The lane between two coasts, which is new if nobody took it before.
    fn wake(&mut self, from: usize, to: usize) -> &mut Wake {
        let (a, b) = (from.min(to) as u32, from.max(to) as u32);
        let slot = self.lanes.binary_search_by_key(&(a, b), |lane| (lane.a, lane.b));
        let slot = slot.unwrap_or_else(|slot| {
            self.lanes.insert(slot, Wake { a, b, ..Wake::default() });
            slot
        });
        &mut self.lanes[slot]
    }

    /// Notes that goods were carried along with them. A loaded walker wears
    /// the way more than one with empty hands.
    pub fn haul(&mut self, land: &Land, from: usize, to: usize, worth: f32) {
        if let Some((region, way)) = land.way_between(from, to) {
            self.wear[region][way] += 1.0;
            self.freight[region][way] += worth;
        } else {
            let lane = self.wake(from, to);
            lane.wear += 1.0;
            lane.freight += worth;
        }
    }

    pub fn quality(&self, land: &Land, from: usize, to: usize) -> f32 {
        let wear = land.way_between(from, to).map_or(0.0, |(region, way)| self.wear[region][way]);
        wear / (wear + HALF_WORN)
    }

    /// Regions that can be walked to from here, with the days it takes now.
    pub fn ways<'a>(
        &'a self,
        land: &'a Land,
        region: usize,
    ) -> impl Iterator<Item = (usize, f32)> + 'a {
        land.ways(region)
            .map(move |(next, days)| (next, self.shorten(days, self.quality(land, region, next))))
    }

    /// Coasts that can be sailed to from here, with the days it takes now.
    pub fn lanes<'a>(
        &'a self,
        land: &'a Land,
        region: usize,
        vessel: Vessel,
    ) -> impl Iterator<Item = (usize, f32)> + 'a {
        let lanes = land.lanes_from(region).filter(move |lane| lane.cells <= vessel.reach());
        lanes.map(move |lane| (lane.other(region), self.sail(lane, vessel)))
    }

    /// Days on a lane. Known waters are quicker.
    pub fn sail(&self, lane: &Lane, vessel: Vessel) -> f32 {
        let known = self.lanes.binary_search_by_key(&(lane.a, lane.b), |lane| (lane.a, lane.b));
        let quality = known.map_or(0.0, |slot| {
            let wear = self.lanes[slot].wear;
            wear / (wear + HALF_WORN)
        });
        vessel.days(lane.cells) * (1.0 - PILOTING * quality)
    }

    pub fn shorten(&self, days: f32, quality: f32) -> f32 {
        (days * (1.0 - SAVING * quality)).max(crate::land::QUICKEST)
    }

    pub(crate) fn step(&mut self) {
        let ways = self.wear.as_flattened_mut().iter_mut();
        for (wear, freight) in ways.zip(self.freight.as_flattened_mut()) {
            if *wear > 0.0 {
                *wear *= 1.0 - REGROWTH;
                *freight *= 1.0 - FORGETTING;
                if *wear < FAINTEST {
                    (*wear, *freight) = (0.0, 0.0);
                }
            }
        }
        for lane in &mut self.lanes {
            lane.wear *= 1.0 - REGROWTH;
            lane.freight *= 1.0 - FORGETTING;
        }
        self.lanes.retain(|lane| lane.wear >= FAINTEST);
    }

    /// Forgets ways that can no longer be walked.
    pub(crate) fn fit(&mut self, land: &Land) {
        for ways in [&mut self.wear, &mut self.freight] {
            for (region, ways) in ways.iter_mut().enumerate() {
                for (amount, &days) in ways.iter_mut().zip(&land.regions[region].walk) {
                    if days <= 0.0 {
                        *amount = 0.0;
                    }
                }
            }
        }
        self.lanes.retain(|lane| {
            land.lanes.binary_search_by_key(&(lane.a, lane.b), |lane| (lane.a, lane.b)).is_ok()
        });
    }

    /// Every way that shows on the ground.
    pub fn stretches<'a>(&'a self, land: &'a Land) -> impl Iterator<Item = Stretch> + 'a {
        self.wear.iter().enumerate().flat_map(move |(from, ways)| {
            ways.iter().enumerate().filter(|(_, wear)| **wear > 0.0).filter_map(
                move |(way, &wear)| {
                    let to = land.neighbour(from, way)?;
                    Some(Stretch {
                        from,
                        to,
                        quality: wear / (wear + HALF_WORN),
                        freight: self.freight[from][way],
                    })
                },
            )
        })
    }

    /// Every lane that boats still remember.
    pub fn sea_lanes(&self) -> impl Iterator<Item = Stretch> + '_ {
        self.lanes.iter().map(|lane| Stretch {
            from: lane.a as usize,
            to: lane.b as usize,
            quality: lane.wear / (lane.wear + HALF_WORN),
            freight: lane.freight,
        })
    }

    /// Length of all paths at least this good, in cells.
    pub fn extent(&self, land: &Land, least: f32) -> f32 {
        self.stretches(land)
            .filter(|stretch| stretch.quality >= least)
            .map(|stretch| {
                let (a, b) = (land.regions[stretch.from].camp, land.regions[stretch.to].camp);
                length(b[0] - a[0], b[1] - a[1])
            })
            .sum()
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let worn = |ways: &[f32; WAYS_ONWARD]| ways.iter().any(|&wear| wear > 0.0);
        let mut count = self.wear.iter().filter(|ways| worn(ways)).count() as u32;
        f.number(&mut count);
        let ways = self.wear.iter_mut().zip(&mut self.freight).enumerate();
        for (i, (wear, freight)) in ways.filter(|(_, (wear, _))| worn(wear)) {
            f.number(&mut (i as u32));
            wear.iter_mut().chain(freight).for_each(|value| f.float(value));
        }
        f.number(&mut (self.lanes.len() as u32));
        for lane in &mut self.lanes {
            f.number(&mut lane.a);
            f.number(&mut lane.b);
            f.float(&mut lane.wear);
            f.float(&mut lane.freight);
        }
    }

    pub(crate) fn read(&mut self, reader: &mut Reader<'_>) -> Result<(), SnapshotError> {
        self.wear.fill([0.0; WAYS_ONWARD]);
        self.freight.fill([0.0; WAYS_ONWARD]);
        for _ in 0..reader.u32()? {
            let region = reader.u32()? as usize;
            let ways = self.wear.get_mut(region).ok_or(SnapshotError::Damaged)?;
            for value in ways.iter_mut().chain(&mut self.freight[region]) {
                *value = reader.f32()?;
                if !(0.0..1e9).contains(value) {
                    return Err(SnapshotError::Damaged);
                }
            }
        }
        self.lanes.clear();
        for _ in 0..reader.u32()? {
            let lane = Wake {
                a: reader.u32()?,
                b: reader.u32()?,
                wear: reader.f32()?,
                freight: reader.f32()?,
            };
            let last = self.lanes.last().map(|lane| (lane.a, lane.b));
            let in_order = last < Some((lane.a, lane.b)) && lane.a < lane.b;
            let on_map = (lane.b as usize) < self.wear.len();
            let sound = [lane.wear, lane.freight].iter().all(|value| (0.0..1e9).contains(value));
            if !in_order || !on_map || !sound {
                return Err(SnapshotError::Damaged);
            }
            self.lanes.push(lane);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use genesis_worldgen::{World, WorldParams};

    use super::*;

    #[test]
    fn paths_quicken_with_use_and_fade_without() {
        let world =
            World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) });
        let land = Land::new(&world);
        let mut roads = Roads::new(&land);
        let (from, (to, days)) = (0..land.regions.len())
            .find_map(|from| land.ways(from).find(|&(_, days)| days > 1.0).map(|way| (from, way)))
            .unwrap();
        for _ in 0..100 {
            // Either direction wears the same path.
            roads.tread(&land, from, to);
            roads.tread(&land, to, from);
        }
        let quality = roads.quality(&land, from, to);
        assert!(quality > 0.8 && quality == roads.quality(&land, to, from));
        assert!(roads.shorten(days, quality) < days * 0.7);
        assert_eq!(roads.stretches(&land).count(), 1);
        (0..360 * 20).for_each(|_| roads.step());
        assert_eq!(roads.stretches(&land).count(), 0);
    }

    #[test]
    fn known_waters_are_quicker() {
        let world =
            World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) });
        let land = Land::new(&world);
        let mut roads = Roads::new(&land);
        let lane = land.lanes[0];
        let (from, to) = (lane.a as usize, lane.b as usize);
        let strange = roads.sail(&lane, Vessel::Ship);
        for _ in 0..100 {
            roads.tread(&land, from, to);
            roads.haul(&land, to, from, 3.0);
        }
        let (known, boat) = (roads.sail(&lane, Vessel::Ship), roads.sail(&lane, Vessel::Boat));
        assert!(known < strange && known < boat);
        let lanes: Vec<_> = roads.sea_lanes().collect();
        assert!(lanes.len() == 1 && lanes[0].freight == 300.0 && lanes[0].quality > 0.8);
        (0..360 * 20).for_each(|_| roads.step());
        assert_eq!(roads.sea_lanes().count(), 0);
    }
}
