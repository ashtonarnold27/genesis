//! Browser bindings. This crate only converts types; the rules live elsewhere.
//!
//! Every array is returned as its own typed array rather than a view into
//! WebAssembly memory, so the worker can transfer it to the page and later
//! memory growth cannot invalidate it.

mod banner;
mod citizen;
mod family;
mod politics;
mod settlement;
mod speech;
mod textures;

use std::cell::OnceCell;
use std::collections::BTreeMap;

use banner::Birthplaces;
use genesis_core::math::{length, to_unorm8};
use genesis_core::seed_from_text;
use genesis_sim::civics::Civic;
use genesis_sim::environment::REGION_CELLS;
use genesis_sim::people::Sickness;
use genesis_sim::people::record::band_of;
use genesis_sim::sea::{Vessel, landings};
use genesis_sim::survey::Surveyor;
use genesis_sim::{Act, Command, Deed, ENGINE_VERSION, Simulation};
use genesis_worldgen::{Generator, World, WorldParams};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(js_name = engineVersion)]
pub fn engine_version() -> u32 {
    ENGINE_VERSION
}

/// Generates a world in short steps, so the worker can report progress.
#[wasm_bindgen]
pub struct WorldBuilder {
    generator: Generator,
    world: Option<World>,
}

#[wasm_bindgen]
impl WorldBuilder {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        seed: &str,
        width: usize,
        height: usize,
        plates: usize,
        land_fraction: f32,
        warmth: f32,
        rainfall: f32,
        mountains: f32,
        islands: f32,
    ) -> Self {
        let seed = seed_from_text(seed);
        let params = WorldParams {
            seed,
            width,
            height,
            plates,
            land_fraction,
            warmth,
            rainfall,
            mountains,
            islands,
        };
        Self { generator: Generator::new(params), world: None }
    }

    /// Does one step of work. Returns true once the world is finished.
    pub fn advance(&mut self) -> bool {
        if self.world.is_none() {
            self.world = self.generator.advance();
        }
        self.world.is_some()
    }

    pub fn stage(&self) -> u8 {
        self.generator.stage() as u8
    }

    pub fn progress(&self) -> f32 {
        if self.world.is_some() { 1.0 } else { self.generator.progress() }
    }

    /// Hands over the finished world, ready to run.
    pub fn finish(self) -> Result<Engine, JsError> {
        let world = self.world.ok_or_else(|| JsError::new("the world is not finished"))?;
        let origin = Simulation::new(&world);
        drop(world);
        let (simulation, surveyor) = (origin.clone(), Surveyor::default());
        Ok(Engine { simulation, origin, surveyor, surveyed: 0, birthplaces: OnceCell::new() })
    }
}

/// Paths fainter than this are not worth drawing.
const SEEN: f32 = 0.08;

/// A finished world and its running simulation.
#[wasm_bindgen]
pub struct Engine {
    /// The first day, kept so that going back in time is quick.
    origin: Simulation,
    simulation: Simulation,
    surveyor: Surveyor,
    /// The land that the surveyor's routes were found on.
    surveyed: u64,
    birthplaces: OnceCell<Birthplaces>,
}

#[wasm_bindgen]
impl Engine {
    pub fn width(&self) -> usize {
        self.simulation.world().elevation.width()
    }

    pub fn height(&self) -> usize {
        self.simulation.world().elevation.height()
    }

    /// Fingerprint of the generated world, as 16 hexadecimal digits.
    #[wasm_bindgen(js_name = worldHash)]
    pub fn world_hash(&self) -> String {
        format!("{:016x}", self.origin.world().hash())
    }

    /// Fingerprint of the running simulation, as 16 hexadecimal digits.
    #[wasm_bindgen(js_name = stateHash)]
    pub fn state_hash(&self) -> String {
        format!("{:016x}", self.simulation.hash())
    }

    /// Half floats: elevation in km, slope east, slope south, shore distance.
    #[wasm_bindgen(js_name = terrainTexture)]
    pub fn terrain_texture(&self) -> Vec<u16> {
        textures::terrain(self.simulation.world())
    }

    /// Bytes: temperature, rainfall, sunlight, exposure.
    #[wasm_bindgen(js_name = climateTexture)]
    pub fn climate_texture(&self) -> Vec<u8> {
        textures::climate(self.simulation.world())
    }

    pub fn elevation(&self) -> Vec<f32> {
        self.simulation.world().elevation.data().to_vec()
    }

    pub fn temperature(&self) -> Vec<f32> {
        self.simulation.world().temperature.data().to_vec()
    }

    pub fn rainfall(&self) -> Vec<f32> {
        self.simulation.world().rainfall.data().to_vec()
    }

    pub fn discharge(&self) -> Vec<f32> {
        self.simulation.world().discharge.data().to_vec()
    }

    pub fn biome(&self) -> Vec<u8> {
        self.simulation.world().biome.data().to_vec()
    }

    pub fn plate(&self) -> Vec<u8> {
        self.simulation.world().plate.data().to_vec()
    }

    /// `x, y, discharge` for each river point.
    #[wasm_bindgen(js_name = riverPoints)]
    pub fn river_points(&self) -> Vec<f32> {
        self.simulation.world().rivers.points.clone()
    }

    #[wasm_bindgen(js_name = riverLengths)]
    pub fn river_lengths(&self) -> Vec<u32> {
        self.simulation.world().rivers.lengths.clone()
    }

    /// The line that water follows from a cell to the sea, as `x, y` pairs.
    pub fn downstream(&self, cell: usize) -> Vec<f32> {
        let crossing =
            |&i: &u32| <[f32; 2]>::from(self.simulation.world().rivers.crossings[i as usize]);
        self.simulation.world().downstream(cell).iter().flat_map(crossing).collect()
    }

    // The simulation.

    pub fn advance(&mut self, days: u32) {
        self.simulation.advance(u64::from(days));
    }

    /// Days since the beginning. A double is exact for 24 trillion years.
    pub fn tick(&self) -> f64 {
        self.simulation.tick() as f64
    }

    #[wasm_bindgen(js_name = setClimate)]
    pub fn set_climate(&mut self, warmth: f32, rainfall: f32) {
        self.simulation.apply(Command::SetClimate { warmth, rainfall });
    }

    #[wasm_bindgen(js_name = climateWarmth)]
    pub fn climate_warmth(&self) -> f32 {
        self.simulation.environment().warmth()
    }

    #[wasm_bindgen(js_name = climateRainfall)]
    pub fn climate_rainfall(&self) -> f32 {
        self.simulation.environment().rainfall()
    }

    #[wasm_bindgen(js_name = regionsWide)]
    pub fn regions_wide(&self) -> usize {
        self.simulation.environment().width()
    }

    #[wasm_bindgen(js_name = regionsHigh)]
    pub fn regions_high(&self) -> usize {
        self.simulation.environment().height()
    }

    /// Bytes per region: snow, greenness, soil water, temperature departure.
    pub fn weather(&self) -> Vec<u8> {
        self.simulation.environment().view()
    }

    // The people.

    /// `id, x, y, activity` for everyone alive, ordered by id.
    pub fn people(&self) -> Vec<f32> {
        let people = self.simulation.people();
        let mut out = Vec::with_capacity(people.len() * 5);
        for (i, body) in people.bodies.iter().enumerate() {
            let activity = f32::from(people.plans[i].activity as u8);
            // The boat is drawn for whoever sails it.
            let aboard = f32::from(citizen::aboard(&self.simulation, i));
            out.extend([people.ids[i] as f32, body.x, body.y, activity, aboard]);
        }
        out
    }

    /// Bytes per region: wild food, people (five steps each), fields (one step
    /// for six plots), trade (one step for 20 days of food).
    pub fn life(&self) -> Vec<u8> {
        let (ecology, people) = (self.simulation.ecology(), self.simulation.people());
        let works = self.simulation.works();
        let crowd = people.crowd().iter().enumerate();
        crowd
            .flat_map(|(region, &people)| {
                let fields = (works.sites[region].fields / 6.0).min(255.0) as u8;
                let trade = (works.sites[region].commerce.volume() / 20.0).ceil().min(255.0) as u8;
                [ecology.view(region), people.saturating_mul(5).min(255) as u8, fields, trade]
            })
            .collect()
    }

    /// Twenty-one numbers for each completed year: people alive, births, deaths
    /// from hunger, thirst, cold, injury, illness, age, plague, disaster,
    /// war and the sea, regions lived in, settlements, farmers, worth of trade,
    /// people known for a craft, realms, ideas, voyages and languages.
    pub fn history(&self) -> Vec<u32> {
        let years = self.simulation.people().history.iter();
        years
            .flat_map(|year| {
                let place =
                    [year.regions, year.settlements, year.farmers, year.traded, year.crafters];
                let place = place.into_iter().chain([
                    year.realms,
                    year.ideas,
                    year.voyages,
                    year.languages,
                ]);
                [year.alive, year.births].into_iter().chain(year.deaths).chain(place)
            })
            .collect()
    }

    /// `region, x, y, people, homes, fields, sown, growth, named, realm,
    /// buildings` for each place
    /// that people have worked on, ordered by region.
    pub fn sites(&self) -> Vec<f32> {
        let (land, crowd) = (self.simulation.land(), self.simulation.people().crowd());
        let sites = self.simulation.works().sites.iter().enumerate();
        sites
            .filter(|(_, site)| site.is_used())
            .flat_map(|(region, site)| {
                let [x, y] = land.regions[region].camp;
                let people = f32::from(crowd[region]);
                let realm = self.simulation.realms().find(site.realm);
                let realm = realm.map_or(0.0, |realm| realm.id as f32);
                let named = f32::from(u8::from(site.is_settlement()));
                // One bit for each common building that stands.
                let built = Civic::ALL.into_iter().filter(|&civic| site.has(civic));
                let built = built.fold(0, |all, civic| all | 1 << civic as u32) as f32;
                let work = [site.homes, site.fields, site.sown, site.growth, named, realm, built];
                [region as f32, x, y, people].into_iter().chain(work)
            })
            .collect()
    }

    /// The name of the settlement in a region, or nothing if there is none.
    #[wasm_bindgen(js_name = settlementName)]
    pub fn settlement_name(&self, region: usize) -> Option<String> {
        let site = self.simulation.works().sites.get(region)?;
        let band = band_of(site.founder);
        site.is_settlement().then(|| self.simulation.place_name(region, band))
    }

    /// One region's works as JSON, or nothing if there are none.
    pub fn site(&self, region: usize) -> Option<String> {
        settlement::describe(&self.simulation, region)
    }

    /// `x, y, quality` for each point of each road.
    #[wasm_bindgen(js_name = roadPoints)]
    pub fn road_points(&mut self) -> Vec<f32> {
        let key = self.simulation.land_key();
        if key != self.surveyed {
            (self.surveyor, self.surveyed) = (Surveyor::default(), key);
        }
        let (land, mut points) = (self.simulation.land(), Vec::new());
        for road in self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN) {
            let route = self.surveyor.route(self.simulation.world(), land, road.from, road.to);
            points.extend(route.iter().flat_map(|&[x, y]| [x, y, road.quality]));
        }
        points
    }

    /// Points in each road, in the order of `road_points`.
    #[wasm_bindgen(js_name = roadLengths)]
    pub fn road_lengths(&mut self) -> Vec<u32> {
        let land = self.simulation.land();
        let roads = self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN);
        roads
            .map(|road| {
                self.surveyor.route(self.simulation.world(), land, road.from, road.to).len() as u32
            })
            .collect()
    }

    /// `x, y, x, y, quality, freight` for each lane over water that is in use,
    /// from shore to shore.
    pub fn lanes(&self) -> Vec<f32> {
        let land = self.simulation.land();
        let lanes = self.simulation.roads().sea_lanes().filter(|lane| lane.quality > SEEN);
        lanes
            .flat_map(|lane| {
                let [a, b] = landings(land, lane.from, lane.to);
                [a[0], a[1], b[0], b[1], lane.quality, lane.freight]
            })
            .collect()
    }

    /// `x, y, towards x, towards y, people, ships` for the harbour of each
    /// settlement that has one. The jetty runs out along the busiest lane.
    pub fn harbours(&self) -> Vec<f32> {
        let (land, works) = (self.simulation.land(), self.simulation.works());
        let crowd = self.simulation.people().crowd();
        let mut busiest: BTreeMap<usize, (f32, usize)> = BTreeMap::new();
        for lane in self.simulation.roads().sea_lanes().filter(|lane| lane.quality > SEEN) {
            for (here, there) in [(lane.from, lane.to), (lane.to, lane.from)] {
                let best = busiest.entry(here).or_default();
                if lane.quality > best.0 {
                    *best = (lane.quality, there);
                }
            }
        }
        busiest
            .into_iter()
            .filter(|&(region, _)| works.sites[region].is_settlement())
            .flat_map(|(region, (_, there))| {
                let [from, to] = landings(land, region, there);
                let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
                let far = length(dx, dy).max(1e-3);
                let ships = Vessel::of(works.sites[region].ideas) == Vessel::Ship;
                let people = f32::from(crowd[region]);
                [from[0], from[1], dx / far, dy / far, people, f32::from(u8::from(ships))]
            })
            .collect()
    }

    /// Every realm as JSON.
    pub fn realms(&self) -> String {
        let birthplaces = self.birthplaces.get_or_init(|| Birthplaces::new(&self.origin));
        politics::realms(&self.teller(), birthplaces)
    }

    /// What is told of the realms so far, oldest first, as JSON.
    pub fn annals(&self) -> String {
        politics::annals(&self.teller())
    }

    /// Seven numbers for each place with people: `region, x, y, people,
    /// language` and two for a colour. Languages count from one, largest first.
    pub fn speech(&self) -> Vec<f32> {
        speech::places(&self.simulation)
    }

    /// The larger languages as JSON, in the same order.
    pub fn languages(&self) -> String {
        speech::describe(&self.teller())
    }

    fn teller(&self) -> citizen::Teller<'_> {
        citizen::Teller { simulation: &self.simulation }
    }

    /// Worth of the goods carried along each road lately, in the same order.
    #[wasm_bindgen(js_name = roadFreight)]
    pub fn road_freight(&self) -> Vec<f32> {
        let land = self.simulation.land();
        let roads = self.simulation.roads().stretches(land).filter(|road| road.quality > SEEN);
        roads.map(|road| road.freight).collect()
    }

    /// One person as JSON, or nothing if they are not alive.
    pub fn citizen(&self, id: u32) -> Option<String> {
        citizen::describe(&self.simulation, id)
    }

    /// The family of somebody who lived at some time, as JSON.
    pub fn family(&self, id: u32) -> Option<String> {
        family::describe(&self.simulation, id)
    }

    /// Ids of everyone alive who descends from somebody, in order.
    pub fn descendants(&self, id: u32) -> Vec<u32> {
        family::living_descendants(&self.simulation, id)
    }

    /// `day, kind` and four numbers for each command so far, oldest first. For
    /// kind 0 the numbers are warmth and rainfall. Others are a `Deed` with
    /// `x, y, radius, strength`.
    pub fn log(&self) -> Vec<f64> {
        let entries = self.simulation.log().iter();
        entries
            .flat_map(|entry| {
                let (kind, numbers) = entry.command.to_code();
                [entry.tick as f64, f64::from(kind)].into_iter().chain(numbers.map(f64::from))
            })
            .collect()
    }

    // Acting on the world.

    /// Does something to one place. Returns how many died, homes lost and how
    /// many people were reached.
    pub fn act(&mut self, kind: u32, x: f32, y: f32, radius: f32, strength: f32) -> Vec<f32> {
        let Some(deed) = Deed::from_code(kind) else { return vec![0.0; 3] };
        let act = Act { deed, x, y, radius, strength };
        let toll = self.simulation.apply(Command::Act(act));
        vec![toll.dead as f32, toll.homes, toll.touched as f32]
    }

    /// Works out what changes to the land lead to. Until then, geography is
    /// what it was before them.
    pub fn refresh(&mut self) {
        self.simulation.refresh();
    }

    /// Differs whenever the land does.
    #[wasm_bindgen(js_name = landKey)]
    pub fn land_key(&self) -> String {
        format!("{:016x}", self.simulation.land_key())
    }

    /// Part of the terrain texture as it looks while somebody is still at it.
    #[wasm_bindgen(js_name = terrainPatch)]
    pub fn terrain_patch(&self, left: usize, top: usize, width: usize, height: usize) -> Vec<u16> {
        textures::patch(&self.simulation, left, top, width, height)
    }

    /// Bytes per region: fire, burnt ground, people who are ill (ten steps
    /// each), and how rough it blows.
    pub fn hazards(&self) -> Vec<u8> {
        let (fires, people) = (self.simulation.fires(), self.simulation.people());
        let today = self.simulation.today();
        let mut ill = vec![0_u8; fires.fire.len()];
        for (body, plan) in people.bodies.iter().zip(&people.plans) {
            if body.sickness(today) == Sickness::Ill {
                let count = &mut ill[plan.here as usize];
                *count = count.saturating_add(10);
            }
        }
        let gales = self.simulation.environment().gales().data();
        let regions = fires.fire.iter().zip(&fires.scar).zip(ill).zip(gales);
        regions
            .flat_map(|(((&fire, &scar), ill), &gale)| {
                [to_unorm8(fire), to_unorm8(scar), ill, to_unorm8(gale)]
            })
            .collect()
    }

    /// Everyone who is ill with the plague today.
    #[wasm_bindgen(js_name = countIll)]
    pub fn count_ill(&self) -> u32 {
        self.simulation.people().count_ill(self.simulation.today())
    }

    /// Dust in the air that keeps out the sun, from 0 to 1.
    pub fn dust(&self) -> f32 {
        self.simulation.environment().dust()
    }

    /// `x, y, radius, days, warmth, rain` for each spell of unusual weather.
    /// Lengths are in cells, and rain above 1 is more than usual.
    pub fn spells(&self) -> Vec<f32> {
        let cells = REGION_CELLS as f32;
        let spells = self.simulation.environment().spells().iter();
        spells
            .flat_map(|spell| {
                let [x, y, radius] = [spell.x, spell.y, spell.radius].map(|v| v * cells);
                [x, y, radius, spell.days as f32, spell.warmth, spell.rainfall]
            })
            .collect()
    }

    pub fn snapshot(&self) -> Vec<u8> {
        self.simulation.snapshot()
    }

    /// Continues from a snapshot of this same world.
    pub fn restore(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        self.simulation = Simulation::restore_from(&self.origin, bytes)?;
        Ok(())
    }
}
