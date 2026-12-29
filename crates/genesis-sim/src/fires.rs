//! Wildfire, one region at a time.
//!
//! Nothing decides how large a fire becomes. It spreads to wherever there is
//! something dry to burn, and leaves scars that will not burn again for years.
//! Wet years therefore store up fuel for dry ones.

use genesis_core::Stream;
use genesis_core::grid::NEIGHBOURS;
use genesis_core::math::smoothstep;

use crate::codec::{Fields, Reader, SnapshotError};
use crate::ecology::Ecology;
use crate::environment::Environment;
use crate::land::Land;
use crate::works::Works;

/// Chance that lightning lights a region on a day when it is as dry as tinder.
const LIGHTNING: f32 = 0.000_012;
/// Chance per day that a full fire reaches a neighbour as dry as tinder.
const SPREAD: f32 = 0.42;
/// Years until burnt land looks as it did.
const REGROWTH_YEARS: f32 = 7.0;
/// Below this a fire is out.
const EMBERS: f32 = 0.08;

#[derive(Clone)]
pub struct Fires {
    /// How fiercely each region burns, from 0 to 1.
    pub fire: Vec<f32>,
    /// How much of it has burnt lately, from 0 to 1.
    pub scar: Vec<f32>,
}

impl Fires {
    pub fn new(land: &Land) -> Self {
        let none = vec![0.0; land.regions.len()];
        Self { fire: none.clone(), scar: none }
    }

    pub fn is_burning(&self) -> bool {
        self.fire.iter().any(|&fire| fire > 0.0)
    }

    pub(crate) fn light(&mut self, land: &Land, region: usize, fire: f32) {
        if land.regions[region].is_habitable() {
            self.fire[region] = self.fire[region].max(fire);
        }
    }

    pub(crate) fn step(
        &mut self,
        land: &Land,
        environment: &Environment,
        ecology: &mut Ecology,
        works: &mut Works,
        chance: Stream,
        tick: u64,
    ) {
        for i in 0..self.fire.len() {
            if self.scar[i] > 0.0 {
                self.scar[i] = (self.scar[i] - 1.0 / (360.0 * REGROWTH_YEARS)).max(0.0);
            }
            let tinder = self.tinder(land, environment, i);
            if tinder > 0.05 && chance.unit(i as u64, tick << 4 | 9) < LIGHTNING * tinder {
                self.fire[i] = 0.6;
            }
        }
        // Spreading looks at yesterday's fires, so the order does not matter.
        let burning: Vec<(usize, f32)> =
            self.fire.iter().copied().enumerate().filter(|&(_, fire)| fire > 0.0).collect();
        for &(i, fire) in &burning {
            for (k, &(dx, _, distance)) in NEIGHBOURS.iter().enumerate() {
                let Some(next) = land.neighbour(i, k) else { continue };
                if self.fire[next] > 0.0 {
                    continue;
                }
                // Weather comes from the west, and drives fire before it.
                let wind = 1.0 + 0.35 * dx as f32;
                let tinder = self.tinder(land, environment, next);
                let odds = SPREAD * fire * tinder * wind / distance;
                if chance.unit(i as u64, tick << 4 | k as u64) < odds {
                    self.fire[next] = 0.5;
                }
            }
        }
        for (i, fire) in burning {
            let tinder = self.tinder(land, environment, i);
            ecology.plants[i] *= 1.0 - 0.45 * fire;
            ecology.game[i] *= 1.0 - 0.12 * fire;
            works.sites[i].raze(0.22 * fire);
            self.scar[i] = (self.scar[i] + 0.3 * fire).min(1.0);
            let next = (fire * (0.45 + 0.95 * tinder)).min(1.0);
            self.fire[i] = if next < EMBERS { 0.0 } else { next };
        }
    }

    /// How readily a region burns, from 0 to 1.
    fn tinder(&self, land: &Land, environment: &Environment, i: usize) -> f32 {
        let region = &land.regions[i];
        if !region.is_habitable() {
            return 0.0;
        }
        let dry = 1.0 - smoothstep(0.05, 0.34, environment.soil_share(i));
        if dry <= 0.0 {
            return 0.0;
        }
        let warm = smoothstep(5.0, 17.0, environment.temperature(i));
        let growth = (0.55 * region.wood + region.plants / 14.0).min(1.0);
        growth * dry * warm * (1.0 - self.scar[i])
    }

    /// Follows land that has changed.
    pub(crate) fn fit(&mut self, land: &Land) {
        for (i, region) in land.regions.iter().enumerate() {
            if !region.is_habitable() {
                (self.fire[i], self.scar[i]) = (0.0, 0.0);
            }
        }
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let marked = |fires: &Self, i: usize| fires.fire[i] > 0.0 || fires.scar[i] > 0.0;
        let all: Vec<usize> = (0..self.fire.len()).filter(|&i| marked(self, i)).collect();
        f.number(&mut (all.len() as u32));
        for i in all {
            f.number(&mut (i as u32));
            f.float(&mut self.fire[i]);
            f.float(&mut self.scar[i]);
        }
    }

    pub(crate) fn read(&mut self, reader: &mut Reader<'_>) -> Result<(), SnapshotError> {
        self.fire.fill(0.0);
        self.scar.fill(0.0);
        for _ in 0..reader.u32()? {
            let region = reader.u32()? as usize;
            let (fire, scar) = (reader.f32()?, reader.f32()?);
            let sound = (0.0..=1.0).contains(&fire) && (0.0..=1.0).contains(&scar);
            if region >= self.fire.len() || !sound {
                return Err(SnapshotError::Damaged);
            }
            (self.fire[region], self.scar[region]) = (fire, scar);
        }
        Ok(())
    }
}
