//! Names, worked out from ids so that even the long dead keep theirs.

use genesis_core::random::Stream;

use super::record::{Id, band_of};
use super::tongue::{Tongue, pronounce};
use crate::Simulation;
use crate::land::Land;

const STARTS: [&str; 32] = [
    "a", "ba", "be", "da", "e", "fa", "fe", "ga", "ha", "i", "ja", "ka", "ke", "la", "le", "li",
    "ma", "me", "mi", "na", "ne", "no", "o", "ra", "ro", "sa", "se", "ta", "te", "u", "va", "ya",
];
const MIDDLES: [&str; 24] = [
    "ra", "li", "mo", "ne", "ri", "sha", "ta", "lo", "vi", "du", "na", "ke", "lu", "ma", "ro",
    "di", "se", "no", "ha", "ti", "ve", "ko", "mi", "za",
];
const ENDS: [&str; 24] = [
    "n", "ra", "th", "la", "s", "ren", "na", "l", "sh", "ri", "m", "do", "ya", "k", "lin", "va",
    "r", "sa", "mir", "ne", "d", "to", "wen", "ki",
];

/// Each band draws on its own small set of syllables, so its names sound
/// related. `sounds` is how those who gave the name spoke.
fn name(seed: u64, id: Id, sounds: u32) -> String {
    let taste = Stream::new(seed, "name-sounds");
    let pick = Stream::new(seed, "names").rng(u64::from(id));
    let band = u64::from(band_of(id));
    let mut pick = pick;
    let mut sound = |kind: u64, all: &'static [&'static str]| {
        let favourite = pick.next_bits() % 9;
        all[(taste.bits(band * 4 + kind, favourite) % all.len() as u64) as usize]
    };
    let start = sound(0, &STARTS);
    let middle = sound(1, &MIDDLES);
    let end = sound(2, &ENDS);
    let short = pick.next_bits().is_multiple_of(3);
    let text = if short { format!("{start}{end}") } else { format!("{start}{middle}{end}") };
    let text = pronounce(&text, sounds);
    let mut letters = text.chars();
    let first = letters.next().map(|c| c.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

/// What the people of a band call a settlement, after what they see there.
fn place_name(seed: u64, land: &Land, region: usize, band: u32, sounds: u32) -> String {
    let pick = Stream::new(seed, "place-names");
    let there = &land.regions[region];
    let endings: [&str; 4] = if there.fresh_water {
        ["ford", "wick", "mere", "brook"]
    } else if there.fish > 0.0 {
        ["haven", "strand", "ness", "mouth"]
    } else if there.wood > 0.7 {
        ["holt", "wood", "den", "grove"]
    } else {
        ["stead", "field", "ham", "combe"]
    };
    let ending = endings[(pick.bits(region as u64, 0) % 4) as usize];
    // Borrowing a person's name gives it the sounds of their people.
    let namesake = name(seed, (region as u32) << 3 | band, sounds);
    let stem = namesake.trim_end_matches(['a', 'e', 'i', 'o', 'u', 'h']);
    let stem = if stem.len() < 2 { &namesake } else { stem };
    // Two of the same letter in a row are hard to say.
    let stem = stem.strip_suffix(&ending[..1]).unwrap_or(stem);
    format!("{stem}{ending}")
}

/// The root of a word before any sound shifted. Nobody ever spoke like this.
fn root(seed: u64, word: usize, root: u32) -> String {
    let pick = Stream::new(seed, "roots").bits(word as u64, u64::from(root));
    let part = |all: &[&'static str], shift: u32| all[(pick >> shift) as usize % all.len()];
    let (start, middle, end) = (part(&STARTS, 0), part(&MIDDLES, 16), part(&ENDS, 32));
    if pick >> 60 & 1 == 0 { format!("{start}{end}") } else { format!("{start}{middle}{end}") }
}

impl Simulation {
    /// How one of the [`WORDS`](super::tongue::WORDS) is said in a tongue.
    pub fn word(&self, tongue: Tongue, word: usize) -> String {
        pronounce(&root(self.world().params.seed, word, tongue.root(word)), tongue.sounds())
    }

    /// The name of anybody who was ever born, as their parents said it.
    pub fn name(&self, id: Id) -> String {
        let birth = self.people().lineage.of(id);
        name(self.world().params.seed, id, birth.map_or(0, |birth| birth.sounds()))
    }

    /// What a place is called by those who live there now. `band` is the one
    /// that founded it.
    pub fn place_name(&self, region: usize, band: u32) -> String {
        self.place_name_in(region, band, self.works().sites[region].tongue.sounds())
    }

    /// The same in the mouth of somebody else.
    pub fn place_name_in(&self, region: usize, band: u32, sounds: u32) -> String {
        // A river that somebody moved does not rename the places beside it.
        place_name(self.world().params.seed, self.first_land(), region, band, sounds)
    }

    /// What a founding band and its descendants are called.
    pub fn band_name(&self, band: u32) -> String {
        // No person has this id: it stands for the band itself.
        name(self.world().params.seed, u32::MAX << 3 | band, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_stable_readable_and_varied() {
        let names: Vec<String> = (1..400).map(|n| name(3, n * 8 + n % 5, 0)).collect();
        assert_eq!(names[7], name(3, 8 * 8 + 3, 0));
        assert!(names.iter().all(|n| (2..=9).contains(&n.len())), "{names:?}");
        let mut distinct = names.clone();
        distinct.sort();
        distinct.dedup();
        assert!(distinct.len() > 200, "only {} distinct", distinct.len());
    }
}
