//! Describes what people have made of one region as JSON. The matching type is
//! `Site` in `packages/protocol/src/index.ts`.

use genesis_sim::Simulation;
use genesis_sim::people::band_name;
use genesis_sim::people::record::{NOBODY, band_of};

use crate::citizen::Teller;

pub fn describe(simulation: &Simulation, seed: u64, region: usize) -> Option<String> {
    let site = simulation.works().sites.get(region).filter(|site| site.is_used())?;
    let tell = Teller { simulation, seed };
    let people = simulation.people();
    let here = || (0..people.len()).filter(|&i| people.plans[i].here as usize == region);
    let farmers = here()
        .filter(|&i| people.livings[i].is_farmer() && people.families[i].carer == NOBODY)
        .count();
    // The most seasoned adult is a good person to introduce.
    let elder = here().max_by_key(|&i| people.age_in_days(i, simulation.today()));
    let (founded, band) = if site.is_settlement() {
        let band = band_name(seed, band_of(site.founder));
        (tell.day(site.founded).to_string(), format!(r#""{band}""#))
    } else {
        ("null".into(), "null".into())
    };
    Some(format!(
        concat!(
            r#"{{"region":{},"name":{},"founded":{},"founder":{},"band":{},"people":{},"#,
            r#""farmers":{},"elder":{},"homes":{:.2},"fields":{:.1},"sown":{:.1},"#,
            r#""growth":{:.3},"wear":{:.3},"store":{:.1}}}"#
        ),
        region,
        tell.settlement(region),
        founded,
        tell.who(site.founder),
        band,
        here().count(),
        farmers,
        elder.map_or("null".into(), |i| tell.who(people.ids[i])),
        site.homes,
        site.fields,
        site.sown,
        site.growth,
        site.wear,
        site.store,
    ))
}
