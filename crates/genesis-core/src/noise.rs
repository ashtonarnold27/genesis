//! Gradient noise with no lookup tables, so any number of independent fields can
//! exist without setup cost.

use crate::random::Stream;

/// One independent noise field.
#[derive(Clone, Copy, Debug)]
pub struct Noise(u32);

/// Eight evenly spread directions. Unnormalised diagonals would bias the
/// result towards 45 degrees, so they are scaled to unit length.
const DIAGONAL: f32 = std::f32::consts::FRAC_1_SQRT_2;
const GRADIENTS: [(f32, f32); 8] = [
    (1.0, 0.0),
    (DIAGONAL, DIAGONAL),
    (0.0, 1.0),
    (-DIAGONAL, DIAGONAL),
    (-1.0, 0.0),
    (-DIAGONAL, -DIAGONAL),
    (0.0, -1.0),
    (DIAGONAL, -DIAGONAL),
];

impl Noise {
    pub fn new(seed: u64, purpose: &str) -> Self {
        Self(Stream::new(seed, purpose).bits(0, 0) as u32)
    }

    #[inline]
    fn corner(self, ix: i32, iy: i32, fx: f32, fy: f32) -> f32 {
        // A 32-bit hash: this runs tens of millions of times per world.
        let mut h =
            self.0 ^ (ix as u32).wrapping_mul(0x9e37_79b1) ^ (iy as u32).wrapping_mul(0x85eb_ca77);
        h = (h ^ (h >> 15)).wrapping_mul(0x2c1b_3c6d);
        h = (h ^ (h >> 12)).wrapping_mul(0x297a_2d39);
        let (gx, gy) = GRADIENTS[(h >> 29) as usize];
        gx * fx + gy * fy
    }

    /// Smooth noise, roughly in `-1.0..=1.0`, with features about 1 unit wide.
    #[inline]
    pub fn sample(self, x: f32, y: f32) -> f32 {
        let (x0, y0) = (x.floor(), y.floor());
        let (ix, iy) = (x0 as i32, y0 as i32);
        let (fx, fy) = (x - x0, y - y0);
        let u = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
        let v = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
        let a = self.corner(ix, iy, fx, fy);
        let b = self.corner(ix + 1, iy, fx - 1.0, fy);
        let c = self.corner(ix, iy + 1, fx, fy - 1.0);
        let d = self.corner(ix + 1, iy + 1, fx - 1.0, fy - 1.0);
        let top = a + (b - a) * u;
        let bottom = c + (d - c) * u;
        (top + (bottom - top) * v) * 1.5
    }

    /// Layered noise: each octave doubles the detail at half the strength.
    pub fn fbm(self, mut x: f32, mut y: f32, octaves: u32) -> f32 {
        let (mut sum, mut amplitude, mut total) = (0.0, 1.0, 0.0);
        for octave in 0..octaves {
            sum += Self(self.0.wrapping_add(octave)).sample(x, y) * amplitude;
            total += amplitude;
            amplitude *= 0.5;
            // Rotate between octaves to hide the grid.
            (x, y) = (1.6 * x + 1.2 * y, -1.2 * x + 1.6 * y);
        }
        sum / total
    }

    /// Layered noise folded into sharp crests, in `0.0..=1.0`.
    pub fn ridged(self, mut x: f32, mut y: f32, octaves: u32) -> f32 {
        let (mut sum, mut amplitude, mut total, mut weight) = (0.0, 1.0, 0.0, 1.0_f32);
        for octave in 0..octaves {
            let n = 1.0 - Self(self.0.wrapping_add(octave)).sample(x, y).abs().min(1.0);
            let ridge = n * n * weight;
            sum += ridge * amplitude;
            total += amplitude;
            weight = (ridge * 1.6).clamp(0.0, 1.0);
            amplitude *= 0.5;
            (x, y) = (1.6 * x + 1.2 * y, -1.2 * x + 1.6 * y);
        }
        sum / total
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noise_is_bounded_and_centred() {
        let noise = Noise::new(3, "test");
        let mut sum = 0.0;
        for i in 0..200 {
            for j in 0..200 {
                let v = noise.fbm(i as f32 * 0.13, j as f32 * 0.17, 5);
                assert!(v.abs() <= 1.2);
                sum += v;
            }
        }
        assert!((sum / 40_000.0).abs() < 0.05);
    }

    #[test]
    fn noise_is_continuous_across_cell_edges() {
        let noise = Noise::new(9, "test");
        for i in -20..20 {
            let edge = i as f32;
            let step = noise.sample(edge - 1e-4, 0.37) - noise.sample(edge + 1e-4, 0.37);
            assert!(step.abs() < 1e-2);
        }
    }
}
