//! What a town builds for everybody: stores, halls, wells, temples and walls.
//!
//! Nobody orders these. They are one more thing that somebody with time on
//! their hands may see a use for, and the use grows with the town. Each of them
//! eases something that holds towns back, which is how a few outgrow the rest.

use genesis_core::math::smoothstep;

use crate::ideas::Idea;
use crate::works::Site;

/// The order is part of the save format and the page protocol.
#[repr(usize)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Civic {
    /// Keeps food dry.
    Granary = 0,
    /// Makes room for more goods, and brings traders from further away.
    Market = 1,
    /// Clean water, which keeps sickness down.
    Wells = 2,
    /// Company, and a reason to stay together.
    Temple = 3,
    /// Makes a town hard to take.
    Walls = 4,
}

pub const CIVICS: usize = 5;

impl Civic {
    pub const ALL: [Self; CIVICS] =
        [Self::Granary, Self::Market, Self::Wells, Self::Temple, Self::Walls];

    /// Days of work that it takes.
    const fn toil(self) -> f32 {
        [500.0, 700.0, 400.0, 1600.0, 2400.0][self as usize]
    }

    /// How many people it takes before anyone thinks of it, and before nobody
    /// can imagine the town without it.
    const fn calls_for(self) -> (f32, f32) {
        [(25.0, 90.0), (45.0, 130.0), (55.0, 150.0), (80.0, 240.0), (90.0, 300.0)][self as usize]
    }
}

impl Site {
    /// Whether something is finished and in use.
    pub fn has(&self, civic: Civic) -> bool {
        self.civics[civic as usize] >= 1.0
    }

    /// `yes` if something is in use, and otherwise 1.
    pub fn with(&self, civic: Civic, yes: f32) -> f32 {
        if self.has(civic) { yes } else { 1.0 }
    }

    /// What these people miss most, and how much, from 0 to 1.
    pub fn missing(&self, people: f32) -> Option<(Civic, f32)> {
        if !self.is_settlement() {
            return None;
        }
        let need = |civic: Civic| {
            let (few, many) = civic.calls_for();
            let begun = if self.civics[civic as usize] > 0.0 { 0.1 } else { 0.0 };
            let call = smoothstep(few, many, people);
            if self.has(civic) || call == 0.0 { 0.0 } else { call + begun }
        };
        Civic::ALL
            .into_iter()
            .map(|civic| (civic, need(civic)))
            .filter(|&(_, need)| need > 0.0)
            .reduce(|a, b| if b.1 > a.1 { b } else { a })
            .map(|(civic, need)| (civic, need.min(1.0)))
    }

    /// Does a day of work on something. Returns true if that finishes it.
    pub fn raise(&mut self, civic: Civic, skill: f32, wood: f32) -> bool {
        let wood = self.use_timber(wood);
        let pace = skill * (0.55 + 0.45 * wood) * self.ideas.times(Idea::Masonry, 1.6);
        let before = self.civics[civic as usize];
        let now = (before + pace / civic.toil()).min(1.0);
        self.civics[civic as usize] = now;
        before < 1.0 && now >= 1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn town() -> Site {
        Site { founded: 1, founder: 9, homes: 30.0, ..Site::default() }
    }

    #[test]
    fn a_hamlet_wants_nothing_and_a_town_wants_much() {
        assert_eq!(town().missing(15.0), None);
        assert_eq!(Site::default().missing(300.0), None);
        let (first, _) = town().missing(60.0).unwrap();
        assert_eq!(first, Civic::Granary);
        let done = Site { civics: [1.0; CIVICS], ..town() };
        assert_eq!(done.missing(900.0), None);
    }

    #[test]
    fn work_adds_up_to_a_building() {
        let mut site = town();
        let mut days = 0;
        while !site.raise(Civic::Wells, 1.0, 1.0) {
            days += 1;
            assert!(!site.has(Civic::Wells) && days < 1000);
        }
        assert!(site.has(Civic::Wells) && (300..500).contains(&days));
        // Finishing it again is no news.
        assert!(!site.raise(Civic::Wells, 1.0, 1.0));
    }
}
