//! Describes what is spoken where. The matching types are `Speech` and
//! `Language` in `packages/protocol/src/index.ts`.

use genesis_sim::Simulation;
use genesis_sim::people::record::band_of;
use genesis_sim::people::tongue::{Language, Tongue, WORDS, languages};

use crate::citizen::{Teller, list};

/// Languages that are told apart by name. The rest are only counted.
const TOLD: usize = 12;

/// `region, x, y, people, language, and two numbers for a colour` for each
/// place with people. Languages count from one, largest first.
pub fn places(simulation: &Simulation) -> Vec<f32> {
    let speech = simulation.people().speech();
    let mut language = vec![0; simulation.land().regions.len()];
    for (k, spoken) in languages(&speech).iter().enumerate() {
        spoken.regions.iter().for_each(|&region| language[region] = k + 1);
    }
    let place = |(region, tongue, people): (usize, Tongue, u32)| {
        let [x, y] = simulation.land().regions[region].camp;
        let [warm, light] = tongue.tint();
        [region as f32, x, y, people as f32, language[region] as f32, warm, light]
    };
    speech.into_iter().flat_map(place).collect()
}

pub fn describe(tell: &Teller<'_>) -> String {
    let simulation = tell.simulation;
    let spoken = languages(&simulation.people().speech());
    let told = &spoken[..spoken.len().min(TOLD)];
    list(told.iter().map(|language| {
        let Language { tongue, speakers, regions } = language;
        let [warm, light] = tongue.tint();
        let alike = told.iter().map(|other| format!("{:.3}", tongue.alike(other.tongue)));
        format!(
            concat!(
                r#"{{"name":"{}","speakers":{},"places":{},"spot":{},"town":{},"tint":[{:.3},{:.3}],"#,
                r#""words":{},"alike":{}}}"#
            ),
            own_name(simulation, *tongue),
            speakers,
            regions.len(),
            tell.spot(regions[0] as u32),
            tell.settlement(regions[0]),
            warm,
            light,
            words(simulation, *tongue),
            list(alike),
        )
    }))
}

/// Peoples tend to call their language after their word for people.
fn own_name(simulation: &Simulation, tongue: Tongue) -> String {
    let word = simulation.word(tongue, 0);
    let mut letters = word.chars();
    letters.next().into_iter().flat_map(char::to_uppercase).chain(letters).collect()
}

/// Every word with the root that it goes back to.
pub fn words(simulation: &Simulation, tongue: Tongue) -> String {
    list((0..WORDS).map(|word| {
        let (root, text) = (tongue.root(word), simulation.word(tongue, word));
        format!(r#"{{"root":{root},"text":"{text}"}}"#)
    }))
}

/// How one person speaks, and how much of that they share with those around.
pub fn of_person(simulation: &Simulation, i: usize) -> String {
    let people = simulation.people();
    let (tongue, here) = (people.tongues[i], people.plans[i].here);
    let around: Vec<Tongue> = (0..people.len())
        .filter(|&other| other != i && people.plans[other].here == here)
        .map(|other| people.tongues[other])
        .collect();
    let alike = if around.is_empty() {
        "null".into()
    } else {
        format!("{:.3}", tongue.alike(Tongue::common(&around, around[0])))
    };
    format!(r#"{{"words":{},"alike":{alike}}}"#, words(simulation, tongue))
}

/// What a town was first called, if its name has changed since.
pub fn first_name(simulation: &Simulation, region: usize) -> Option<String> {
    let site = &simulation.works().sites[region];
    let band = band_of(site.founder);
    let first = simulation.place_name_in(region, band, site.first_sounds);
    (first != simulation.place_name(region, band)).then_some(first)
}
