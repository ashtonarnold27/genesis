//! Discoveries: what they build on, and what they change.
//!
//! An idea belongs to the settlement where somebody had it. It reaches other
//! places the way prices do, on foot, with the people who travel between them.

use crate::people::record::Activity;

/// The order is part of the save format and the page protocol.
#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Idea {
    Pottery = 0,
    Irrigation = 1,
    Smelting = 2,
    Loom = 3,
    Plough = 4,
    Wheel = 5,
    Masonry = 6,
    Writing = 7,
    Medicine = 8,
    Coinage = 9,
    Boats = 10,
    Sails = 11,
}

pub const IDEAS: usize = 12;

impl Idea {
    pub const ALL: [Self; IDEAS] = [
        Self::Pottery,
        Self::Irrigation,
        Self::Smelting,
        Self::Loom,
        Self::Plough,
        Self::Wheel,
        Self::Masonry,
        Self::Writing,
        Self::Medicine,
        Self::Coinage,
        Self::Boats,
        Self::Sails,
    ];

    /// Ideas that have to be known first.
    const fn builds_on(self) -> Ideas {
        Ideas(match self {
            Self::Pottery | Self::Irrigation | Self::Smelting | Self::Loom | Self::Boats => 0,
            Self::Plough | Self::Wheel => 1 << Self::Smelting as u32,
            Self::Masonry | Self::Writing => 1 << Self::Pottery as u32,
            Self::Medicine => 1 << Self::Writing as u32,
            Self::Coinage => 1 << Self::Writing as u32 | 1 << Self::Smelting as u32,
            Self::Sails => 1 << Self::Boats as u32 | 1 << Self::Loom as u32,
        })
    }

    /// The work that can lead to it, and the chance in a day of that work.
    const fn source(self) -> (Activity, f32) {
        match self {
            Self::Pottery => (Activity::Build, 7.2e-5),
            Self::Irrigation => (Activity::Farm, 8.4e-7),
            Self::Smelting => (Activity::MakeTools, 7.2e-4),
            Self::Loom => (Activity::MakeCloth, 36.0e-6),
            Self::Plough => (Activity::Farm, 9.6e-7),
            Self::Wheel => (Activity::Trade, 18.0e-6),
            Self::Masonry => (Activity::Build, 7.2e-5),
            Self::Writing => (Activity::Trade, 12.0e-6),
            Self::Medicine => (Activity::Talk, 30.0e-6),
            Self::Coinage => (Activity::Trade, 15.0e-6),
            Self::Boats => (Activity::Fish, 2.0e-5),
            Self::Sails => (Activity::MakeCloth, 12.0e-5),
        }
    }
}

/// A set of ideas, one bit for each.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Ideas(pub u32);

impl Ideas {
    /// What people carry in their heads wherever they go. A boat can be built
    /// again on any beach, but a kiln belongs to a town.
    pub const OF_THE_SEA: Self = Self(1 << Idea::Boats as u32 | 1 << Idea::Sails as u32);

    pub const fn has(self, idea: Idea) -> bool {
        self.0 & 1 << idea as u32 != 0
    }

    pub fn add(&mut self, idea: Idea) {
        self.0 |= 1 << idea as u32;
    }

    pub fn iter(self) -> impl Iterator<Item = Idea> {
        Idea::ALL.into_iter().filter(move |&idea| self.has(idea))
    }

    pub fn count(self) -> usize {
        self.iter().count()
    }

    /// Whether everything that an idea builds on is here, but not the idea.
    pub fn is_ready_for(self, idea: Idea) -> bool {
        let needed = idea.builds_on().0;
        !self.has(idea) && self.0 & needed == needed
    }

    /// `yes` if an idea is known, and otherwise 1.
    pub fn times(self, idea: Idea, yes: f32) -> f32 {
        if self.has(idea) { yes } else { 1.0 }
    }

    /// An idea that comes to somebody at work today, if they are lucky.
    /// `luck` is an even roll from 0 to 1.
    pub fn strike(self, activity: Activity, curious: f32, luck: f32) -> Option<Idea> {
        let mut chance = 0.0;
        Idea::ALL.into_iter().find(|&idea| {
            let (work, odds) = idea.source();
            if work != activity || !self.is_ready_for(idea) {
                return false;
            }
            chance += odds * (0.3 + 1.4 * curious);
            luck < chance
        })
    }

    /// The first idea that a visitor knows and these people could take up.
    pub fn learn_from(self, visitor: Self) -> Option<Idea> {
        visitor.iter().find(|&idea| self.is_ready_for(idea))
    }

    /// Everything here that visitors know and these people could take up, and
    /// whatever that leads on to.
    pub fn learn_all(&mut self, told: Self) {
        while let Some(idea) = self.learn_from(told) {
            self.add(idea);
        }
    }

    pub(crate) fn is_sound(self) -> bool {
        self.0 < 1 << IDEAS
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ideas_build_on_each_other() {
        let mut known = Ideas::default();
        assert!(!known.is_ready_for(Idea::Coinage));
        assert_eq!(known.strike(Activity::Trade, 1.0, 0.0), None);
        for idea in [Idea::Pottery, Idea::Writing, Idea::Smelting] {
            assert!(known.is_ready_for(idea), "{idea:?}");
            known.add(idea);
        }
        assert!(known.is_ready_for(Idea::Coinage));
        assert_eq!(known.count(), 3);
    }

    #[test]
    fn every_idea_can_be_reached() {
        let mut known = Ideas::default();
        while let Some(idea) = known.learn_from(Ideas(u32::MAX)) {
            known.add(idea);
        }
        assert_eq!(known.count(), IDEAS);
        assert!(known.is_sound());
    }
}
