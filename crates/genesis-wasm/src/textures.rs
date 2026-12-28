//! Packs world fields into the layouts that the terrain shader reads.
//! Keep in step with `packages/renderer/src/terrain/shader.ts`.

use genesis_core::Grid;
use genesis_core::math::{to_f16_bits, to_unorm8, unlerp};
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
