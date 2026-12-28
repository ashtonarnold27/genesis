//! The guarantees that saves, replay and branching timelines rest on.

use std::sync::LazyLock;

use genesis_sim::calendar::DAYS_PER_YEAR;
use genesis_sim::{Command, Simulation, SnapshotError};
use genesis_worldgen::{World, WorldParams};
use proptest::prelude::*;

static WORLD: LazyLock<World> = LazyLock::new(|| {
    World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) })
});

fn climate(warmth: f32, rainfall: f32) -> Command {
    Command::SetClimate { warmth, rainfall }
}

/// Snow summed over the map after a number of years, sampled in midwinter.
fn winter_snow(warmth: f32) -> f32 {
    let mut simulation = Simulation::new(&WORLD);
    simulation.apply(climate(warmth, 1.0));
    simulation.advance(DAYS_PER_YEAR * 4 - 60);
    simulation.environment().snow().data().iter().sum()
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 32, failure_persistence: None, ..Default::default() })]

    #[test]
    fn restoring_a_snapshot_does_not_change_the_future(
        before in 0_u64..500, after in 0_u64..500, warmth in -9.0_f32..9.0,
    ) {
        let mut original = Simulation::new(&WORLD);
        original.apply(climate(warmth, 1.2));
        original.advance(before);
        let mut restored = Simulation::restore(&WORLD, &original.snapshot()).unwrap();
        original.advance(after);
        restored.advance(after);
        prop_assert_eq!(original.hash(), restored.hash());
        prop_assert_eq!(original.log(), restored.log());
    }

    #[test]
    fn replaying_the_log_rebuilds_the_same_history(
        moves in prop::collection::vec((0_u64..200, -9.0_f32..9.0, 0.0_f32..2.5), 0..6),
        tail in 0_u64..200,
    ) {
        let mut original = Simulation::new(&WORLD);
        for (days, warmth, rainfall) in moves {
            original.advance(days);
            original.apply(climate(warmth, rainfall));
        }
        original.advance(tail);
        let replayed = Simulation::replay(&WORLD, original.log(), original.tick());
        prop_assert_eq!(original.hash(), replayed.hash());
    }

    #[test]
    fn damaged_snapshots_are_refused(cut in 0_usize..400, flip in 0_usize..60) {
        let bytes = Simulation::new(&WORLD).snapshot();
        prop_assert_eq!(
            Simulation::restore(&WORLD, &bytes[..cut]).err(),
            Some(SnapshotError::Damaged)
        );
        let mut altered = bytes;
        altered[flip] ^= 0xff;
        // Any outcome is fine except a panic.
        let _ = Simulation::restore(&WORLD, &altered);
    }
}

#[test]
fn a_snapshot_only_fits_its_own_world() {
    let other = World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(12) });
    let bytes = Simulation::new(&WORLD).snapshot();
    assert_eq!(Simulation::restore(&other, &bytes).err(), Some(SnapshotError::WrongWorld));
}

#[test]
fn seasons_come_and_go() {
    let mut simulation = Simulation::new(&WORLD);
    let total = |s: &Simulation| s.environment().snow().data().iter().sum::<f32>();
    simulation.advance(DAYS_PER_YEAR - 45);
    let winter = total(&simulation);
    simulation.advance(DAYS_PER_YEAR / 2);
    let summer = total(&simulation);
    assert!(winter > summer * 1.2, "winter {winter}, summer {summer}");
}

#[test]
fn a_warmer_climate_leaves_less_snow() {
    assert!(winter_snow(6.0) < winter_snow(0.0));
    assert!(winter_snow(0.0) < winter_snow(-6.0));
}

#[test]
fn centuries_stay_stable() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 200);
    let environment = simulation.environment();
    assert!(environment.greenness().data().iter().all(|v| (0.0..=1.0).contains(v)));
    assert_eq!(simulation.date().year, 201);
}
