//! Acts from outside are part of history like everything else, and their
//! consequences come from the rules that were there before.

use std::sync::LazyLock;

use genesis_sim::calendar::DAYS_PER_YEAR;
use genesis_sim::people::{Cause, Sickness};
use genesis_sim::{Act, Command, Deed, Simulation};
use genesis_worldgen::{Biome, World, WorldParams};
use proptest::prelude::*;

static WORLD: LazyLock<World> = LazyLock::new(|| {
    World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) })
});

/// A world with villages in it.
static OLD: LazyLock<Simulation> = LazyLock::new(|| {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 170);
    simulation
});

fn act(deed: Deed, [x, y]: [f32; 2], radius: f32) -> Command {
    Command::Act(Act { deed, x, y, radius, strength: 1.0 })
}

/// Where most people are, and how many.
fn busiest(simulation: &Simulation) -> ([f32; 2], u16) {
    let crowd = simulation.people().crowd();
    let region = (0..crowd.len()).max_by_key(|&i| crowd[i]).unwrap();
    (simulation.land().regions[region].camp, crowd[region])
}

fn deaths(simulation: &Simulation, cause: Cause) -> u32 {
    let people = simulation.people();
    let past: u32 = people.history.iter().map(|year| year.deaths[cause as usize]).sum();
    past + people.this_year.deaths[cause as usize]
}

fn any_command() -> impl Strategy<Value = Command> {
    let anywhere = (0_usize..15, 0.0_f32..256.0, 0.0_f32..160.0, 3.0_f32..40.0, 0.1_f32..1.0);
    prop_oneof![
        1 => (-5.0_f32..5.0, 0.2_f32..2.0)
            .prop_map(|(warmth, rainfall)| Command::SetClimate { warmth, rainfall }),
        6 => anywhere.prop_map(|(deed, x, y, radius, strength)| {
            Command::Act(Act { deed: Deed::ALL[deed], x, y, radius, strength })
        }),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 24, failure_persistence: None, ..Default::default() })]

    /// Looking at the land in between, or saving and loading, changes nothing.
    #[test]
    fn acts_replay_exactly(
        moves in prop::collection::vec((0_u64..60, any_command(), any::<bool>()), 1..9),
        tail in 0_u64..90,
    ) {
        let mut original = Simulation::new(&WORLD);
        let mut saved = Simulation::new(&WORLD);
        for (days, command, look) in moves {
            original.advance(days);
            saved.advance(days);
            original.apply(command);
            saved.apply(command);
            if look {
                original.refresh();
                saved = Simulation::restore(&WORLD, &saved.snapshot()).unwrap();
            }
            prop_assert_eq!(original.hash(), saved.hash());
        }
        original.advance(tail);
        saved.advance(tail);
        let mut replayed = Simulation::replay(&WORLD, original.log(), original.tick());
        prop_assert_eq!(original.hash(), saved.hash());
        prop_assert_eq!(original.hash(), replayed.hash());
        // Changed land is worked out when somebody looks or the next day begins.
        original.refresh();
        replayed.refresh();
        prop_assert_eq!(original.world().hash(), replayed.world().hash());
        for (plan, body) in original.people().plans.iter().zip(&original.people().bodies) {
            prop_assert!(original.land().regions[plan.here as usize].is_habitable());
            prop_assert!(body.x.is_finite() && body.health > 0.0);
        }
    }
}

#[test]
fn a_meteor_kills_and_leaves_a_lake() {
    let mut simulation = OLD.clone();
    let (place, crowd) = busiest(&simulation);
    let before = simulation.people().len();
    let toll = simulation.apply(act(Deed::Meteor, place, 20.0));
    simulation.refresh();
    let cell = place[1] as usize * 256 + place[0] as usize;
    assert!(toll.dead >= u32::from(crowd) * 7 / 10, "{toll:?} of {crowd}");
    assert_eq!(simulation.people().len() + toll.dead as usize, before);
    assert_eq!(deaths(&simulation, Cause::Disaster) - deaths(&OLD, Cause::Disaster), toll.dead);
    assert!(simulation.world().biome[cell] <= Biome::Lake as u8, "no water in the crater");
    assert!(simulation.environment().dust() > 0.2);
    simulation.advance(DAYS_PER_YEAR);
}

#[test]
fn the_sea_takes_a_village_and_its_people_flee() {
    let mut simulation = OLD.clone();
    let (place, _) = busiest(&simulation);
    for _ in 0..40 {
        simulation.apply(act(Deed::Lower, place, 14.0));
    }
    simulation.advance(1);
    let land = simulation.land();
    assert!(!land.is_dry(place[0], place[1]));
    for (i, site) in simulation.works().sites.iter().enumerate() {
        assert!(land.regions[i].is_habitable() || !site.is_used(), "a village under water");
    }
    let everyone = &simulation.people().plans;
    assert!(everyone.iter().all(|plan| land.regions[plan.here as usize].is_habitable()));
    simulation.advance(DAYS_PER_YEAR);
}

#[test]
fn the_plague_travels_and_ends() {
    let mut simulation = OLD.clone();
    let mut calm = OLD.clone();
    let (place, _) = busiest(&simulation);
    let toll = simulation.apply(act(Deed::Plague, place, 10.0));
    assert!(toll.touched > 0);
    let mut places = std::collections::BTreeSet::new();
    for _ in 0..DAYS_PER_YEAR * 3 {
        simulation.advance(1);
        let today = simulation.today();
        let people = simulation.people();
        for (body, plan) in people.bodies.iter().zip(&people.plans) {
            if body.sickness(today) == Sickness::Ill {
                places.insert(plan.here);
            }
        }
    }
    calm.advance(DAYS_PER_YEAR * 3);
    let dead = deaths(&simulation, Cause::Plague);
    println!(
        "{dead} dead in {} places, {} against {}",
        places.len(),
        simulation.people().len(),
        calm.people().len()
    );
    assert!(places.len() > 3, "it stayed in {} places", places.len());
    assert!(dead > 10 && simulation.people().len() > 20);
    assert!(simulation.people().len() < calm.people().len());
}

#[test]
fn fire_needs_something_dry() {
    let burnt = |rainfall: f32| {
        let mut simulation = Simulation::new(&WORLD);
        simulation.apply(Command::SetClimate { warmth: 2.0, rainfall });
        // To the height of the second summer.
        simulation.advance(DAYS_PER_YEAR + 130);
        let camps: Vec<_> = simulation.land().regions.iter().filter(|r| r.wood > 0.8).collect();
        let place = camps[camps.len() / 2].camp;
        let before: f32 = simulation.fires().scar.iter().sum();
        simulation.apply(act(Deed::Fire, place, 6.0));
        simulation.advance(40);
        simulation.fires().scar.iter().sum::<f32>() - before
    };
    let (wet, dry) = (burnt(2.5), burnt(0.15));
    println!("wet {wet}, dry {dry}");
    assert!(dry > wet * 3.0 && dry > 3.0, "wet {wet}, dry {dry}");
}

#[test]
fn an_eruption_is_felt_by_those_it_does_not_reach() {
    // Far out at sea, so that nobody is near the mountain itself.
    let after = |erupt: bool| {
        let mut simulation = OLD.clone();
        if erupt {
            simulation.apply(act(Deed::Eruption, [4.0, 4.0], 40.0));
        }
        simulation.advance(110);
        simulation.environment().greenness().data().iter().sum::<f32>()
    };
    let (clear, dusty) = (after(false), after(true));
    assert!(dusty < clear * 0.95, "{dusty} against {clear}");
}

#[test]
fn weather_stays_where_it_is_sent_and_passes() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(100);
    let mut calm = simulation.clone();
    let region = simulation.land().regions.iter().position(|r| r.land > 0.95).unwrap();
    simulation.apply(act(Deed::Frost, simulation.land().regions[region].camp, 16.0));
    simulation.advance(20);
    calm.advance(20);
    let colder =
        |i: usize| calm.environment().temperature(i) - simulation.environment().temperature(i);
    assert!(colder(region) > 8.0);
    let far = (0..simulation.land().regions.len())
        .find(|&i| simulation.land().distance(i, region) > 10.0)
        .unwrap();
    assert_eq!(colder(far), 0.0);
    simulation.advance(200);
    assert!(simulation.environment().spells().is_empty());
}

#[test]
fn an_earthquake_brings_homes_down() {
    let mut simulation = OLD.clone();
    let (region, site) =
        OLD.works().settlements().max_by(|a, b| a.1.homes.total_cmp(&b.1.homes)).unwrap();
    let toll = simulation.apply(act(Deed::Quake, OLD.land().regions[region].camp, 40.0));
    assert!(
        toll.homes > 1.0 && simulation.works().sites[region].homes < site.homes * 0.8,
        "{toll:?}"
    );
}

#[test]
fn newcomers_make_a_life_for_themselves() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 3);
    let before = simulation.people().len();
    let place = simulation.land().regions.iter().find(|r| r.fresh_water && r.plants > 8.0).unwrap();
    let toll = simulation.apply(act(Deed::Arrival, place.camp, 10.0));
    assert_eq!(toll.touched, 24);
    assert_eq!(simulation.people().len(), before + 24);
    assert!(simulation.people().ids.is_sorted());
    let first = *simulation.people().ids.last().unwrap();
    simulation.advance(DAYS_PER_YEAR * 2);
    assert!(simulation.people().ids.iter().any(|&id| id > first - 200 && id & 7 >= 5));
}

#[test]
fn nonsense_does_no_harm() {
    let mut simulation = Simulation::new(&WORLD);
    for deed in Deed::ALL {
        for bad in [f32::NAN, f32::INFINITY, -1e30, 1e30] {
            let _ = simulation.apply(Command::Act(Act {
                deed,
                x: bad,
                y: bad,
                radius: bad,
                strength: bad,
            }));
        }
    }
    simulation.advance(30);
    assert!(Simulation::restore(&WORLD, &simulation.snapshot()).is_ok());
}
