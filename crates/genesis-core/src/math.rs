//! Floating-point helpers with reproducible results.
//!
//! The standard library's transcendental functions may differ between platforms
//! and Rust versions. These wrappers use the pure-Rust `libm` implementation on
//! every target. `sqrt` and basic arithmetic are exactly specified by IEEE 754,
//! so the standard versions are safe.

#[inline]
pub fn sin(x: f32) -> f32 {
    libm::sinf(x)
}

#[inline]
pub fn cos(x: f32) -> f32 {
    libm::cosf(x)
}

#[inline]
pub fn exp(x: f32) -> f32 {
    libm::expf(x)
}

#[inline]
pub fn ln(x: f32) -> f32 {
    libm::logf(x)
}

#[inline]
pub fn powf(x: f32, y: f32) -> f32 {
    libm::powf(x, y)
}

#[inline]
pub fn length(x: f32, y: f32) -> f32 {
    (x * x + y * y).sqrt()
}

#[inline]
pub fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Position of `x` between `a` and `b`, clamped to `0..=1`.
#[inline]
pub fn unlerp(a: f32, b: f32, x: f32) -> f32 {
    ((x - a) / (b - a)).clamp(0.0, 1.0)
}

/// Smooth transition from 0 at `a` to 1 at `b`. Works with `a > b` too.
#[inline]
pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = unlerp(a, b, x);
    t * t * (3.0 - 2.0 * t)
}

/// A bell-shaped falloff: 1 at zero, exactly 0 beyond `radius`.
///
/// Used instead of a Gaussian because it needs no `exp` and has finite reach.
#[inline]
pub fn bump(distance: f32, radius: f32) -> f32 {
    let t = distance / radius;
    let k = (1.0 - t * t).max(0.0);
    k * k
}

/// Quantises `0..=1` to a byte.
#[inline]
pub fn to_unorm8(x: f32) -> u8 {
    (x.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

/// Converts to IEEE 754 half precision, rounding to nearest. Used to upload
/// terrain textures that GPUs can filter without extensions.
pub fn to_f16_bits(x: f32) -> u16 {
    let bits = x.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let magnitude = bits & 0x7fff_ffff;
    if magnitude >= 0x4780_0000 {
        return sign | 0x7bff; // Clamp overflow to the largest finite value.
    }
    if magnitude < 0x3880_0000 {
        // Subnormal range: scale so the integer part holds the mantissa.
        let scaled = f32::from_bits(magnitude) * 16_777_216.0;
        return sign | (scaled + 0.5) as u16;
    }
    let rounded = magnitude - 0x3800_0000 + 0x0000_1000;
    (sign | (rounded >> 13) as u16).min(sign | 0x7bff)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from_f16_bits(h: u16) -> f32 {
        let sign = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
        let exponent = u32::from(h >> 10) & 0x1f;
        let mantissa = f32::from(h & 0x3ff);
        if exponent == 0 {
            sign * mantissa / 16_777_216.0
        } else {
            sign * f32::from_bits((exponent + 112) << 23) * (1.0 + mantissa / 1024.0)
        }
    }

    #[test]
    fn half_floats_round_trip() {
        for x in [0.0, 1.0, -1.0, 0.5, 3.75, -8.848, 0.000_1, 65504.0, 0.333_3] {
            let back = from_f16_bits(to_f16_bits(x));
            assert!((back - x).abs() <= x.abs() * 0.0005 + 1e-7, "{x} became {back}");
        }
        assert_eq!(from_f16_bits(to_f16_bits(1e9)), 65504.0);
    }

    #[test]
    fn smoothstep_works_in_both_directions() {
        assert_eq!(smoothstep(0.0, 1.0, -1.0), 0.0);
        assert_eq!(smoothstep(0.0, 1.0, 2.0), 1.0);
        assert_eq!(smoothstep(1.0, 0.0, 0.0), 1.0);
    }

    #[test]
    fn bump_has_finite_reach() {
        assert_eq!(bump(0.0, 4.0), 1.0);
        assert_eq!(bump(4.0, 4.0), 0.0);
        assert_eq!(bump(9.0, 4.0), 0.0);
    }
}
