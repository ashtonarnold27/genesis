//! Describes one person as JSON. The matching type is `Citizen` in
//! `packages/protocol/src/index.ts`.
//!
//! Written by hand: it is one shape of plain numbers and letters, and a JSON
//! library would make the download a quarter larger.

use std::fmt::Write;

use genesis_sim::Simulation;
use genesis_sim::people::record::{
    Activity, Body, Choice, Event, Id, Moment, NOBODY, Place, band_of,
};
use genesis_sim::people::{Sickness, band_name, name, place_name};
use genesis_sim::sea::Vessel;

pub struct Teller<'a> {
    pub simulation: &'a Simulation,
    pub seed: u64,
}

pub fn describe(simulation: &Simulation, seed: u64, id: Id) -> Option<String> {
    let people = simulation.people();
    let i = people.find(id)?;
    let tell = Teller { simulation, seed };
    let (family, plan, decision) = (&people.families[i], &people.plans[i], &people.decisions[i]);
    let living = &people.livings[i];
    let options = decision.options[..decision.count as usize].iter().map(|o| tell.option(o));
    let mut known: Vec<&Place> =
        people.memories[i].places.iter().filter(|place| place.region > 0).collect();
    known.sort_by_key(|place| std::cmp::Reverse(place.seen));
    let mut bonds: Vec<_> = people.bonds[i].iter().collect();
    bonds.sort_by(|a, b| b.warmth.total_cmp(&a.warmth));
    let bonds = bonds.into_iter().filter(|bond| people.find(bond.id).is_some()).map(|bond| {
        let (who, tie) = (tell.who(bond.id), bond.tie as u8);
        format!(r#"{{"who":{who},"tie":{tie},"warmth":{:.3}}}"#, bond.warmth)
    });
    Some(format!(
        concat!(
            r#"{{"who":{},"band":"{}","age":{},"activity":{},"aboard":{},"goal":{},"since":{},"#,
            r#""needs":{},"stock":{:.2},"health":{:.3},"sick":{},"traits":{},"children":{},"carer":{},"#,
            r#""home":{},"farming":{:.3},"taughtBy":{},"crafts":{},"cargo":{},"#,
            r#""decided":{},"options":{},"places":{},"bonds":{},"events":{}}}"#
        ),
        tell.who(id),
        band_name(seed, band_of(id)),
        people.age_in_days(i, simulation.today()) / 360,
        plan.activity as u8,
        aboard(simulation, i),
        tell.spot(plan.goal),
        tell.day(plan.since),
        needs(&people.bodies[i]),
        people.bodies[i].stock,
        people.bodies[i].health,
        people.bodies[i].sickness(simulation.today()) == Sickness::Ill,
        list(people.traits[i].to_array().iter().map(|value| format!("{value:.3}"))),
        people.dependents(i),
        tell.who(family.carer),
        living.home().map_or("null".into(), |home| tell.home(home)),
        living.farming,
        tell.who(living.taught_by),
        list(living.crafts.iter().map(|skill| format!("{skill:.3}"))),
        living.cargo.load().map_or("null".into(), |(good, units)| {
            format!(r#"{{"good":{},"units":{units:.1}}}"#, good as u8)
        }),
        tell.day(decision.day),
        list(options),
        list(known.into_iter().map(|place| tell.place(place))),
        list(bonds),
        list(people.stories[i].iter().map(|event| tell.event(event))),
    ))
}

/// What somebody is in: 0 on land, 1 in a boat, 2 in a ship, and 3 for a child
/// on board.
pub fn aboard(simulation: &Simulation, i: usize) -> u8 {
    let people = simulation.people();
    match people.aboard(i, simulation.land(), simulation.works()) {
        Vessel::None => 0,
        _ if people.plans[i].activity == Activity::Follow => 3,
        Vessel::Boat => 1,
        Vessel::Ship => 2,
    }
}

impl Teller<'_> {
    pub fn who(&self, id: Id) -> String {
        if id == NOBODY {
            return "null".into();
        }
        format!(r#"{{"id":{id},"name":"{}"}}"#, name(self.seed, id))
    }

    /// Days since the beginning. Negative for founders' births.
    pub fn day(&self, day: u32) -> i64 {
        i64::from(day) - i64::from(self.simulation.today()) + self.simulation.tick() as i64
    }

    /// Where a region's camp is, in cells.
    pub fn spot(&self, region: u32) -> String {
        let [x, y] = self.simulation.land().regions[region as usize].camp;
        format!("[{x},{y}]")
    }

    /// Where someone lives, with its name if it has one.
    fn home(&self, region: usize) -> String {
        let (spot, name) = (self.spot(region as u32), self.settlement(region));
        format!(r#"{{"spot":{spot},"name":{name}}}"#)
    }

    /// The name of a settlement in quotes, or null.
    pub fn settlement(&self, region: usize) -> String {
        let site = &self.simulation.works().sites[region];
        if !site.is_settlement() {
            return "null".into();
        }
        // A river that somebody moved does not rename the places beside it.
        let land = self.simulation.first_land();
        format!(r#""{}""#, place_name(self.seed, land, region, band_of(site.founder)))
    }

    fn option(&self, option: &Choice) -> String {
        let weights = list(option.weights.iter().map(|weight| format!("{weight:.3}")));
        let (activity, goal) = (option.activity as u8, self.spot(option.goal));
        format!(r#"{{"activity":{activity},"goal":{goal},"weights":{weights}}}"#)
    }

    fn place(&self, place: &Place) -> String {
        format!(
            r#"{{"spot":{},"seen":{},"bounty":{:.2},"water":{:.2},"people":{},"toldBy":{},"name":{}}}"#,
            self.spot(place.region - 1),
            self.day(place.seen),
            place.bounty,
            place.water,
            place.people,
            self.who(place.told_by),
            // Only those who have heard of its market know it by name.
            if place.prices.is_known() {
                self.settlement(place.region as usize - 1)
            } else {
                "null".into()
            },
        )
    }

    fn event(&self, event: &Event) -> String {
        // An idea or a building stands where other events name a person.
        let idea = matches!(event.moment, Moment::Devised | Moment::Raised);
        format!(
            r#"{{"day":{},"moment":{},"other":{},"idea":{},"spot":{}}}"#,
            self.day(event.day),
            event.moment as u8,
            if idea { "null".into() } else { self.who(event.other) },
            if idea { event.other.to_string() } else { "null".into() },
            self.spot(event.region),
        )
    }
}

fn needs(body: &Body) -> String {
    let needs = [body.hunger, body.thirst, body.cold, body.fatigue, body.lonely, body.restless];
    list(needs.iter().map(|need| format!("{need:.3}")))
}

pub fn list(items: impl Iterator<Item = String>) -> String {
    let mut text = String::from("[");
    for (i, item) in items.enumerate() {
        let comma = if i > 0 { "," } else { "" };
        let _ = write!(text, "{comma}{item}");
    }
    text.push(']');
    text
}
