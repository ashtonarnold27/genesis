//! Describes the realms and their annals as JSON. The matching types are
//! `Realm` and `Annal` in `packages/protocol/src/index.ts`.

use genesis_sim::realms::{Entry, News, Realm, Relation};

use crate::banner::Birthplaces;
use crate::citizen::{Teller, list};

pub fn realms(tell: &Teller<'_>, birthplaces: &Birthplaces) -> String {
    let realms = tell.simulation.realms();
    list(realms.realms.iter().map(|realm| describe(tell, realm, birthplaces)))
}

pub fn annals(tell: &Teller<'_>) -> String {
    list(tell.simulation.realms().annals.iter().map(|entry| annal(tell, entry)))
}

fn describe(tell: &Teller<'_>, realm: &Realm, birthplaces: &Birthplaces) -> String {
    let (works, people) = (tell.simulation.works(), tell.simulation.people());
    let realms = tell.simulation.realms();
    let crowd = people.crowd();
    let towns = works.settlements().filter(|&(i, site)| site.realm == realm.id && crowd[i] > 0);
    let relations = realms.relations.iter().filter_map(|relation| {
        let other = realms.find(relation.other(realm.id)?)?;
        let Relation { trust, stance, since, attacker, .. } = *relation;
        let since = if since > 0 { tell.day(since).to_string() } else { "null".into() };
        let attacking = attacker == realm.id;
        Some(format!(
            r#"{{"id":{},"name":"{}","trust":{trust:.3},"stance":{stance},"since":{since},"attacking":{attacking}}}"#,
            other.id,
            name(tell, other.name),
        ))
    });
    let verdict = realm.verdict;
    let about = realms.find(verdict.about);
    let weights = list(verdict.weights.iter().map(|weight| format!("{weight:.3}")));
    let capital = realm.capital as usize;
    format!(
        concat!(
            r#"{{"id":{},"name":"{}","form":{},"founded":{},"capital":{},"seat":{},"ruler":{},"#,
            r#""heir":{},"line":{},"towns":{},"people":{},"weary":{:.3},"ideas":{},"#,
            r#""relations":{},"decided":{},"policy":{},"about":{},"weights":{},"origin":{}}}"#
        ),
        realm.id,
        name(tell, realm.name),
        realm.form,
        tell.day(realm.founded),
        tell.spot(realm.capital),
        tell.settlement(capital),
        if people.find(realm.ruler).is_some() { tell.who(realm.ruler) } else { "null".into() },
        tell.who(realm.heir),
        realm.line,
        towns.count(),
        people.living_in(works, realm.id),
        realm.weary,
        list(works.sites[capital].ideas.iter().map(|idea| (idea as u32).to_string())),
        list(relations),
        if verdict.day > 0 { tell.day(verdict.day).to_string() } else { "null".into() },
        verdict.policy,
        about.map_or("null".into(), |other| format!(r#""{}""#, name(tell, other.name))),
        weights,
        birthplaces.describe(tell.simulation, realm),
    )
}

fn annal(tell: &Teller<'_>, entry: &Entry) -> String {
    let quoted = |key: u32| {
        if key == 0 { "null".into() } else { format!(r#""{}""#, name(tell, key)) }
    };
    let is_idea = entry.news == News::Idea as u32 || entry.news == News::Raised as u32;
    format!(
        r#"{{"day":{},"news":{},"who":{},"whom":{},"idea":{},"spot":{},"place":{}}}"#,
        tell.day(entry.day),
        entry.news,
        quoted(entry.who),
        if is_idea { "null".into() } else { quoted(entry.whom) },
        if is_idea { entry.whom.to_string() } else { "null".into() },
        tell.spot(entry.region),
        tell.settlement(entry.region as usize),
    )
}

pub fn name(tell: &Teller<'_>, key: u32) -> String {
    let (region, band) = Realm::named_after(key);
    tell.simulation.place_name(region, band)
}
