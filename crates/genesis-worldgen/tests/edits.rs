//! Edits have consequences that nobody wrote down for them.

use std::sync::LazyLock;

use genesis_worldgen::{Biome, Brush, Canvas, Dab, World, WorldParams};

static WORLD: LazyLock<World> = LazyLock::new(|| World::generate(WorldParams::new(11)));

fn is(world: &World, i: usize, biome: Biome) -> bool {
    world.biome[i] == biome as u8
}

fn at(world: &World, i: usize) -> (f32, f32) {
    let (x, y) = world.elevation.position(i);
    (x as f32 + 0.5, y as f32 + 0.5)
}

/// A land cell with only cells for which `fits` holds around it.
fn find(world: &World, reach: i32, fits: impl Fn(usize) -> bool) -> usize {
    (0..world.elevation.len())
        .step_by(7)
        .find(|&i| {
            let (x, y) = world.elevation.position(i);
            (-reach..=reach).step_by(3).all(|dy| {
                (-reach..=reach).step_by(3).all(|dx| {
                    let (x, y) = (x as i32 + dx, y as i32 + dy);
                    x > 20
                        && y > 20
                        && x < world.elevation.width() as i32 - 20
                        && y < world.elevation.height() as i32 - 20
                        && fits(world.elevation.index_of(x as usize, y as usize))
                })
            })
        })
        .expect("no such place in this world")
}

#[test]
fn an_untouched_canvas_gives_the_same_world() {
    let same = WORLD.reshaped(&Canvas::new(&WORLD));
    assert_eq!(same.elevation, WORLD.elevation);
    assert_eq!(same.biome, WORLD.biome);
    assert_eq!(same.discharge, WORLD.discharge);
    assert_eq!(same.hash(), WORLD.hash());
}

#[test]
fn land_rises_from_the_sea_and_sinks_back() {
    let deep = find(&WORLD, 24, |i| WORLD.elevation[i] < -600.0);
    let (x, y) = at(&WORLD, deep);
    let mut canvas = Canvas::new(&WORLD);
    let dab = Dab { brush: Brush::Raise, x, y, radius: 18.0, strength: 1.0 };
    (0..16).for_each(|_| canvas.dab(dab));
    let island = WORLD.reshaped(&canvas);
    assert!(island.biome[deep] > Biome::Lake as u8, "still {} m", island.elevation[deep]);
    assert!(island.temperature[deep].is_finite() && island.rainfall[deep] > 0.0);
    (0..20).for_each(|_| canvas.dab(Dab { brush: Brush::Lower, ..dab }));
    assert!(is(&WORLD.reshaped(&canvas), deep, Biome::Ocean));
}

#[test]
fn a_crater_fills_with_water() {
    let dry = find(&WORLD, 15, |i| WORLD.elevation[i] > 60.0 && WORLD.biome[i] > 1);
    let (x, y) = at(&WORLD, dry);
    let mut canvas = Canvas::new(&WORLD);
    canvas.dab(Dab { brush: Brush::Crater, x, y, radius: 9.0, strength: 1.0 });
    let struck = WORLD.reshaped(&canvas);
    assert!(is(&struck, dry, Biome::Lake), "{}", struck.biome[dry]);
}

#[test]
fn every_drop_still_finds_the_sea() {
    let mut canvas = Canvas::new(&WORLD);
    for k in 0..40 {
        let (x, y) = (100.0 + 20.0 * k as f32, 320.0 + 60.0 * (k % 5) as f32);
        let brush = [Brush::Raise, Brush::Lower, Brush::Cone, Brush::Crater][k % 4];
        canvas.dab(Dab { brush, x, y, radius: 14.0, strength: 0.8 });
    }
    let world = WORLD.reshaped(&canvas);
    for start in (0..world.elevation.len()).step_by(997) {
        let path = world.downstream(start);
        assert!(path.len() < world.elevation.len(), "water runs in circles");
        let last = *path.last().unwrap() as usize;
        assert!(is(&world, last, Biome::Ocean) || world.elevation.is_border(last));
    }
    for i in 0..world.elevation.len() {
        let all = [world.temperature[i], world.rainfall[i], world.discharge[i], world.surface[i]];
        assert!(all.iter().all(|value| value.is_finite()));
    }
}

#[test]
fn new_mountains_cast_a_rain_shadow() {
    // A wall across the westerlies, from north to south through open land.
    let land = find(&WORLD, 12, |i| WORLD.biome[i] > 1 && WORLD.elevation[i] < 900.0);
    let (x, y) = at(&WORLD, land);
    let mut canvas = Canvas::new(&WORLD);
    for step in -8..=8 {
        for _ in 0..12 {
            let dab = Dab {
                brush: Brush::Raise,
                x,
                y: (y + step as f32 * 6.0).clamp(20.0, 620.0),
                radius: 10.0,
                strength: 1.0,
            };
            canvas.dab(dab);
        }
    }
    let world = WORLD.reshaped(&canvas);
    let (cx, cy) = WORLD.elevation.position(land);
    let drier = |side: i32| {
        let sum = |world: &World| -> f32 {
            (12..40).map(|d| *world.rainfall.clamped(cx as i32 + side * d, cy as i32)).sum()
        };
        sum(&world) / sum(&WORLD)
    };
    let (west, east) = (drier(-1), drier(1));
    println!("west {west}, east {east}");
    assert!(west.min(east) < 0.9 && (west - east).abs() > 0.1, "west {west}, east {east}");
}

#[test]
fn rain_by_hand_turns_forest_to_desert_and_back() {
    let wood = find(&WORLD, 9, |i| is(&WORLD, i, Biome::TemperateForest));
    let (x, y) = at(&WORLD, wood);
    let mut canvas = Canvas::new(&WORLD);
    let dab = Dab { brush: Brush::Parch, x, y, radius: 10.0, strength: 1.0 };
    (0..8).for_each(|_| canvas.dab(dab));
    assert!(is(&WORLD.reshaped(&canvas), wood, Biome::ColdDesert));
    (0..8).for_each(|_| canvas.dab(Dab { brush: Brush::Moisten, ..dab }));
    assert!(is(&WORLD.reshaped(&canvas), wood, Biome::TemperateForest));
}
