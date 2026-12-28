//! Names, worked out from ids so that even the long dead keep theirs.

use genesis_core::random::Stream;

use super::record::{Id, band_of};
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

/// Each band draws on its own small set of sounds, so its names sound related.
pub fn name(seed: u64, id: Id) -> String {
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
    let mut letters = text.chars();
    let first = letters.next().map(|c| c.to_ascii_uppercase());
    first.into_iter().chain(letters).collect()
}

/// What the people of a band call a settlement, after what they see there.
pub fn place_name(seed: u64, land: &Land, region: usize, band: u32) -> String {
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
    let namesake = name(seed, (region as u32) << 3 | band);
    let stem = namesake.trim_end_matches(['a', 'e', 'i', 'o', 'u', 'h']);
    let stem = if stem.len() < 2 { &namesake } else { stem };
    format!("{stem}{ending}")
}

/// What a founding band and its descendants are called.
pub fn band_name(seed: u64, band: u32) -> String {
    // No person has this id: it stands for the band itself.
    name(seed, u32::MAX << 3 | band)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_stable_readable_and_varied() {
        let names: Vec<String> = (1..400).map(|n| name(3, n * 8 + n % 5)).collect();
        assert_eq!(names[7], name(3, 8 * 8 + 3));
        assert!(names.iter().all(|n| (2..=9).contains(&n.len())), "{names:?}");
        let mut distinct = names.clone();
        distinct.sort();
        distinct.dedup();
        assert!(distinct.len() > 200, "only {} distinct", distinct.len());
    }
}
