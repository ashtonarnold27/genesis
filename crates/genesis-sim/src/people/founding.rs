//! The first people: a few bands of young families, far apart.

use genesis_core::math::bump;
use genesis_core::{Rng, Stream};

use super::mind::Scene;
use super::record::*;
use super::tongue::Tongue;
use super::{Birth, People, YEAR};
use crate::market::Prices;
use crate::sea::Vessel;

const COUPLES: usize = 8;
/// Bands begin at least this many regions apart where the land allows.
const APART: f32 = 22.0;
/// A home needs this many regions within walking distance.
const ROOM: usize = 40;

impl People {
    pub(super) fn found(&mut self, seed: u64, scene: &Scene<'_>) {
        for (band, home) in choose_homes(seed, scene).into_iter().enumerate() {
            let rng = Stream::new(seed, "founders").rng(band as u64);
            self.settle(rng, seed, scene, band as u32, home);
        }
        self.gather();
    }

    /// A new band arrives from beyond the edge of the map.
    pub(crate) fn welcome(&mut self, seed: u64, scene: &Scene<'_>, home: usize) -> u32 {
        let before = self.len();
        // The five founding bands leave room for three more kinds of names.
        let band = BANDS + self.born_so_far % (8 - BANDS);
        let rng = Stream::new(seed, "newcomers").rng(u64::from(self.born_so_far));
        self.settle(rng, seed, scene, band, home);
        self.gather();
        (self.len() - before) as u32
    }

    fn settle(&mut self, mut rng: Rng, seed: u64, scene: &Scene<'_>, band: u32, home: usize) {
        let camp = scene.land.regions[home].camp;
        let tongue = Tongue::of_band(seed, band);
        // Every band leans its own way, so peoples differ from the start.
        let leaning: [f32; 5] = std::array::from_fn(|_| rng.range(0.3, 0.7));
        let first = self.len();
        let mut parents = Vec::new();
        for person in 0..COUPLES * 2 {
            let traits = Traits::from_array(
                leaning.map(|lean| (lean + rng.range(-0.3, 0.3)).clamp(0.0, 1.0)),
            );
            let id = self.next_id(band);
            parents.push(id);
            let age = rng.range(18.0, 33.0) * YEAR as f32;
            let family = Family {
                born: scene.today - age as u32,
                bearer: person % 2 == 0,
                last_birth: scene.today - (rng.unit() * 3.0 * YEAR as f32) as u32,
                ..Family::default()
            };
            self.arrive(id, camp, home, traits, tongue, family, Bonds::default(), scene.today);
        }
        for couple in 0..COUPLES {
            let (a, b) = (first + couple * 2, first + couple * 2 + 1);
            for (one, two) in [(a, b), (b, a)] {
                let partner = self.ids[two];
                self.families[one].partner = partner;
                self.bonds[one].add(Bond { id: partner, warmth: 0.85, tie: Tie::Partner });
            }
            // One child each, and a friendship with the next couple along.
            let id = self.next_id(band);
            let mix = std::array::from_fn(|k| {
                let (a, b) = (self.traits[a].to_array()[k], self.traits[b].to_array()[k]);
                (0.5 * (a + b) + rng.range(-0.12, 0.12)).clamp(0.0, 1.0)
            });
            let family = Family {
                born: scene.today - (rng.range(2.5, 10.0) * YEAR as f32) as u32,
                bearer: rng.unit() < 0.5,
                carer: self.ids[a],
                ..Family::default()
            };
            let mut bonds = Bonds::default();
            for parent in [a, b] {
                bonds.add(Bond { id: self.ids[parent], warmth: 0.9, tie: Tie::Parent });
                self.bonds[parent].add(Bond { id, warmth: 0.9, tie: Tie::Child });
            }
            self.arrive(
                id,
                camp,
                home,
                Traits::from_array(mix),
                tongue,
                family,
                bonds,
                scene.today,
            );

            let next = (couple + 1) % COUPLES;
            for side in 0..2 {
                let (one, two) = (couple * 2 + side, next * 2 + side);
                self.bonds[first + one].warm(parents[two], 0.5);
                self.bonds[first + two].warm(parents[one], 0.5);
            }
        }
        // They know their home, and the land around it.
        for memory in &mut self.memories[first..] {
            let near = scene.land.ways(home).map(|(region, _)| region);
            for region in std::iter::once(home).chain(near) {
                let place = Place {
                    region: region as u32 + 1,
                    seen: scene.today,
                    bounty: scene.bounty(region, 0.0, Vessel::None),
                    water: scene.water(region),
                    people: 0.0,
                    told_by: NOBODY,
                    prices: Prices::default(),
                };
                memory.learn(place, scene.today);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn arrive(
        &mut self,
        id: Id,
        camp: [f32; 2],
        home: usize,
        traits: Traits,
        tongue: Tongue,
        family: Family,
        bonds: Bonds,
        today: u32,
    ) {
        let body = Body { x: camp[0], y: camp[1], stock: 10.0, health: 1.0, ..Body::default() };
        let plan = Plan {
            activity: if family.carer == NOBODY { Activity::Rest } else { Activity::Follow },
            here: home as u32,
            goal: home as u32,
            next: home as u32,
            since: today,
        };
        let parent = |n: usize| {
            bonds.iter().filter(|b| b.tie == Tie::Parent).nth(n).map_or(NOBODY, |b| b.id)
        };
        self.lineage
            .add(id, Birth::new(parent(0), parent(1), family.born, band_of(id), tongue.sounds()));
        self.admit(id, body, traits, tongue, family, plan, bonds);
    }
}

/// The kindest places in the world, spread out, on land with room to roam.
fn choose_homes(seed: u64, scene: &Scene<'_>) -> Vec<usize> {
    let land = scene.land;
    let luck = Stream::new(seed, "homes");
    let room = room_to_roam(scene);
    let kindness: Vec<f32> = (0..land.regions.len())
        .map(|i| {
            let region = &land.regions[i];
            if room[i] < ROOM || !region.fresh_water {
                return 0.0;
            }
            let food = region.plants / 5.0 + region.game / 1200.0 + region.fish / 900.0;
            let mild = bump(scene.environment.usual_temperature(i) - 19.0, 20.0);
            food * mild * (0.7 + 0.6 * luck.unit(i as u64, 0))
        })
        .collect();
    let mut homes: Vec<usize> = Vec::new();
    for _ in 0..BANDS {
        let score = |i: usize| {
            let nearest = homes.iter().map(|&home| land.distance(home, i)).fold(APART, f32::min);
            kindness[i] * (nearest / APART) * (nearest / APART)
        };
        let best = (0..kindness.len()).fold(0, |a, b| if score(b) > score(a) { b } else { a });
        if score(best) <= 0.0 {
            break;
        }
        homes.push(best);
    }
    homes
}

/// Regions that can be walked to from each region, itself included.
fn room_to_roam(scene: &Scene<'_>) -> Vec<usize> {
    let count = scene.land.regions.len();
    let mut room = vec![0; count];
    let mut seen = vec![false; count];
    for start in 0..count {
        if seen[start] || !scene.land.regions[start].is_habitable() {
            continue;
        }
        seen[start] = true;
        let mut found = vec![start];
        let mut at = 0;
        while at < found.len() {
            for (next, _) in scene.land.ways(found[at]) {
                if !seen[next] {
                    seen[next] = true;
                    found.push(next);
                }
            }
            at += 1;
        }
        for &region in &found {
            room[region] = found.len();
        }
    }
    room
}
