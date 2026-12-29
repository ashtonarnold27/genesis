//! Tectonic plates: where land stands, and where the crust is squeezed.

use genesis_core::math::{bump, cos, length, lerp, sin, smoothstep};
use genesis_core::{Grid, Noise, Stream};

use crate::params::WorldParams;

/// How far from a plate boundary (in map heights) mountains reach.
const RANGE_REACH: f32 = 0.15;
/// Width of the transition between neighbouring kinds of crust.
const CRUST_BLEND: f32 = 0.2;

struct Plate {
    x: f32,
    y: f32,
    /// Subtracted from distances, so plates differ in size.
    size: f32,
    drift: (f32, f32),
    /// Buoyancy: positive carries continents, negative carries ocean floor.
    crust: f32,
}

pub struct Tectonics {
    pub plate: Grid<u8>,
    /// Unitless base height. Only its ordering and shape matter.
    pub base: Grid<f32>,
    /// Compression from `0.0` upwards, the source of mountains.
    pub uplift: Grid<f32>,
}

fn scatter_plates(params: &WorldParams, aspect: f32) -> Vec<Plate> {
    let mut rng = Stream::new(params.seed, "plates").rng(0);
    let mut plates: Vec<Plate> = Vec::with_capacity(params.plates);
    for index in 0..params.plates {
        // Keep the candidate furthest from existing plates: random, but spread out.
        let mut best = (0.0, 0.0, -1.0);
        for _ in 0..6 {
            let (x, y) = (rng.unit() * aspect, rng.unit());
            let gap = plates.iter().map(|p| length(p.x - x, p.y - y)).fold(f32::INFINITY, f32::min);
            if gap > best.2 {
                best = (x, y, gap);
            }
        }
        let angle = rng.range(0.0, std::f32::consts::TAU);
        let speed = rng.range(0.35, 1.0);
        // Alternating guarantees a mix; the jitter hides the pattern.
        let sign = if index % 2 == 0 { 1.0 } else { -1.0 };
        plates.push(Plate {
            x: best.0,
            y: best.1,
            size: rng.range(0.0, 0.14),
            drift: (cos(angle) * speed, sin(angle) * speed),
            crust: sign * rng.range(0.35, 1.0),
        });
    }
    plates
}

/// Computes plate layout on a grid of the given size.
pub fn simulate(params: &WorldParams, width: usize, height: usize) -> Tectonics {
    let aspect = params.width as f32 / params.height as f32;
    let plates = scatter_plates(params, aspect);
    let warp_x = Noise::new(params.seed, "plate-warp-x");
    let warp_y = Noise::new(params.seed, "plate-warp-y");
    let shape = Noise::new(params.seed, "continent-shape");
    let ridges = Noise::new(params.seed, "ridges");
    let coast = Noise::new(params.seed, "map-edge");
    let isles = Noise::new(params.seed, "isles");

    let mut plate = Grid::filled(width, height, 0_u8);
    let mut base = Grid::filled(width, height, 0.0);
    let mut uplift = Grid::filled(width, height, 0.0);
    let mut distance = vec![0.0_f32; plates.len()];

    for index in 0..base.len() {
        let (cx, cy) = base.position(index);
        let x = (cx as f32 + 0.5) / height as f32;
        let y = (cy as f32 + 0.5) / height as f32;
        let px = x + 0.11 * warp_x.fbm(x * 2.6, y * 2.6, 5);
        let py = y + 0.11 * warp_y.fbm(x * 2.6, y * 2.6, 5);

        let mut home = 0;
        for (i, p) in plates.iter().enumerate() {
            distance[i] = length(p.x - px, p.y - py) - p.size;
            if distance[i] < distance[home] {
                home = i;
            }
        }

        // Every nearby plate contributes with a weight that is equal on both
        // sides of a boundary, so nothing jumps where the nearest plate changes.
        let here = &plates[home];
        let (mut crust, mut crust_weight) = (here.crust, 1.0);
        let (mut squeeze, mut stretch) = (0.0, 0.0);
        for (i, other) in plates.iter().enumerate() {
            if i == home {
                continue;
            }
            let gap = distance[i] - distance[home];
            let blend = bump(gap, CRUST_BLEND);
            crust += other.crust * blend;
            crust_weight += blend;

            let near = bump(gap, RANGE_REACH);
            if near > 0.0 {
                let (dx, dy) = (other.x - here.x, other.y - here.y);
                let inverse = 1.0 / length(dx, dy).max(1e-6);
                let closing = ((here.drift.0 - other.drift.0) * dx
                    + (here.drift.1 - other.drift.1) * dy)
                    * inverse;
                if closing > 0.0 {
                    squeeze += closing * near;
                } else {
                    stretch -= closing * near;
                }
            }
        }
        let crust = crust / crust_weight;

        // Real ranges are broken into segments instead of being even walls.
        let broken = 0.35 + 0.95 * ridges.ridged(px * 3.4, py * 3.4, 4);
        let squeeze = (squeeze * broken).min(1.6);

        // Open sea surrounds the map. An ellipse, bent by strong noise, avoids
        // continents that follow the rectangular frame.
        let (ex, ey) = (2.0 * x / aspect - 1.0, 2.0 * y - 1.0);
        let reach = length(ex, ey) + 0.34 * coast.fbm(x * 2.3, y * 2.3, 4);
        let frame = (x.min(aspect - x)).min(y.min(1.0 - y));
        let frame = frame + 0.13 * coast.fbm(x * 4.7 + 17.0, y * 4.7, 4);
        let drop = smoothstep(0.62, 1.18, reach) * 1.15 + smoothstep(0.15, 0.01, frame) * 1.7;

        // Islands are the tops of many small rises. Continents give way to them.
        let broken_up = params.islands;
        let rises = if broken_up > 0.0 { isles.fbm(px * 5.2, py * 5.2, 4) } else { 0.0 };

        plate[index] = home as u8;
        base[index] = crust * 0.5 * (1.0 - 0.75 * broken_up)
            + 0.75 * (1.0 - 0.6 * broken_up) * shape.fbm(px * 2.1, py * 2.1, 5)
            + 1.5 * broken_up * rises
            + 0.3 * shape.fbm(x * 9.0 + 31.0, y * 9.0, 6)
            + 0.22 * squeeze
            - 0.16 * stretch
            - drop * (1.0 - 0.35 * broken_up);
        uplift[index] = squeeze * lerp(0.35, 1.0, smoothstep(-0.7, 0.3, crust));
    }
    Tectonics { plate, base, uplift }
}
