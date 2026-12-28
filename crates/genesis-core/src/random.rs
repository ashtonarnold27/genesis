//! Randomness addressed by purpose, place and time.
//!
//! A shared random generator couples every system to every other: one extra draw
//! in the weather would change who marries whom. Genesis asks for values by
//! *name* instead. A [`Stream`] is a purpose, and a value depends only on the
//! seed, that purpose and the coordinates asked for.

use crate::hash::{combine, mix};

/// A named source of random values, addressed by coordinates.
#[derive(Clone, Copy, Debug)]
pub struct Stream(u64);

impl Stream {
    pub fn new(seed: u64, purpose: &str) -> Self {
        Self(combine(seed, hash_text(purpose)))
    }

    #[inline]
    pub fn bits(self, a: u64, b: u64) -> u64 {
        combine(combine(self.0, a), b)
    }

    /// A value in `0.0..1.0`.
    #[inline]
    pub fn unit(self, a: u64, b: u64) -> f32 {
        unit_from_bits(self.bits(a, b))
    }

    /// A sequential generator for loops that need an open-ended supply.
    pub fn rng(self, index: u64) -> Rng {
        Rng(self.bits(index, 0x5eed))
    }
}

/// A small sequential generator (SplitMix64), local to one task.
#[derive(Clone, Debug)]
pub struct Rng(u64);

impl Rng {
    #[inline]
    pub fn next_bits(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        mix(self.0)
    }

    #[inline]
    pub fn unit(&mut self) -> f32 {
        unit_from_bits(self.next_bits())
    }

    #[inline]
    pub fn range(&mut self, low: f32, high: f32) -> f32 {
        low + (high - low) * self.unit()
    }
}

/// Turns any text a person types into a seed.
pub fn seed_from_text(text: &str) -> u64 {
    hash_text(text.trim())
}

#[inline]
fn unit_from_bits(bits: u64) -> f32 {
    // The top 24 bits fill an f32 mantissa exactly, so 1.0 is never returned.
    (bits >> 40) as f32 * (1.0 / 16_777_216.0)
}

fn hash_text(text: &str) -> u64 {
    // FNV-1a, then mixed because FNV's high bits are weak on short input.
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    for byte in text.bytes() {
        h = (h ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
    }
    mix(h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streams_are_independent_of_each_other() {
        let weather = Stream::new(7, "weather");
        let plates = Stream::new(7, "plates");
        assert_ne!(weather.bits(1, 2), plates.bits(1, 2));
        assert_eq!(weather.bits(1, 2), Stream::new(7, "weather").bits(1, 2));
    }

    #[test]
    fn values_are_uniform_enough() {
        let stream = Stream::new(1, "test");
        let mut buckets = [0_u32; 10];
        for i in 0..100_000 {
            let v = stream.unit(i, 0);
            assert!((0.0..1.0).contains(&v));
            buckets[(v * 10.0) as usize] += 1;
        }
        for count in buckets {
            assert!((9_600..=10_400).contains(&count), "bucket held {count}");
        }
    }

    #[test]
    fn seed_text_ignores_surrounding_space() {
        assert_eq!(seed_from_text(" ember-coast "), seed_from_text("ember-coast"));
        assert_ne!(seed_from_text("a"), seed_from_text("b"));
    }
}
