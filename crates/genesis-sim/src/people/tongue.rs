//! What people speak.
//!
//! A tongue is ten everyday words and eleven sounds, 62 bits for each person.
//! Nobody designs a language. Children learn from both parents and now and then
//! get something wrong, people pick up what they hear, and that is all. Those
//! who talk with each other stay alike, and those who do not drift apart.

use genesis_core::Rng;
use genesis_core::random::Stream;

use crate::codec::Fields;

/// The words every people has. Their order is part of the page protocol.
pub const WORDS: usize = 10;
/// Sounds that may shift: k, t, d, g, s, n, l, r, v, a and e.
pub const SOUNDS: usize = 11;
/// Everything about a tongue that can change by itself.
pub const PARTS: usize = WORDS + SOUNDS;

/// Bits that hold the sounds. Two for each, then four for each word.
const SOUND_BITS: u32 = 2 * SOUNDS as u32;
const SOUND_MASK: u64 = (1 << SOUND_BITS) - 1;
/// The lowest bit of each sound, and of each word.
const EACH_SOUND: u64 = 0x5555_5555 & SOUND_MASK;
const EACH_WORD: u64 = 0x11_1111_1111;

/// How many of a child's words and sounds are new, on average.
const NOVELTIES: f32 = 0.7;
/// Chance to pick something up from one conversation.
const PICKS_UP: f32 = 0.05;
const CHILD_PICKS_UP: f32 = 0.2;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Tongue(pub u64);

/// What each sound may become. The first is how all peoples said it once.
const SHIFTS: [[&str; 4]; SOUNDS] = [
    ["k", "kh", "h", "g"],
    ["t", "d", "th", "ts"],
    ["d", "t", "z", "j"],
    ["g", "k", "gh", "y"],
    ["s", "sh", "z", "h"],
    ["n", "ny", "m", "l"],
    ["l", "r", "w", "y"],
    ["r", "l", "w", "z"],
    ["v", "b", "f", "w"],
    ["a", "o", "e", "u"],
    ["e", "i", "a", "o"],
];

impl Tongue {
    /// What a band speaks when it arrives. No two share a word.
    pub fn of_band(seed: u64, band: u32) -> Self {
        let chance = Stream::new(seed, "first-tongues");
        let words = (0..WORDS as u64).fold(0, |all, word| {
            let root = (chance.bits(word, 0) + 3 * u64::from(band)) % 16;
            all | root << (4 * word)
        });
        let sounds = chance.bits(u64::from(band), 1) & SOUND_MASK;
        Self(words << SOUND_BITS | sounds)
    }

    /// Which of sixteen roots stands for a word.
    pub fn root(self, word: usize) -> u32 {
        (self.0 >> (SOUND_BITS + 4 * word as u32)) as u32 & 15
    }

    /// How the sounds have shifted. This is all that names need.
    pub fn sounds(self) -> u32 {
        (self.0 & SOUND_MASK) as u32
    }

    /// The bits of one word or sound.
    fn part(part: usize) -> u64 {
        match part.checked_sub(SOUNDS) {
            Some(word) => 15 << (SOUND_BITS + 4 * word as u32),
            None => 3 << (2 * part),
        }
    }

    fn with_part(self, part: usize, of: Self) -> Self {
        let mask = Self::part(part);
        Self(self.0 & !mask | of.0 & mask)
    }

    /// The share of words and sounds that two tongues have in common.
    pub fn alike(self, other: Self) -> f32 {
        let differs = self.0 ^ other.0;
        let sounds = (differs | differs >> 1) & EACH_SOUND;
        let words = differs >> SOUND_BITS;
        let words = (words | words >> 1 | words >> 2 | words >> 3) & EACH_WORD;
        1.0 - (sounds.count_ones() + words.count_ones()) as f32 / PARTS as f32
    }

    /// What a child of two speakers grows up with.
    pub(super) fn learnt(mother: Self, father: Self, rng: &mut Rng) -> Self {
        let heard = rng.next_bits();
        let mut tongue = (0..PARTS)
            .filter(|part| heard >> part & 1 == 1)
            .fold(mother, |tongue, part| tongue.with_part(part, father));
        if rng.unit() < NOVELTIES {
            let luck = rng.next_bits();
            let part = (luck % PARTS as u64) as usize;
            let low = Self::part(part).trailing_zeros();
            let most = Self::part(part) >> low;
            // Another word altogether, or the next step of a shift.
            let step = if part < SOUNDS { 1 + 2 * (luck >> 32 & 1) } else { 1 + (luck >> 32) % 15 };
            let new = (((tongue.0 >> low) + step) & most) << low;
            tongue = tongue.with_part(part, Self(new));
        }
        tongue
    }

    /// Hears somebody speak, and may take over one thing they say.
    pub(super) fn hear(&mut self, other: Self, is_child: bool, rng: &mut Rng) {
        let chance = if is_child { CHILD_PICKS_UP } else { PICKS_UP };
        if *self != other && rng.unit() < chance {
            *self = self.with_part((rng.next_bits() % PARTS as u64) as usize, other);
        }
    }

    /// What most of a crowd say, word for word. Ties go to `before`.
    pub fn common(crowd: &[Self], before: Self) -> Self {
        (0..PARTS).fold(before, |common, part| {
            let low = Self::part(part).trailing_zeros();
            let mut votes = [0_u32; 16];
            crowd.iter().for_each(|one| votes[((one.0 & Self::part(part)) >> low) as usize] += 1);
            let old = (before.0 & Self::part(part)) >> low;
            let best = (0..16).fold(old, |best, form| {
                if votes[form as usize] > votes[best as usize] { form } else { best }
            });
            common.with_part(part, Self(best << low))
        })
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let mut halves = [self.0 as u32, (self.0 >> 32) as u32];
        halves.iter_mut().for_each(|half| f.number(half));
        self.0 = u64::from(halves[0]) | u64::from(halves[1]) << 32;
    }

    pub(crate) fn is_sound(self) -> bool {
        self.0 >> (SOUND_BITS + 4 * WORDS as u32) == 0
    }

    /// A direction and a strength that alike tongues share, for the map. Every
    /// word and sound pulls its own way, so a drifting tongue drifts slowly.
    pub fn tint(self) -> [f32; 2] {
        let compass = Stream::new(0, "tongue-colours");
        let mut tint = [0.0_f32; 2];
        for part in 0..PARTS {
            let form = (self.0 & Self::part(part)) >> Self::part(part).trailing_zeros();
            for (axis, pull) in tint.iter_mut().enumerate() {
                *pull += compass.unit((part * 2 + axis) as u64, form) * 2.0 - 1.0;
            }
        }
        tint.map(|pull| pull / 4.6)
    }
}

/// Says something with the sounds of a tongue. `text` is in small letters.
pub fn pronounce(text: &str, sounds: u32) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    let mut rest = text;
    while let Some(letter) = rest.chars().next() {
        // These two are sounds of their own.
        if let Some(pair) = ["sh", "th"].into_iter().find(|pair| rest.starts_with(pair)) {
            out.push_str(pair);
            rest = &rest[2..];
            continue;
        }
        let shift = SHIFTS.iter().position(|forms| forms[0].starts_with(letter));
        match shift {
            Some(sound) => out.push_str(SHIFTS[sound][(sounds >> (2 * sound) & 3) as usize]),
            None => out.push(letter),
        }
        rest = &rest[letter.len_utf8()..];
    }
    out
}

/// Speakers of tongues that they can follow each other in, largest first.
pub struct Language {
    /// How it is spoken where most speak it.
    pub tongue: Tongue,
    pub speakers: u32,
    /// Regions where most speak it.
    pub regions: Vec<usize>,
}

/// Those who share this much understand each other.
pub const UNDERSTOOD: f32 = 0.6;

/// Sorts places by what is spoken there. Where one language ends and the next
/// begins is a matter of taste in a chain of dialects, here as in the real
/// world. The largest place that nobody has claimed names the next language,
/// and takes all that understand it.
pub fn languages(speech: &[(usize, Tongue, u32)]) -> Vec<Language> {
    let mut order: Vec<_> = speech.to_vec();
    order.sort_by_key(|&(region, _, speakers)| (std::cmp::Reverse(speakers), region));
    let mut found: Vec<Language> = Vec::new();
    for (region, tongue, speakers) in order {
        let mut closest = (UNDERSTOOD, None);
        for (k, language) in found.iter().enumerate() {
            let alike = language.tongue.alike(tongue);
            if alike > closest.0 || (closest.1.is_none() && alike >= UNDERSTOOD) {
                closest = (alike, Some(k));
            }
        }
        match closest.1 {
            Some(k) => {
                found[k].speakers += speakers;
                found[k].regions.push(region);
            }
            None => found.push(Language { tongue, speakers, regions: vec![region] }),
        }
    }
    found.sort_by_key(|language| std::cmp::Reverse(language.speakers));
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bands_begin_with_nothing_to_say_to_each_other() {
        for seed in 0..20 {
            let tongues: Vec<_> = (0..8).map(|band| Tongue::of_band(seed, band)).collect();
            for (a, one) in tongues.iter().enumerate() {
                assert!(one.is_sound());
                assert_eq!(one.alike(*one), 1.0);
                for other in &tongues[..a] {
                    assert!((0..WORDS).all(|word| one.root(word) != other.root(word)));
                    assert!(one.alike(*other) < UNDERSTOOD);
                }
            }
        }
    }

    #[test]
    fn likeness_counts_words_and_sounds() {
        let one = Tongue::of_band(3, 0);
        let other = Tongue::of_band(3, 1);
        let mixed = (0..PARTS).filter(|part| part % 3 == 0);
        let mixed = mixed.fold(one, |tongue, part| tongue.with_part(part, other));
        let same =
            (0..PARTS).filter(|&part| one.0 & Tongue::part(part) == mixed.0 & Tongue::part(part));
        assert!((one.alike(mixed) - same.count() as f32 / PARTS as f32).abs() < 1e-6);
    }

    #[test]
    fn a_child_speaks_like_its_parents_but_for_one_thing() {
        let mut rng = Stream::new(1, "test").rng(0);
        let one = Tongue::of_band(1, 0);
        let mut new = 0;
        for _ in 0..1000 {
            let child = Tongue::learnt(one, one, &mut rng);
            assert!(child.is_sound());
            assert!(child.alike(one) > 1.0 - 1.5 / PARTS as f32);
            new += u32::from(child != one);
        }
        assert!((650..750).contains(&new), "{new}");
    }

    #[test]
    fn a_newcomer_comes_to_speak_like_the_others() {
        let mut rng = Stream::new(1, "test").rng(1);
        let (village, mut newcomer) = (Tongue::of_band(1, 0), Tongue::of_band(1, 1));
        let before = newcomer.alike(village);
        let years = |newcomer: &mut Tongue, rng: &mut Rng, years: u32| {
            (0..years * 360).for_each(|_| newcomer.hear(village, false, rng));
        };
        years(&mut newcomer, &mut rng, 1);
        assert!((before + 0.1..0.9).contains(&newcomer.alike(village)), "it takes a while");
        years(&mut newcomer, &mut rng, 25);
        assert_eq!(newcomer, village);
    }

    #[test]
    fn the_most_common_form_wins_and_ties_change_nothing() {
        let (a, b) = (Tongue::of_band(5, 0), Tongue::of_band(5, 1));
        assert_eq!(Tongue::common(&[a, b, b], a), b);
        assert_eq!(Tongue::common(&[a, b], a), a);
        assert_eq!(Tongue::common(&[], b), b);
    }

    #[test]
    fn groups_that_understand_each_other_share_a_language() {
        let (a, b) = (Tongue::of_band(5, 0), Tongue::of_band(5, 1));
        let dialect = (0..4).fold(a, |tongue, part| tongue.with_part(part * 5, b));
        let found = languages(&[(1, b, 10), (2, dialect, 20), (3, a, 30), (5, b, 15)]);
        let sizes: Vec<_> = found.iter().map(|one| (one.speakers, one.regions.len())).collect();
        assert_eq!(sizes, [(50, 2), (25, 2)]);
        assert_eq!(found[0].tongue, a);
    }

    #[test]
    fn sounds_shift_in_every_word_alike() {
        assert_eq!(pronounce("nakesh", 0), "nakesh");
        let k_to_h = 2;
        assert_eq!(pronounce("nakesh", k_to_h), "nahesh");
        assert_eq!(pronounce("keth", k_to_h), "heth");
        let a_to_o = 1 << (2 * 9);
        assert_eq!(pronounce("nakesh", k_to_h | a_to_o), "nohesh");
    }
}
