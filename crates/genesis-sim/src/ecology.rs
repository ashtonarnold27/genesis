//! Wild food: plants, game and fish that grow back, and can be used up.
//!
//! Amounts are in days of food for one adult.

use genesis_core::math::{smoothstep, to_unorm8};

use crate::codec::{Fields, visit_f32s};
use crate::environment::Environment;
use crate::land::Land;

/// Days of full growth that can stand uneaten at once.
const PLANT_STORE: f32 = 110.0;
/// Share of standing plant food lost each day without growth.
const WITHER: f32 = 0.006;
const GAME_GROWTH: f32 = 0.0024;
const FISH_GROWTH: f32 = 0.004;
/// Share of full numbers that wanders in from elsewhere each day.
const ARRIVALS: f32 = 0.000_15;
/// Food that a day's work brings in when it is everywhere.
const FORAGE_BEST: f32 = 3.8;
const HUNT_BEST: f32 = 4.8;
const FISH_BEST: f32 = 4.4;

#[derive(Clone)]
pub struct Ecology {
    pub plants: Vec<f32>,
    pub game: Vec<f32>,
    pub fish: Vec<f32>,
}

impl Ecology {
    pub fn new(land: &Land) -> Self {
        let each = |f: fn(&crate::land::Region) -> f32| land.regions.iter().map(f).collect();
        Self {
            plants: each(|r| r.plants * PLANT_STORE * 0.4),
            game: each(|r| r.game),
            fish: each(|r| r.fish),
        }
    }

    pub fn step(&mut self, land: &Land, environment: &Environment) {
        let green = environment.greenness().data();
        for (i, region) in land.regions.iter().enumerate() {
            if !region.is_habitable() {
                continue;
            }
            let store = region.plants * PLANT_STORE;
            let plants = self.plants[i];
            if store > 0.0 {
                let grown = region.plants * green[i] * (1.0 - plants / store).max(0.0);
                self.plants[i] = plants + grown - plants * WITHER * (1.0 - green[i]);
            }
            if region.game > 0.0 {
                // Lean seasons hold fewer animals.
                let room = region.game * (0.45 + 0.55 * green[i]);
                let game = self.game[i];
                let change = GAME_GROWTH * game * (1.0 - game / room).max(-1.0);
                self.game[i] = game + change + region.game * ARRIVALS;
            }
            if region.fish > 0.0 {
                let fish = self.fish[i];
                let change = FISH_GROWTH * fish * (1.0 - fish / region.fish);
                self.fish[i] = fish + change + region.fish * ARRIVALS;
            }
        }
    }

    /// Takes away what changed land can no longer hold. New land starts bare,
    /// and life finds its own way there.
    pub(crate) fn fit(&mut self, land: &Land) {
        for (i, region) in land.regions.iter().enumerate() {
            let room = if region.is_habitable() { 1.0 } else { 0.0 };
            self.plants[i] = self.plants[i].min(region.plants * PLANT_STORE * room);
            self.game[i] = self.game[i].min(region.game * room);
            self.fish[i] = self.fish[i].min(region.fish * room);
        }
    }

    /// Fills a region up by this share of what it lacks.
    pub(crate) fn restock(&mut self, land: &Land, i: usize, share: f32) {
        let region = &land.regions[i];
        for (now, most) in [
            (&mut self.plants[i], region.plants * PLANT_STORE * 0.9),
            (&mut self.game[i], region.game),
            (&mut self.fish[i], region.fish),
        ] {
            *now += (most - *now).max(0.0) * share;
        }
    }

    /// Food that a day of gathering is likely to bring, at full ability.
    pub fn forage_yield(&self, region: usize) -> f32 {
        FORAGE_BEST * scarcity(self.plants[region], 180.0)
    }

    pub fn hunt_yield(&self, region: usize) -> f32 {
        HUNT_BEST * scarcity(self.game[region], 700.0)
    }

    /// Ice on the water makes fishing harder.
    pub fn fish_yield(&self, region: usize, temperature: f32) -> f32 {
        FISH_BEST * scarcity(self.fish[region], 420.0) * smoothstep(-14.0, 1.0, temperature)
    }

    /// The best that a day's work could bring here. `catch` is how much more
    /// fish they get than from the shore.
    pub fn bounty(&self, region: usize, temperature: f32, catch: f32) -> f32 {
        self.forage_yield(region)
            .max(self.hunt_yield(region))
            .max(catch * self.fish_yield(region, temperature))
    }

    /// How well supplied a region is, for drawing. One is as rich as it gets.
    pub fn view(&self, region: usize) -> u8 {
        let total = self.plants[region] + self.game[region] * 0.5 + self.fish[region] * 0.5;
        to_unorm8(total / 1900.0)
    }

    pub(crate) fn visit(&mut self, fields: &mut impl Fields) {
        for store in [&mut self.plants, &mut self.game, &mut self.fish] {
            visit_f32s(store, fields);
        }
    }
}

/// The less there is, the longer it takes to find.
fn scarcity(amount: f32, half: f32) -> f32 {
    amount / (amount + half)
}
