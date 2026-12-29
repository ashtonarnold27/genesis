//! Describes a family across the centuries as JSON. The matching type is
//! `Family` in `packages/protocol/src/index.ts`.

use genesis_sim::Simulation;
use genesis_sim::people::name;
use genesis_sim::people::record::{Id, NOBODY};

use crate::citizen::{Teller, list};
use crate::politics;

/// Parents, grandparents and their parents.
const GENERATIONS: u32 = 3;

pub fn describe(simulation: &Simulation, seed: u64, id: Id) -> Option<String> {
    let lineage = &simulation.people().lineage;
    lineage.of(id)?;
    let tell = Teller { simulation, seed };
    let parents = |id: Id| lineage.of(id).map_or([NOBODY; 2], |birth| [birth.mother, birth.father]);
    // Mother and father, then her mother and father, then his, and so on.
    let mut ancestors = Vec::new();
    let mut generation = vec![id];
    for _ in 0..GENERATIONS {
        generation = generation.into_iter().flat_map(parents).collect();
        ancestors.extend(&generation);
    }
    let children: Vec<Id> = lineage.children(id).collect();
    let mut partners: Vec<Id> = Vec::new();
    for child in &children {
        let partner = parents(*child).into_iter().find(|&parent| parent != id);
        let partner = partner.filter(|&partner| partner != NOBODY);
        if let Some(partner) = partner.filter(|partner| !partners.contains(partner)) {
            partners.push(partner);
        }
    }
    // The first mother of the line, who came from beyond the map.
    let mut foremother = id;
    while let Some(birth) = lineage.of(foremother).filter(|birth| birth.mother != NOBODY) {
        foremother = birth.mother;
    }
    let people = |ids: Vec<Id>| list(ids.into_iter().map(|id| tell.relative(id)));
    Some(format!(
        r#"{{"who":{},"ancestors":{},"partners":{},"children":{},"foremother":{},"alive":{}}}"#,
        tell.relative(id),
        people(ancestors),
        people(partners),
        people(children),
        tell.relative(foremother),
        simulation.people().len(),
    ))
}

/// Everyone alive who descends from somebody.
pub fn living_descendants(simulation: &Simulation, id: Id) -> Vec<Id> {
    let lineage = &simulation.people().lineage;
    let mut kin = lineage.descendants(id);
    kin.retain(|&id| lineage.of(id).is_some_and(|birth| birth.is_alive()));
    kin
}

impl Teller<'_> {
    fn relative(&self, id: Id) -> String {
        let lineage = &self.simulation.people().lineage;
        let Some(birth) = lineage.of(id) else { return "null".into() };
        let descendants = lineage.descendants(id);
        let living = living_descendants(self.simulation, id).len();
        let (died, cause) = if birth.is_alive() {
            ("null".into(), "null".into())
        } else {
            (self.day(birth.died).to_string(), birth.cause().to_string())
        };
        let led = match birth.rank() {
            0 => "null".into(),
            rank => {
                let realm = politics::name(self, birth.realm);
                format!(r#"{{"form":{},"name":"{realm}"}}"#, rank - 1)
            }
        };
        format!(
            concat!(
                r#"{{"id":{},"name":"{}","born":{},"died":{},"cause":{},"led":{},"#,
                r#""descendants":{},"living":{}}}"#
            ),
            id,
            name(self.seed, id),
            self.day(birth.born),
            died,
            cause,
            led,
            descendants.len(),
            living,
        )
    }
}
