//! The guarantees that saves, replay and branching timelines rest on.

use std::sync::LazyLock;

use genesis_sim::calendar::DAYS_PER_YEAR;
use genesis_sim::market::Good;
use genesis_sim::people::record::{Activity, NOBODY, band_of};
use genesis_sim::{Act, Command, Deed, Simulation, SnapshotError};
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
    fn going_back_and_forth_does_not_change_history(
        first in 1_u64..400, second in 1_u64..400, warmth in -9.0_f32..9.0,
    ) {
        let origin = Simulation::new(&WORLD);
        let mut simulation = origin.clone();
        simulation.apply(climate(warmth, 0.8));
        simulation.advance(first);
        let (middle, hash) = (simulation.snapshot(), simulation.hash());
        simulation.advance(second);
        let end = simulation.hash();
        let mut again = Simulation::restore_from(&origin, &middle).unwrap();
        prop_assert_eq!(again.hash(), hash);
        again.advance(second);
        prop_assert_eq!(again.hash(), end);
    }

    #[test]
    fn damaged_snapshots_are_refused(cut in 0_usize..400, flip in any::<prop::sample::Index>()) {
        let bytes = Simulation::new(&WORLD).snapshot();
        prop_assert_eq!(
            Simulation::restore(&WORLD, &bytes[..cut]).err(),
            Some(SnapshotError::Damaged)
        );
        let mut altered = bytes;
        let length = altered.len();
        altered[flip.index(length)] ^= 0xff;
        // Any outcome is fine except a panic, then or later.
        if let Ok(mut simulation) = Simulation::restore(&WORLD, &altered) {
            simulation.advance(10);
        }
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

#[test]
fn people_keep_their_records_straight() {
    let mut simulation = Simulation::new(&WORLD);
    for _ in 0..30 {
        simulation.advance(DAYS_PER_YEAR);
        let people = simulation.people();
        assert!(people.ids.is_sorted(), "ids must stay in order");
        for i in 0..people.len() {
            let body = &people.bodies[i];
            assert!(body.stock >= 0.0 && body.health > 0.0);
            for need in [body.hunger, body.thirst, body.cold, body.fatigue, body.lonely] {
                assert!((0.0..=1.0).contains(&need), "need out of range: {need}");
            }
            // Couples agree that they are one, unless one has just died.
            if let Some(partner) = people.find(people.families[i].partner) {
                assert_eq!(people.families[partner].partner, people.ids[i]);
            }
            let options = &people.decisions[i].options[..people.decisions[i].count as usize];
            assert!(options.is_sorted_by(|a, b| a.score() >= b.score()));
        }
    }
}

#[test]
fn everyone_stands_on_a_region_that_can_be_lived_in() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 10);
    let land = simulation.land();
    for plan in &simulation.people().plans {
        assert!(land.regions[plan.here as usize].is_habitable());
    }
}

#[test]
fn news_travels_between_people() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 5);
    let people = simulation.people();
    let hearsay = people
        .memories
        .iter()
        .flat_map(|memory| memory.places.iter())
        .filter(|place| place.region > 0 && place.told_by != NOBODY)
        .count();
    assert!(hearsay > 0, "nobody knows a place from someone else");
}

#[test]
fn hunger_and_not_habit_sends_people_to_work() {
    let mut simulation = Simulation::new(&WORLD);
    let (mut working, mut resting) = ((0.0, 0), (0.0, 0));
    for _ in 0..200 {
        simulation.advance(7);
        let people = simulation.people();
        for (plan, body) in people.plans.iter().zip(&people.bodies) {
            match plan.activity {
                Activity::Forage | Activity::Hunt | Activity::Fish => {
                    working = (working.0 + body.stock, working.1 + 1);
                }
                Activity::Rest => resting = (resting.0 + body.stock, resting.1 + 1),
                _ => {}
            }
        }
    }
    let mean = |(sum, count): (f32, i32)| sum / count.max(1) as f32;
    assert!(mean(working) < mean(resting), "those at work should have less in store");
}

/// Two bitter, rainless decades against two ordinary ones.
#[test]
fn a_ruined_climate_costs_lives() {
    let after = |warmth, rainfall| {
        let mut simulation = Simulation::new(&WORLD);
        simulation.apply(climate(warmth, rainfall));
        simulation.advance(DAYS_PER_YEAR * 20);
        simulation.people().len()
    };
    let (ordinary, ruined) = (after(0.0, 1.0), after(-9.0, 0.1));
    assert!(ruined * 2 < ordinary, "{ruined} left, against {ordinary}");
}

/// A world where farming has had time to catch on.
static OLD: LazyLock<Simulation> = LazyLock::new(|| {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 170);
    simulation
});

#[test]
fn farming_spreads_and_settles_people() {
    let people = OLD.people();
    println!("{:?}", people.history.last());
    let farmers = people.livings.iter().filter(|living| living.is_farmer()).count();
    let pupils = people.livings.iter().filter(|l| l.is_farmer() && l.taught_by != NOBODY).count();
    assert!(farmers > 20, "only {farmers} farmers");
    assert!(pupils * 2 > farmers, "{pupils} of {farmers} learned it from someone");
    assert!(OLD.works().settlements().count() > 0, "nobody has settled down");
    assert!(OLD.roads().stretches(OLD.land()).count() > 0, "nobody has worn a path");
}

#[test]
fn an_old_world_continues_exactly_from_a_snapshot() {
    let mut original = OLD.clone();
    let mut restored = Simulation::restore(&WORLD, &original.snapshot()).unwrap();
    assert_eq!(original.hash(), restored.hash());
    original.advance(400);
    restored.advance(400);
    assert_eq!(original.hash(), restored.hash());
}

#[test]
fn works_stay_within_reason() {
    let mut simulation = OLD.clone();
    for _ in 0..24 {
        simulation.advance(30);
        for site in &simulation.works().sites {
            assert!(site.sown <= site.fields && site.store >= 0.0 && site.homes >= 0.0);
            assert!((0.0..=1.0).contains(&site.growth) && (0.0..=1.0).contains(&site.wear));
        }
    }
}

/// The same world later, when villages have got to know each other.
static TRADING: LazyLock<Simulation> = LazyLock::new(|| {
    let mut simulation = OLD.clone();
    simulation.advance(DAYS_PER_YEAR * 70);
    simulation
});

#[test]
fn villages_trade_what_they_have_for_what_they_lack() {
    let traded: u32 = TRADING.people().history.iter().map(|year| year.traded).sum();
    assert!(traded > 0, "nothing has changed hands");
    let sites = || TRADING.works().settlements();
    let sells = |good: Good| sites().any(|(_, site)| site.commerce.balance[good as usize] < 0.0);
    let buys = |good: Good| sites().any(|(_, site)| site.commerce.balance[good as usize] > 0.0);
    assert!(Good::ALL.into_iter().any(|good| sells(good) && buys(good)));
    assert!(TRADING.roads().stretches(TRADING.land()).any(|road| road.freight > 0.0));
}

#[test]
fn prices_travel_with_people() {
    let people = TRADING.people();
    let heard = people
        .memories
        .iter()
        .flat_map(|memory| &memory.places)
        .filter(|place| place.prices.is_known() && place.told_by != NOBODY);
    assert!(heard.count() > 0, "nobody has heard of a market from someone else");
}

#[test]
fn markets_stay_sound_and_continue_exactly() {
    let mut original = TRADING.clone();
    let mut restored = Simulation::restore(&WORLD, &original.snapshot()).unwrap();
    for _ in 0..12 {
        original.advance(30);
        restored.advance(30);
        assert_eq!(original.hash(), restored.hash());
        for (_, site) in original.works().settlements() {
            assert!(site.stocks().iter().all(|&units| units >= 0.0));
            assert!(site.market.worths().iter().all(|&worth| worth > 0.0 && worth < 100.0));
        }
        for living in &original.people().livings {
            assert!(living.cargo.units >= 0.0);
            assert!(living.crafts.iter().all(|skill| (0.0..=1.0).contains(skill)));
        }
    }
}

#[test]
fn damaged_villages_are_refused_or_harmless() {
    let bytes = TRADING.snapshot();
    for part in 1..40 {
        let mut altered = bytes.clone();
        altered[bytes.len() * part / 40] ^= 0xff;
        if let Ok(mut simulation) = Simulation::restore(&WORLD, &altered) {
            simulation.advance(3);
        }
    }
}

/// Checks that realms, towns and rulers all agree with each other.
fn check_realms(simulation: &Simulation) {
    let (realms, works) = (simulation.realms(), simulation.works());
    let people = simulation.people();
    for relation in &realms.relations {
        assert!(realms.find(relation.a).is_some() && realms.find(relation.b).is_some());
        if relation.is_war() {
            assert!(relation.other(relation.attacker).is_some());
        }
    }
    for realm in &realms.realms {
        assert!((0.0..10.0).contains(&realm.weary));
        assert!(realm.verdict.weights.iter().all(|weight| weight.is_finite()));
    }
    for site in &works.sites {
        assert!(site.ideas.0 & !realms.ideas == 0, "a town knows what nobody has thought of");
        assert!((0.0..=1.0).contains(&site.siege));
    }
    for living in people.livings.iter().filter(|living| living.duty > 0) {
        assert!((living.duty as usize) <= works.sites.len());
    }
}

#[test]
fn realms_rise_and_stay_sound() {
    assert!(!TRADING.realms().realms.is_empty(), "nobody has founded a realm");
    let mut simulation = TRADING.clone();
    for _ in 0..24 {
        check_realms(&simulation);
        simulation.advance(30);
    }
    let realms = simulation.realms();
    for realm in &realms.realms {
        let mut towns = simulation.works().sites.iter().filter(|site| site.realm == realm.id);
        assert!(towns.next().is_some(), "a realm without a town");
    }
    assert!(realms.annals.is_sorted_by_key(|entry| entry.day));
}

#[test]
fn a_realm_feeds_its_capital() {
    let mut simulation = TRADING.clone();
    let mut paid = false;
    for _ in 0..12 {
        simulation.advance(30);
        let works = simulation.works();
        let sum = |id: u32, of: fn(f32) -> f32| -> f32 {
            works.sites.iter().filter(|site| site.realm == id).map(|site| of(site.tribute)).sum()
        };
        for realm in &simulation.realms().realms {
            let (sent, came) = (-sum(realm.id, |t| t.min(0.0)), sum(realm.id, |t| t.max(0.0)));
            // Those who carry it eat some of it.
            assert!(came <= sent * 1.0001, "{came} days of food came, and only {sent} were sent");
            paid |= came > 0.0;
        }
    }
    assert!(paid, "no town has sent anything to its capital");
}

#[test]
fn ideas_spread_from_where_they_were_had() {
    let ideas = TRADING.realms().ideas;
    assert!(ideas != 0, "nobody has had an idea");
    let known =
        |bit: u32| TRADING.works().settlements().filter(move |s| s.1.ideas.0 >> bit & 1 > 0);
    assert!((0..10).any(|bit| known(bit).count() > 1), "no idea has left its town");
}

#[test]
fn a_realm_outlives_the_loss_of_its_capital_or_falls() {
    let mut simulation = TRADING.clone();
    let largest = |s: &Simulation| {
        let towns = |id: u32| s.works().sites.iter().filter(|site| site.realm == id).count();
        s.realms().realms.iter().max_by_key(|realm| towns(realm.id)).copied().unwrap()
    };
    let realm = largest(&simulation);
    let [x, y] = simulation.land().regions[realm.capital as usize].camp;
    let sink = Act { deed: Deed::Lower, x, y, radius: 14.0, strength: 1.0 };
    for _ in 0..40 {
        simulation.apply(Command::Act(sink));
    }
    simulation.advance(400);
    check_realms(&simulation);
    if let Some(now) = simulation.realms().find(realm.id) {
        assert_ne!(now.capital, realm.capital, "it is ruled from the bottom of the sea");
    }
}

#[test]
fn neighbours_talk_alike_and_strangers_do_not() {
    let mut simulation = Simulation::new(&WORLD);
    simulation.advance(DAYS_PER_YEAR * 40);
    let people = simulation.people();
    let mut shared = [(0.0, 0); 2];
    for i in 0..people.len() {
        for other in 0..i {
            let together = people.plans[i].here == people.plans[other].here;
            let (total, count) = &mut shared[usize::from(together)];
            *total += people.tongues[i].alike(people.tongues[other]);
            *count += 1;
        }
    }
    let [apart, together] = shared.map(|(total, count)| total / count.max(1) as f32);
    println!("people share {together:.2} with those around them, {apart:.2} with others");
    assert!(together > 0.8 && together > apart + 0.1);
}

#[test]
fn a_town_is_named_in_its_own_language() {
    let works = OLD.works();
    let mut changed = 0;
    for (region, site) in works.settlements() {
        let band = band_of(site.founder);
        let now = OLD.place_name(region, band);
        assert_eq!(now, OLD.place_name_in(region, band, site.tongue.sounds()));
        changed += u32::from(now != OLD.place_name_in(region, band, site.first_sounds));
    }
    assert!(changed > 0, "every town kept its first name");
}

/// The placebo in Experiments rests on this. It has to send people somewhere
/// else, or it tests nothing.
#[test]
fn a_hundredth_of_a_degree_leads_people_elsewhere() {
    let whereabouts = |warmth: f32| -> Vec<u32> {
        let mut simulation = Simulation::new(&WORLD);
        simulation.apply(climate(warmth, 1.0));
        simulation.advance(DAYS_PER_YEAR * 3);
        simulation.people().plans.iter().map(|plan| plan.here).collect()
    };
    let (first, again, warmer) = (whereabouts(0.0), whereabouts(0.0), whereabouts(0.01));
    assert_eq!(first, again);
    let moved = first.iter().zip(&warmer).filter(|(a, b)| a != b).count();
    assert!(2 * moved > first.len(), "only {moved} of {} are elsewhere", first.len());
}
