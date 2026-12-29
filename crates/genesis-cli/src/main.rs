//! Command-line access to the engine: `genesis help` lists the commands.

mod picture;

use std::process::ExitCode;
use std::time::Instant;

use genesis_core::seed_from_text;
use genesis_sim::calendar::DAYS_PER_YEAR;
use genesis_sim::ideas::Idea;
use genesis_sim::market::Good;
use genesis_sim::people::record::Moment;
use genesis_sim::people::record::band_of;
use genesis_sim::people::tongue::{WORDS, languages};
use genesis_sim::people::{CAUSES, Cause};
use genesis_sim::realms::{Entry, News, Realm};
use genesis_sim::{Act, Command, Deed, Simulation};
use genesis_worldgen::{Generator, World, WorldParams};

const HELP: &str = "\
genesis map <seed> <file.png>   draw a world
genesis hash <days> <seed>...   print world and history fingerprints
genesis upheaval <days> <seed>  the same for a world where every deed is done
genesis time <seed>             time generation and a decade of simulation
genesis survey <count>          summarise many worlds
genesis people <years> <seed>...  follow populations through time
genesis act <kind> <year> <years after> <seed>
                                act where most people live, and compare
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
        ["upheaval", days, seed] => {
            let Ok(days) = days.parse() else { return usage() };
            let world = generate(seed);
            let simulation = upheaval(&world, days);
            println!("{seed} {days} {:016x} {:016x}", simulation.land_key(), simulation.hash());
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
        ["act", kind, before, after, seed] => {
            let named = |deed: &Deed| format!("{deed:?}").eq_ignore_ascii_case(kind);
            let deed = Deed::ALL.into_iter().find(named);
            let (Some(deed), Ok(before), Ok(after)) = (deed, before.parse(), after.parse()) else {
                return usage();
            };
            act(deed, before, after, seed);
        }
        _ => return usage(),
    }
    ExitCode::SUCCESS
}

fn usage() -> ExitCode {
    eprint!("{HELP}");
    ExitCode::FAILURE
}

/// Makes the world of a seed. `reef:0.8` is that of `reef`, broken up into
/// islands, with less land.
fn generate(name: &str) -> World {
    World::generate(params_of(name))
}

fn params_of(name: &str) -> WorldParams {
    let (seed, islands) = name.split_once(':').unwrap_or((name, "0"));
    let islands: f32 = islands.parse().unwrap_or(0.0);
    let params = WorldParams::new(seed_from_text(seed));
    WorldParams { islands, land_fraction: params.land_fraction - 0.08 * islands, ..params }
}

fn time(seed: &str) {
    let mut generator = Generator::new(params_of(seed));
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
        " year  alive  regions  births  hunger thirst cold injury illness age fire  \
         farmers villages largest homes  road km  trade/y crafters realms ideas  war  sea lanes  ms/year"
    );
    for part in 1..=10 {
        let from = simulation.people().history.len();
        let start = Instant::now();
        let days = years * DAYS_PER_YEAR / 10;
        simulation.advance(days);
        let pace = start.elapsed().as_secs_f32() * 1000.0 * DAYS_PER_YEAR as f32 / days as f32;
        let recent = &simulation.people().history[from..];
        let births: u32 = recent.iter().map(|year| year.births).sum();
        let deaths: [u32; CAUSES] =
            std::array::from_fn(|cause| recent.iter().map(|year| year.deaths[cause]).sum());
        let regions = simulation.people().crowd().iter().filter(|&&n| n > 0).count();
        let crowd = simulation.people().crowd();
        let largest =
            simulation.works().settlements().map(|(region, _)| crowd[region]).max().unwrap_or(0);
        let homes: f32 = simulation.works().sites.iter().map(|site| site.homes).sum();
        let roads = simulation.roads().extent(simulation.land(), 0.3) * 2.0;
        let [hunger, thirst, cold, injury, illness, age, _, disaster, war, sea] = deaths;
        let lanes = simulation.roads().sea_lanes().count();
        println!(
            "{:>5} {:>6} {regions:>8} {births:>7} {hunger:>7} {thirst:>6} {cold:>4} {injury:>6} \
             {illness:>7} {age:>3} {disaster:>4} {:>8} {:>8} {largest:>7} {homes:>5.0} {roads:>8.0} {:>8} {:>8} {:>6} {:>5} {war:>4} {sea:>4} {lanes:>5} {pace:>8.0}",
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
    let mut sizes: Vec<_> =
        simulation.works().settlements().map(|(r, _)| simulation.people().crowd()[r]).collect();
    sizes.sort_unstable_by(|a, b| b.cmp(a));
    println!("largest towns: {:?}", &sizes[..sizes.len().min(12)]);
    seafaring(&simulation);
    markets(&simulation);
    speech(&simulation);
    annals(&simulation);
    let mut doing = [0; 18];
    for plan in &simulation.people().plans {
        doing[plan.activity as usize] += 1;
    }
    println!(
        "rest forage hunt fish warm talk travel explore follow farm build timber ore tools cloth trade march fight: {doing:?}\n"
    );
}

/// Prints who lives by the sea, and on it.
fn seafaring(simulation: &Simulation) {
    let (land, people, works) = (simulation.land(), simulation.people(), simulation.works());
    let count = |test: &dyn Fn(usize) -> bool| (0..people.len()).filter(|&i| test(i)).count();
    let here = |i: usize| people.plans[i].here as usize;
    let coasts = (0..land.regions.len()).filter(|&region| land.is_coast(region)).count();
    let harbours = works.settlements().filter(|&(region, _)| land.is_coast(region));
    let mut shores: Vec<usize> = Vec::new();
    for (region, _) in works.settlements() {
        if !shores.iter().any(|&shore| land.is_joined(shore, region)) {
            shores.push(region);
        }
    }
    println!(
        "{} lanes between {coasts} coasts; {} of {} settlements at the coast, on {} shores; \
         {} people there, {} have crossed the sea, {} know boats, {} know sails, {} at sea",
        land.lanes.len(),
        harbours.count(),
        works.settlements().count(),
        shores.len(),
        count(&|i| land.is_coast(here(i))),
        count(&|i| people.stories[i].iter().any(|event| event.moment == Moment::Crossed)),
        count(&|i| people.livings[i].seen.has(Idea::Boats)),
        count(&|i| people.livings[i].seen.has(Idea::Sails)),
        count(&|i| people.is_afloat(i, land)),
    );
    let mut living: Vec<(usize, usize)> = Vec::new();
    for i in 0..people.len() {
        match living.iter_mut().find(|(shore, _)| land.is_joined(*shore, here(i))) {
            Some((_, count)) => *count += 1,
            None => living.push((here(i), 1)),
        }
    }
    let living: Vec<_> = living.into_iter().map(|(_, count)| count).collect();
    println!("  people on each shore: {living:?}");
    let mut lanes: Vec<_> = simulation.roads().sea_lanes().collect();
    lanes.sort_by(|a, b| b.quality.total_cmp(&a.quality));
    for lane in lanes.into_iter().take(6) {
        let far = land.distance(lane.from, lane.to);
        println!(
            "  lane of {far:.1} regions, known {:.2}, freight {:.0}",
            lane.quality, lane.freight
        );
    }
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

/// Prints how much the larger languages have in common, and how they sound.
fn speech(simulation: &Simulation) {
    let speech = simulation.people().speech();
    let spoken = languages(&speech);
    let years = simulation.people().history.iter().step_by(20).map(|year| year.languages);
    println!("languages every 20 years: {:?}", years.collect::<Vec<_>>());
    for language in spoken.iter().take(8) {
        let town = language.regions[0];
        let band = band_of(simulation.works().sites[town].founder);
        let alike = spoken.iter().take(8).map(|other| language.tongue.alike(other.tongue));
        let alike: Vec<_> = alike.map(|share| format!("{share:.2}")).collect();
        let words: Vec<_> = (0..WORDS).map(|word| simulation.word(language.tongue, word)).collect();
        println!(
            "{:>12} {:>5} in {:>3} places  {}  {}",
            simulation.place_name(town, band),
            language.speakers,
            language.regions.len(),
            alike.join(" "),
            words.join(" "),
        );
    }
    // How well people in one town understand each other.
    let people = simulation.people();
    let (mut total, mut count) = (0.0, 0);
    for i in 0..people.len() {
        let here = people.plans[i].here;
        if let Ok(k) = speech.binary_search_by_key(&(here as usize), |one| one.0) {
            total += people.tongues[i].alike(speech[k].1);
            count += 1;
        }
    }
    println!("people share {:.2} with their neighbours", total / count.max(1) as f32);
}

/// Prints the realms that stand, and what is told of them.
fn annals(simulation: &Simulation) {
    let realms = simulation.realms();
    let name = |key: u32| {
        let (region, band) = Realm::named_after(key);
        simulation.place_name(region, band)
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
    let landfall = |entry: &&Entry| entry.news == News::Landfall as u32;
    let early = realms.annals.len().saturating_sub(70);
    let first = realms.annals[..early].iter().filter(landfall);
    for entry in first.chain(&realms.annals[early..]) {
        let year = entry.day.saturating_sub(36000) / 360;
        let whom = if entry.news == 10 {
            format!("{:?}", Idea::ALL[entry.whom as usize])
        } else {
            name(entry.whom)
        };
        println!("{year:>4} {} news {} {whom}", name(entry.who), entry.news);
    }
}

/// Does everything that can be done to a world, spread over these days.
/// `scripts/check-parity.mjs` does the same in WebAssembly.
fn upheaval(world: &World, days: u64) -> Simulation {
    let mut simulation = Simulation::new(world);
    let pause = days / (Deed::ALL.len() as u64 + 1);
    for (i, deed) in (1_u16..).zip(Deed::ALL) {
        simulation.advance(pause);
        let (x, y) = (64 + i * 397 % 896, 64 + i * 211 % 512);
        let radius = f32::from(8 + 2 * i);
        let act = Act { deed, x: x.into(), y: y.into(), radius, strength: 0.75 };
        simulation.apply(Command::Act(act));
    }
    simulation.advance(days - pause * Deed::ALL.len() as u64);
    simulation
}

/// Follows two copies of a world, one of which somebody has meddled with.
fn act(deed: Deed, before: u64, after: u64, seed: &str) {
    let mut calm = Simulation::new(&generate(seed));
    calm.advance(before * DAYS_PER_YEAR);
    let mut other = calm.clone();
    let crowd = calm.people().crowd();
    let region = (0..crowd.len()).max_by_key(|&i| crowd[i]).unwrap_or(0);
    let [x, y] = calm.land().regions[region].camp;
    let radius = match deed {
        Deed::Fire | Deed::Plague | Deed::Arrival => 8.0,
        Deed::Eruption => 28.0,
        Deed::Meteor => 20.0,
        _ => 45.0,
    };
    let start = Instant::now();
    let toll = other.apply(Command::Act(Act { deed, x, y, radius, strength: 1.0 }));
    other.refresh();
    println!("{deed:?} at {x},{y}: {toll:?} in {} ms", start.elapsed().as_millis());
    println!(
        "  day   calm  other  plague disaster  ill  dust burning  burnt   homes (calm, other)"
    );
    let died = |simulation: &Simulation, cause: Cause| -> u32 {
        let people = simulation.people();
        let years = people.history.iter().chain([&people.this_year]);
        years.map(|year| year.deaths[cause as usize]).sum()
    };
    let homes = |s: &Simulation| s.works().sites.iter().map(|site| site.homes).sum::<f32>();
    let step = (after * DAYS_PER_YEAR / 12).max(1);
    for part in 0..=12 {
        println!(
            "{:>5} {:>6} {:>6} {:>7} {:>8} {:>4} {:>5.2} {:>7} {:>6.0} {:>7.0} {:>6.0}",
            part * step,
            calm.people().len(),
            other.people().len(),
            died(&other, Cause::Plague),
            died(&other, Cause::Disaster).saturating_sub(died(&calm, Cause::Disaster)),
            other.people().count_ill(other.today()),
            other.environment().dust(),
            other.fires().fire.iter().filter(|&&fire| fire > 0.0).count(),
            other.fires().scar.iter().sum::<f32>(),
            homes(&calm),
            homes(&other),
        );
        calm.advance(step);
        other.advance(step);
    }
}
