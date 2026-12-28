//! Packs world fields into the layouts that the terrain shader reads.
//! Keep in step with `packages/renderer/src/terrain/shader.ts`.

use genesis_core::Grid;
use genesis_core::math::{to_f16_bits, to_unorm8, unlerp};
use genesis_sim::Simulation;
use genesis_worldgen::{Biome, World, hydrology};

pub fn terrain(world: &World) -> Vec<u16> {
    let water = Grid::from_fn(world.biome.width(), world.biome.height(), |x, y| {
        let biome = world.biome[y * world.biome.width() + x];
        biome == Biome::Ocean as u8 || biome == Biome::Lake as u8
    });
    let shore = hydrology::coast_distance(&water);
    (0..world.elevation.len())
        .flat_map(|i| {
            [
                to_f16_bits(world.elevation[i] / 1000.0),
                to_f16_bits(world.relief.slope_x[i] / 100.0),
                to_f16_bits(world.relief.slope_y[i] / 100.0),
                to_f16_bits(shore[i].clamp(-64.0, 64.0)),
            ]
        })
        .collect()
}

pub fn climate(world: &World) -> Vec<u8> {
    (0..world.elevation.len())
        .flat_map(|i| {
            [
                to_unorm8(unlerp(-40.0, 40.0, world.temperature[i])),
                to_unorm8(unlerp(0.0, 4500.0, world.rainfall[i]).sqrt()),
                to_unorm8(world.relief.sunlight[i]),
                to_unorm8(world.relief.exposure[i]),
            ]
        })
        .collect()
}

/// The same layout for part of the map, straight from the height of the ground.
/// Lakes and coasts are guesses that last until the brush is lifted.
pub fn patch(
    simulation: &Simulation,
    left: usize,
    top: usize,
    width: usize,
    height: usize,
) -> Vec<u16> {
    let (world, elevation) = (simulation.world(), simulation.elevation());
    let (left, top) = (left as i32, top as i32);
    let biome = |x: i32, y: i32| *world.biome.clamped(x, y);
    let is_water = |x: i32, y: i32| {
        let here = *elevation.clamped(x, y);
        let lake = biome(x, y) == Biome::Lake as u8 && here < *world.surface.clamped(x, y);
        here <= 0.0 || lake
    };
    let surface = |x: i32, y: i32| {
        let here = *elevation.clamped(x, y);
        if is_water(x, y) { world.surface.clamped(x, y).max(0.0) } else { here }
    };
    let water = Grid::from_fn(width, height, |x, y| is_water(left + x as i32, top + y as i32));
    let shore = hydrology::coast_distance(&water);
    (0..width * height)
        .flat_map(|i| {
            let (x, y) = (left + (i % width) as i32, top + (i / width) as i32);
            let east = (surface(x + 1, y) - surface(x - 1, y)) * 0.5;
            let south = (surface(x, y + 1) - surface(x, y - 1)) * 0.5;
            [
                to_f16_bits(elevation.clamped(x, y) / 1000.0),
                to_f16_bits(east / 100.0),
                to_f16_bits(south / 100.0),
                to_f16_bits(shore[i].clamp(-64.0, 64.0)),
            ]
        })
        .collect()
}
