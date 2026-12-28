//! Hashing for random streams and for fingerprinting simulation state.

/// Mixes a 64-bit value so that every input bit affects every output bit
/// (the SplitMix64 finaliser).
#[inline]
pub const fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// Combines two values into one. Order matters.
#[inline]
pub const fn combine(a: u64, b: u64) -> u64 {
    mix(a.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ b.wrapping_add(0x2545_f491_4f6c_dd1d))
}

/// Fingerprints simulation state, so that two runs can be compared exactly.
///
/// Floats are hashed by their bits: "nearly equal" worlds have diverged.
#[derive(Clone, Debug, Default)]
pub struct StateHasher(u64);

impl StateHasher {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn write_u64(&mut self, value: u64) {
        self.0 = combine(self.0, value);
    }

    pub fn write_bytes(&mut self, bytes: &[u8]) {
        self.write_u64(bytes.len() as u64);
        for chunk in bytes.chunks(8) {
            let mut word = [0; 8];
            word[..chunk.len()].copy_from_slice(chunk);
            self.write_u64(u64::from_le_bytes(word));
        }
    }

    pub fn write_f32s(&mut self, values: &[f32]) {
        self.write_u64(values.len() as u64);
        for pair in values.chunks(2) {
            let low = u64::from(pair[0].to_bits());
            let high = pair.get(1).map_or(0, |v| u64::from(v.to_bits()));
            self.write_u64(low | (high << 32));
        }
    }

    pub fn finish(&self) -> u64 {
        self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashing_is_sensitive_to_order_and_length() {
        let hash = |values: &[f32]| {
            let mut h = StateHasher::new();
            h.write_f32s(values);
            h.finish()
        };
        assert_ne!(hash(&[1.0, 2.0]), hash(&[2.0, 1.0]));
        assert_ne!(hash(&[1.0]), hash(&[1.0, 0.0]));
        assert_ne!(hash(&[0.0]), hash(&[-0.0]));
    }
}
