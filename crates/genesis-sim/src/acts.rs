//! What somebody can do to a world from outside, apart from its climate.
//!
//! An act is recorded as it was asked for, and its consequences are left to the
//! simulation. That keeps the log small and lets a replay repeat it exactly.

use genesis_worldgen::{Brush, Dab};

/// The numbering is part of the save format and the page protocol. Zero stands
/// for a change of climate there. Keep in step with `DEEDS` in
/// `packages/protocol/src/index.ts`.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Deed {
    // Changes to the land, which stay.
    Raise = 1,
    Lower = 2,
    Smooth = 3,
    Moisten = 4,
    Parch = 5,
    // Weather that passes.
    Rains = 6,
    Drought = 7,
    Frost = 8,
    // Disasters.
    Fire = 9,
    Plague = 10,
    Quake = 11,
    Eruption = 12,
    Meteor = 13,
    // Gifts.
    Bounty = 14,
    Arrival = 15,
}

impl Deed {
    pub const ALL: [Self; 15] = [
        Self::Raise,
        Self::Lower,
        Self::Smooth,
        Self::Moisten,
        Self::Parch,
        Self::Rains,
        Self::Drought,
        Self::Frost,
        Self::Fire,
        Self::Plague,
        Self::Quake,
        Self::Eruption,
        Self::Meteor,
        Self::Bounty,
        Self::Arrival,
    ];

    pub fn from_code(code: u32) -> Option<Self> {
        Self::ALL.get((code as usize).checked_sub(1)?).copied()
    }

    /// Whether this only paints on the land. Such acts come by the dozen.
    pub fn is_brush(self) -> bool {
        self as u8 <= Self::Parch as u8
    }

    /// The mark that this leaves on the land itself, if any.
    fn brush(self) -> Option<Brush> {
        Some(match self {
            Self::Raise => Brush::Raise,
            Self::Lower => Brush::Lower,
            Self::Smooth => Brush::Smooth,
            Self::Moisten => Brush::Moisten,
            Self::Parch => Brush::Parch,
            Self::Eruption => Brush::Cone,
            Self::Meteor => Brush::Crater,
            _ => return None,
        })
    }
}

/// Something done at a place. Lengths are in cells.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Act {
    pub deed: Deed,
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    /// From 0 to 1.
    pub strength: f32,
}

impl Act {
    /// Forces every number into the range that the rules are made for.
    pub(crate) fn sanitised(mut self, width: usize, height: usize) -> Self {
        let within = |v: f32, low: f32, high: f32| {
            if v.is_finite() { v.clamp(low, high) } else { low }
        };
        self.x = within(self.x, 0.0, width as f32 - 0.01);
        self.y = within(self.y, 0.0, height as f32 - 0.01);
        self.radius = within(self.radius, 2.0, 80.0);
        self.strength = within(self.strength, 0.05, 1.0);
        self
    }

    /// How the land itself changes, if it does.
    pub fn dab(&self) -> Option<Dab> {
        let Self { deed, x, y, radius, strength } = *self;
        // The mountain and the hole are smaller than the harm around them.
        let radius = match deed {
            Deed::Eruption => radius * 0.6,
            Deed::Meteor => radius * 0.45,
            _ => radius,
        };
        deed.brush().map(|brush| Dab { brush, x, y, radius, strength })
    }
}

/// What an act did at once. Hunger and sickness may follow.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Toll {
    pub dead: u32,
    pub homes: f32,
    /// People it reached: the first to fall ill, or those who arrived.
    pub touched: u32,
}
