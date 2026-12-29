//! What a person can choose about a new world.

use genesis_core::StateHasher;

/// Distance covered by one cell, in kilometres.
pub const CELL_KM: f32 = 2.0;

/// The complete recipe for a world. Equal parameters give identical worlds.
#[derive(Clone, Debug, PartialEq)]
pub struct WorldParams {
    pub seed: u64,
    pub width: usize,
    pub height: usize,
    /// Number of tectonic plates. Few plates give broad continents.
    pub plates: usize,
    /// Share of the map above sea level.
    pub land_fraction: f32,
    /// Degrees Celsius added everywhere.
    pub warmth: f32,
    /// Multiplier on rainfall.
    pub rainfall: f32,
    /// Multiplier on mountain building.
    pub mountains: f32,
    /// How far the land is broken up, from 0 (continents) to 1 (islands).
    pub islands: f32,
}

impl WorldParams {
    pub fn new(seed: u64) -> Self {
        Self {
            seed,
            width: 1024,
            height: 640,
            plates: 13,
            land_fraction: 0.4,
            warmth: 0.0,
            rainfall: 1.0,
            mountains: 1.0,
            islands: 0.0,
        }
    }

    /// Forces every setting into the range the generator is tested for, so that
    /// a hand-edited save or link can never crash the engine.
    pub fn sanitised(mut self) -> Self {
        let finite = |v: f32, fallback: f32| if v.is_finite() { v } else { fallback };
        self.width = self.width.clamp(128, 2048) / 4 * 4;
        self.height = self.height.clamp(128, 2048) / 4 * 4;
        self.plates = self.plates.clamp(4, 32);
        self.land_fraction = finite(self.land_fraction, 0.4).clamp(0.1, 0.7);
        self.warmth = finite(self.warmth, 0.0).clamp(-12.0, 12.0);
        self.rainfall = finite(self.rainfall, 1.0).clamp(0.3, 2.0);
        self.mountains = finite(self.mountains, 1.0).clamp(0.2, 2.0);
        self.islands = finite(self.islands, 0.0).clamp(0.0, 1.0);
        self
    }

    pub fn hash_into(&self, hasher: &mut StateHasher) {
        hasher.write_u64(self.seed);
        hasher.write_u64(self.width as u64);
        hasher.write_u64(self.height as u64);
        hasher.write_u64(self.plates as u64);
        hasher.write_f32s(&[self.land_fraction, self.warmth, self.rainfall, self.mountains]);
        hasher.write_f32s(&[self.islands]);
    }
}
