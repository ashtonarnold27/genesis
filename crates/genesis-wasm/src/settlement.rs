//! Describes what people have made of one region as JSON. The matching type is
//! `Site` in `packages/protocol/src/index.ts`.

use genesis_sim::Simulation;
use genesis_sim::market::Good;
use genesis_sim::people::record::{NOBODY, band_of};

use crate::citizen::{Teller, list};
use crate::speech;

pub fn describe(simulation: &Simulation, region: usize) -> Option<String> {
    let site = simulation.works().sites.get(region).filter(|site| site.is_used())?;
    let tell = Teller { simulation };
    let people = simulation.people();
    let here = || (0..people.len()).filter(|&i| people.plans[i].here as usize == region);
    let farmers = here()
        .filter(|&i| people.livings[i].is_farmer() && people.families[i].carer == NOBODY)
        .count();
    // The most seasoned adult is a good person to introduce.
    let elder = here().max_by_key(|&i| people.age_in_days(i, simulation.today()));
    let realm = simulation.realms().find(site.realm);
    let market = Good::ALL.into_iter().filter(|_| site.is_settlement()).map(|good| {
        format!(
            r#"{{"stock":{:.1},"worth":{:.2},"usual":{:.2},"balance":{:.1}}}"#,
            site.stock(good),
            site.market.worth(good),
            good.usual_worth(),
            site.commerce.balance[good as usize],
        )
    });
    let partners = site.commerce.partners.iter().filter(|partner| partner.0 > 0);
    let partners = partners.map(|&(partner, worth)| {
        let (spot, name) = (tell.spot(partner - 1), tell.settlement(partner as usize - 1));
        format!(r#"{{"spot":{spot},"name":{name},"worth":{worth:.0}}}"#)
    });
    let (founded, band) = if site.is_settlement() {
        let band = simulation.band_name(band_of(site.founder));
        (tell.day(site.founded).to_string(), format!(r#""{band}""#))
    } else {
        ("null".into(), "null".into())
    };
    Some(format!(
        concat!(
            r#"{{"region":{},"name":{},"firstName":{},"founded":{},"founder":{},"band":{},"people":{},"#,
            r#""farmers":{},"elder":{},"homes":{:.2},"fields":{:.1},"sown":{:.1},"#,
            r#""growth":{:.3},"wear":{:.3},"store":{:.1},"market":{},"partners":{},"#,
            r#""realm":{},"leader":{},"unrest":{:.3},"ideas":{},"tribute":{:.1},"civics":{}}}"#
        ),
        region,
        tell.settlement(region),
        speech::first_name(simulation, region).map_or("null".into(), |name| format!(r#""{name}""#)),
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
        list(market),
        list(partners),
        realm.map_or(0, |realm| realm.id),
        if people.find(site.leader).is_some() { tell.who(site.leader) } else { "null".into() },
        site.unrest,
        list(site.ideas.iter().map(|idea| (idea as u32).to_string())),
        site.tribute,
        list(site.civics.iter().map(|built| format!("{built:.3}"))),
    ))
}
