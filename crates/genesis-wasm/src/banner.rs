//! What sets the place apart where a realm began. The page draws the realm's
//! banner from this.
//!
//! Everything here is read from the world as it was made, so a banner stays
//! the same for as long as its realm lasts, whatever happens to the land. It
//! also means that all places can be ranked once.

use genesis_sim::Simulation;
use genesis_sim::realms::Realm;

/// The order of traits is part of the page protocol: `EMBLEMS`.
const TRAITS: usize = 10;

/// For every region and trait, the share of all liveable places that have less
/// of it, from 0 to 1. What everywhere has says nothing about a place, so a
/// river in a dry world counts for more than a river in a wet one.
pub struct Birthplaces(Vec<[f32; TRAITS]>);

impl Birthplaces {
    /// `origin` is the simulation on its first day.
    pub fn new(origin: &Simulation) -> Self {
        let regions = &origin.land().regions;
        let mut places: Vec<(usize, [f32; TRAITS])> = (0..regions.len())
            .filter(|&i| regions[i].is_habitable())
            .map(|i| (i, traits(origin, i)))
            .collect();
        let mut marks = vec![[0.0; TRAITS]; regions.len()];
        for k in 0..TRAITS {
            places.sort_unstable_by(|(_, a), (_, b)| a[k].total_cmp(&b[k]));
            let mut before = 0;
            // Places that have equally much share the middle of their ranks.
            for alike in places.chunk_by(|(_, a), (_, b)| a[k] == b[k]) {
                let middle = before as f32 + 0.5 * alike.len() as f32;
                for &(i, _) in alike {
                    marks[i][k] = middle / places.len() as f32;
                }
                before += alike.len();
            }
        }
        Self(marks)
    }

    /// Where a realm comes from, as JSON.
    pub fn describe(&self, simulation: &Simulation, realm: &Realm) -> String {
        let (region, band) = Realm::named_after(realm.name);
        format!(
            r#"{{"band":{band},"people":"{}","marks":[{}]}}"#,
            simulation.band_name(band),
            self.0[region].map(|mark| format!("{mark:.3}")).join(",")
        )
    }
}

fn traits(origin: &Simulation, i: usize) -> [f32; TRAITS] {
    let (land, world) = (origin.land(), origin.world());
    let region = &land.regions[i];
    let [x, y] = region.camp.map(|at| at as usize);
    let camp = world.temperature.index_of(x, y);
    let warmth = world.temperature[camp];
    [
        f32::from(land.is_by_the_sea(i)),
        region.fish,
        region.wood,
        region.game,
        region.fertility,
        origin.works().lodes[i],
        world.elevation[camp],
        -warmth,
        warmth,
        f32::from(region.fresh_water),
    ]
}

#[cfg(test)]
mod tests {
    use genesis_worldgen::{World, WorldParams};

    use super::*;

    #[test]
    fn marks_are_ranks_among_places_where_people_can_live() {
        let world =
            World::generate(WorldParams { width: 256, height: 160, ..WorldParams::new(11) });
        let origin = Simulation::new(&world);
        let Birthplaces(marks) = Birthplaces::new(&origin);
        let regions = &origin.land().regions;
        let places: Vec<usize> =
            (0..regions.len()).filter(|&i| regions[i].is_habitable()).collect();
        for k in 0..TRAITS {
            // Ranks average to one half, however many places are alike.
            let mean = places.iter().map(|&i| marks[i][k]).sum::<f32>() / places.len() as f32;
            assert!((mean - 0.5).abs() < 1e-3, "trait {k} averages {mean}");
            for pair in places.windows(2) {
                let [a, b] = [traits(&origin, pair[0])[k], traits(&origin, pair[1])[k]];
                assert_eq!(a.partial_cmp(&b), marks[pair[0]][k].partial_cmp(&marks[pair[1]][k]));
            }
        }
    }
}
