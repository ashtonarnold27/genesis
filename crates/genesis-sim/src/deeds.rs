//! What happens at the moment somebody acts on a place.
//!
//! Only the blow itself is written here. What comes of it, such as famine under
//! a dusty sky or a plague that follows the roads, is up to the rest of the
//! simulation.

use genesis_core::math::{bump, length, smoothstep};

use crate::Simulation;
use crate::acts::{Act, Deed, Toll};
use crate::environment::{REGION_CELLS, Spell};
use crate::people::mind::Scene;

/// Earthquakes are at their worst on the edge of a plate, and lose half their
/// force this many cells away from one.
const FAULT_REACH: i32 = 24;

impl Simulation {
    /// Carries out an act that is more than a touch of the brush.
    pub(crate) fn perform(&mut self, act: Act) -> Toll {
        self.refresh();
        let today = self.today();
        let Act { deed, x, y, radius, strength } = act;
        let mut toll = Toll::default();
        // Each act has its own luck, even on the same day.
        let fate =
            genesis_core::Stream::new(self.fate.bits(self.tick, self.log.len() as u64), "act");
        self.people.gather();
        match deed {
            Deed::Raise | Deed::Lower | Deed::Smooth | Deed::Moisten | Deed::Parch => {}
            Deed::Rains => self.spell(act, 200, 0.0, 1.5, 2.6),
            Deed::Drought => self.spell(act, 720, 2.5, 0.05, 0.0),
            Deed::Frost => self.spell(act, 150, -17.0, 0.8, 0.0),
            Deed::Fire => {
                for (region, _) in self.regions_within(act) {
                    self.fires.scar[region] *= 0.5;
                    self.fires.light(&self.land, region, 0.5 + 0.5 * strength);
                }
            }
            Deed::Plague => {
                let most = 1 + (5.0 * strength) as usize;
                toll.touched = self.people.sicken((x, y), radius, most, today);
            }
            Deed::Quake => {
                let force = strength * self.fault_force(x, y);
                // Homes that come down kill more people than the ground does.
                let homes: Vec<f32> = self.works.sites.iter().map(|site| site.homes).collect();
                let crowd = self.people.crowd().to_vec();
                for (region, weight) in self.regions_within(act) {
                    let site = &mut self.works.sites[region];
                    toll.homes += site.raze((1.15 * weight * force).min(0.95));
                }
                toll.dead = self.people.strike((x, y), radius, today, fate, |blow, region| {
                    let roofs = homes[region] * crate::works::HOUSEHOLD;
                    let indoors = (roofs / f32::from(crowd[region].max(1))).min(1.0);
                    blow * force * (0.03 + 0.32 * indoors)
                });
            }
            Deed::Eruption | Deed::Meteor => {
                let meteor = deed == Deed::Meteor;
                for (region, weight) in self.regions_within(act) {
                    let harm = (1.6 * weight * (0.5 + 0.5 * strength)).min(1.0);
                    let site = &mut self.works.sites[region];
                    toll.homes += site.raze(harm);
                    // Ash and fresh rock make good soil for whoever comes back.
                    site.wear *= 1.0 - harm;
                    site.fields *= 1.0 - harm;
                    self.ecology.plants[region] *= 1.0 - harm;
                    self.ecology.game[region] *= 1.0 - 0.9 * harm;
                    self.fires.scar[region] = self.fires.scar[region].max(harm);
                    if weight < 0.6 {
                        self.fires.light(&self.land, region, 0.4 + 0.4 * strength);
                    }
                }
                let power = if meteor { 1.5 } else { 1.1 };
                toll.dead = self.people.strike((x, y), radius, today, fate, |blow, _| {
                    power * blow * (0.5 + 0.5 * strength)
                });
                let size = smoothstep(0.0, 40.0, radius);
                let dust = if meteor { 0.25 } else { 0.45 };
                self.environment.raise_dust(strength * (dust + 0.5 * size));
            }
            Deed::Bounty => {
                for (region, weight) in self.regions_within(act) {
                    let share = (1.5 * weight).min(1.0);
                    self.ecology.restock(&self.land, region, share * strength);
                    self.works.sites[region].wear *= 1.0 - share * strength;
                    self.fires.fire[region] = 0.0;
                    self.fires.scar[region] *= 1.0 - share;
                    toll.touched += u32::from(self.people.crowd()[region]);
                }
            }
            Deed::Arrival => {
                let near = self.regions_within(act).into_iter();
                let home = near
                    .filter(|&(region, _)| self.land.regions[region].is_habitable())
                    .min_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
                if let Some((home, _)) = home {
                    let scene = Scene {
                        land: &self.land,
                        ecology: &self.ecology,
                        environment: &self.environment,
                        works: &self.works,
                        realms: &self.realms,
                        today,
                    };
                    let seed = self.ground.world.params.seed;
                    toll.touched = self.people.welcome(seed, &scene, home);
                }
            }
        }
        toll
    }

    fn spell(&mut self, act: Act, days: u32, warmth: f32, rainfall: f32, shower: f32) {
        let regions = |cells: f32| cells / REGION_CELLS as f32;
        let Act { x, y, radius, strength, .. } = act;
        self.environment.begin(Spell {
            x: regions(x),
            y: regions(y),
            radius: regions(radius).max(1.0),
            days,
            warmth: warmth * strength,
            rainfall: 1.0 + (rainfall - 1.0) * strength,
            shower: shower * strength,
        });
    }

    /// Regions that an act reaches, with its force in each from 0 to 1. The one
    /// it is aimed at always counts.
    fn regions_within(&self, act: Act) -> Vec<(usize, f32)> {
        let side = REGION_CELLS as f32;
        let aimed = (act.y / side) as usize * self.land.width + (act.x / side) as usize;
        let force = |region: usize| {
            let [column, row] = self.land.spot(region);
            let apart = length((column + 0.5) * side - act.x, (row + 0.5) * side - act.y);
            if region == aimed {
                bump(apart.min(side), act.radius.max(side * 2.0)).max(0.3)
            } else {
                bump(apart.min(act.radius), act.radius)
            }
        };
        (0..self.land.regions.len())
            .map(|region| (region, force(region)))
            .filter(|&(_, force)| force > 0.0)
            .collect()
    }

    /// From 1 on the edge of a plate down to 0.35 in the middle of one.
    fn fault_force(&self, x: f32, y: f32) -> f32 {
        let plate = &self.ground.world.plate;
        let (x, y) = (x as i32, y as i32);
        let here = *plate.clamped(x, y);
        let mut nearest = f32::MAX;
        for dy in -FAULT_REACH * 2..=FAULT_REACH * 2 {
            for dx in -FAULT_REACH * 2..=FAULT_REACH * 2 {
                if *plate.clamped(x + dx, y + dy) != here {
                    nearest = nearest.min(length(dx as f32, dy as f32));
                }
            }
        }
        0.35 + 0.65 * smoothstep(2.0 * FAULT_REACH as f32, 0.0, nearest)
    }
}
