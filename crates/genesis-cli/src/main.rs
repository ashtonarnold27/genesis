//! Command-line access to the engine: `genesis help` lists the commands.

mod picture;

use std::process::ExitCode;
use std::time::Instant;

use genesis_core::seed_from_text;
use genesis_sim::Simulation;
use genesis_sim::calendar::DAYS_PER_YEAR;
use genesis_sim::ideas::Idea;
use genesis_sim::market::Good;
use genesis_sim::people::place_name;
use genesis_sim::realms::Realm;
use genesis_worldgen::{Generator, World, WorldParams};

const HELP: &str = "\
genesis map <seed> <file.png>   draw a world
genesis hash <days> <seed>...   print world and history fingerprints
genesis time <seed>             time generation and a decade of simulation
genesis survey <count>          summarise many worlds
genesis people <years> <seed>...  follow populations through time
";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["map", seed, path] => {
            let world = generate(seed);
            if let Err(error) = picture::save(&world, path) {
                eprintln!("could not write {path}: {error}");
                return ExitCode::FAILURE;
            }
        }
        ["hash", days, seeds @ ..] if !seeds.is_empty() => {
            let Ok(days) = days.parse() else { return usage() };
            for seed in seeds {
                let world = generate(seed);
                let mut simulation = Simulation::new(&world);
                simulation.advance(days);
                println!("{seed} {days} {:016x} {:016x}", world.hash(), simulation.hash());
            }
        }
        ["time", seed] => time(seed),
        ["survey", count] => match count.parse() {
            Ok(count) => survey(count),
            Err(_) => return usage(),
        },
        ["people", years, seeds @ ..] if !seeds.is_empty() => {
            let Ok(years) = years.parse() else { return usage() };
            for seed in seeds {
                people(seed, years);
            }
        }
        _ => return usage(),
    }
    ExitCode::SUCCESS
}

fn usage() -> ExitCode {
    eprint!("{HELP}");
    ExitCode::FAILURE
}

fn generate(seed: &str) -> World {
    World::generate(WorldParams::new(seed_from_text(seed)))
}

fn time(seed: &str) {
    let mut generator = Generator::new(WorldParams::new(seed_from_text(seed)));
    let start = Instant::now();
    let (mut stage, mut since) = (generator.stage(), start);
    loop {
        let finished = generator.advance().is_some();
        if finished || generator.stage() != stage {
            println!("{:<8} {:>5} ms", format!("{stage:?}"), since.elapsed().as_millis());
            (stage, since) = (generator.stage(), Instant::now());
        }
        if finished {
            break;
        }
    }
    println!("Total    {:>5} ms", start.elapsed().as_millis());

    let mut simulation = Simulation::new(&generate(seed));
    let start = Instant::now();
    simulation.advance(DAYS_PER_YEAR * 10);
    println!("Decade   {:>5} ms", start.elapsed().as_millis());
}

fn survey(count: u64) {
    println!("seed   land  peak m  largest river m3/s  lakes  river paths  biomes");
    for index in 0..count {
        let world = generate(&format!("survey-{index}"));
        let cells = world.elevation.len() as f32;
        let land = world.biome.data().iter().filter(|&&b| b != 0).count() as f32 / cells;
        let lakes = world.biome.data().iter().filter(|&&b| b == 1).count();
        let max = |values: &[f32]| values.iter().copied().fold(f32::MIN, f32::max);
        let kinds = (2..16_u8)
            .filter(|kind| {
                let found = world.biome.data().iter().filter(|&b| b == kind).count();
                found as f32 > cells * 0.002
            })
            .count();
        println!(
            "{index:>4} {:>5.0}% {:>7.0} {:>19.0} {lakes:>6} {:>12} {kinds:>7}",
            land * 100.0,
            max(world.elevation.data()),
            max(world.discharge.data()),
            world.rivers.lengths.len(),
        );
    }
}

/// Prints a population's fortunes, one line for every tenth of the time.
fn people(seed: &str, years: u64) {
    let mut simulation = Simulation::new(&generate(seed));
    println!("{seed}: {} founders", simulation.people().len());
    println!(
        " year  alive  regions  births  hunger thirst cold injury illness age  \
         farmers villages largest homes  road km  trade/y crafters realms ideas  war  ms/year"
    );
    for part in 1..=10 {
        let from = simulation.people().history.len();
        let start = Instant::now();
        let days = years * DAYS_PER_YEAR / 10;
        simulation.advance(days);
        let pace = start.elapsed().as_secs_f32() * 1000.0 * DAYS_PER_YEAR as f32 / days as f32;
        let recent = &simulation.people().history[from..];
        let births: u32 = recent.iter().map(|year| year.births).sum();
        let deaths: [u32; 7] =
            std::array::from_fn(|cause| recent.iter().map(|year| year.deaths[cause]).sum());
        let regions = simulation.people().crowd().iter().filter(|&&n| n > 0).count();
        let crowd = simulation.people().crowd();
        let largest =
            simulation.works().settlements().map(|(region, _)| crowd[region]).max().unwrap_or(0);
        let homes: f32 = simulation.works().sites.iter().map(|site| site.homes).sum();
        let roads = simulation.roads().extent(simulation.land(), 0.3) * 2.0;
        let [hunger, thirst, cold, injury, illness, age, war] = deaths;
        println!(
            "{:>5} {:>6} {regions:>8} {births:>7} {hunger:>7} {thirst:>6} {cold:>4} {injury:>6} \
             {illness:>7} {age:>3} {:>8} {:>8} {largest:>7} {homes:>5.0} {roads:>8.0} {:>8} {:>8} {:>6} {:>5} {war:>4} {pace:>8.0}",
            years * part / 10,
            simulation.people().len(),
            recent.last().map_or(0, |year| year.farmers),
            recent.last().map_or(0, |year| year.settlements),
            recent.last().map_or(0, |year| year.traded),
            recent.last().map_or(0, |year| year.crafters),
            recent.last().map_or(0, |year| year.realms),
            recent.last().map_or(0, |year| year.ideas),
        );
    }
    markets(&simulation);
    annals(&simulation, seed);
    let mut doing = [0; 18];
    for plan in &simulation.people().plans {
        doing[plan.activity as usize] += 1;
    }
    println!(
        "rest forage hunt fish warm talk travel explore follow farm build timber ore tools cloth trade march fight: {doing:?}\n"
    );
}

/// Prints what the largest settlements hold, and what it is worth there.
fn markets(simulation: &Simulation) {
    let crowd = simulation.people().crowd();
    let mut sites: Vec<_> = simulation.works().settlements().collect();
    sites.sort_by_key(|&(region, _)| std::cmp::Reverse(crowd[region]));
    let (lodes, land) = (&simulation.works().lodes, simulation.land());
    let habitable = || (0..lodes.len()).filter(|&region| land.regions[region].is_habitable());
    let share = habitable().filter(|&region| lodes[region] > 0.0).count() as f32
        / habitable().count().max(1) as f32;
    println!("{:.0}% of the land has ore within reach", share * 100.0);
    println!("people  units and worth of food, timber, ore, tools, cloth; trade");
    for (region, site) in sites.into_iter().take(8) {
        print!("{:>6}", crowd[region]);
        for good in Good::ALL {
            print!("  {:>6.0} at {:>4.1}", site.stock(good), site.market.worth(good));
        }
        println!("  {:>6.0}", site.commerce.volume());
    }
}

/// Prints the realms that stand, and what is told of them.
fn annals(simulation: &Simulation, seed: &str) {
    let realms = simulation.realms();
    let name = |key: u32| {
        let (region, band) = Realm::named_after(key);
        place_name(seed_from_text(seed), simulation.land(), region, band)
    };
    for realm in &realms.realms {
        let towns = simulation.works().sites.iter().filter(|site| site.realm == realm.id);
        println!(
            "{} (form {}): {} towns, {} people, line {}, weary {:.2}, policy {}",
            name(realm.name),
            realm.form,
            towns.count(),
            simulation.people().living_in(simulation.works(), realm.id),
            realm.line,
            realm.weary,
            realm.verdict.policy,
        );
    }
    for entry in realms.annals.iter().rev().take(70).rev() {
        let year = entry.day.saturating_sub(36000) / 360;
        let whom = if entry.deed == 10 {
            format!("{:?}", Idea::ALL[entry.whom as usize])
        } else {
            name(entry.whom)
        };
        println!("{year:>4} {} deed {} {whom}", name(entry.who), entry.deed);
    }
}
