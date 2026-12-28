//! Properties that must hold for every world, whatever its seed.

use genesis_worldgen::hydrology::NO_RECEIVER;
use genesis_worldgen::{Biome, Generator, World, WorldParams};
use proptest::prelude::*;

fn small(seed: u64) -> WorldParams {
    WorldParams { width: 256, height: 160, ..WorldParams::new(seed) }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 24, failure_persistence: None, ..Default::default() })]

    #[test]
    fn every_river_runs_downhill_to_the_sea(seed: u64) {
        let world = World::generate(small(seed));
        for start in 0..world.elevation.len() {
            let next = world.receiver[start];
            if next != NO_RECEIVER {
                prop_assert!(world.surface[next as usize] <= world.surface[start]);
            }
        }
        for start in (0..world.elevation.len()).step_by(97) {
            let path = world.downstream(start);
            prop_assert!(path.len() < world.elevation.len(), "water runs in a circle");
            let end = *path.last().unwrap() as usize;
            let reaches_sea = world.biome[end] == Biome::Ocean as u8;
            prop_assert!(reaches_sea || world.elevation.is_border(end));
        }
    }

    #[test]
    fn rivers_never_shrink_downstream(seed: u64) {
        let world = World::generate(small(seed));
        for i in 0..world.discharge.len() {
            let next = world.receiver[i];
            if next != NO_RECEIVER {
                prop_assert!(world.discharge[next as usize] >= world.discharge[i]);
            }
        }
    }

    #[test]
    fn worlds_are_habitable_and_finite(seed: u64, land in 0.2_f32..0.6, warmth in -8.0_f32..8.0) {
        let world = World::generate(WorldParams { land_fraction: land, warmth, ..small(seed) });
        let cells = world.elevation.len() as f32;
        let dry = world.biome.data().iter().filter(|&&b| b != 0).count() as f32 / cells;
        prop_assert!((dry - land).abs() < 0.08, "asked for {land} land, got {dry}");
        for field in [&world.elevation, &world.temperature, &world.rainfall, &world.discharge] {
            prop_assert!(field.data().iter().all(|v| v.is_finite()));
        }
        let peak = world.elevation.data().iter().copied().fold(0.0, f32::max);
        prop_assert!((300.0..12_000.0).contains(&peak), "highest peak is {peak} m");
    }

    #[test]
    fn extreme_settings_never_panic(
        seed: u64, plates in 0_usize..500, land: f32, warmth: f32, rain: f32, mountains: f32,
    ) {
        World::generate(WorldParams {
            width: 130, height: 131, plates,
            land_fraction: land, warmth, rainfall: rain, mountains, ..WorldParams::new(seed)
        });
    }
}

#[test]
fn equal_settings_give_equal_worlds() {
    assert_eq!(World::generate(small(5)).hash(), World::generate(small(5)).hash());
    assert_ne!(World::generate(small(5)).hash(), World::generate(small(6)).hash());
}

#[test]
fn progress_only_moves_forward() {
    let mut generator = Generator::new(small(1));
    let mut last = 0.0;
    while generator.advance().is_none() {
        assert!(generator.progress() >= last);
        last = generator.progress();
    }
    assert!(last > 0.9);
}

/// Mountains facing the wind must be wetter than the land behind them.
#[test]
fn mountains_cast_rain_shadows() {
    use genesis_core::Grid;
    use genesis_worldgen::climate;

    // Land with a north-south ridge in the westerly wind belt, sea to the west.
    let (width, height) = (256, 160);
    let elevation = Grid::from_fn(width, height, |x, _| {
        let ridge = 2600.0 * (1.0 - ((x as f32 - 130.0) / 14.0).abs()).max(0.0);
        if x < 60 { -500.0 } else { 80.0 + ridge }
    });
    let rain = climate::rainfall(&WorldParams::new(1), &elevation);
    // Rows around 45 degrees north, averaged to smooth out local winds.
    let average = |x: usize| (35..55).map(|y| rain[y * width + x]).sum::<f32>() / 20.0;
    let (windward, leeward) = (average(118), average(152));
    assert!(windward > 1.8 * leeward, "windward {windward} mm, leeward {leeward} mm");
}
