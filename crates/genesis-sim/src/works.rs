//! What people make of the land: fields, stores of food, and homes.
//!
//! Work belongs to a place, not to a person. A field is worth staying for, a
//! full store draws the hungry, and worn-out soil sends people away, so
//! villages appear, grow and are abandoned without any rule that says so.
//!
//! Food is in days for one adult. A plot is what feeds somebody for two weeks.

use genesis_core::math::smoothstep;

use crate::civics::{CIVICS, Civic};
use crate::codec::{Fields, Reader, SnapshotError};
use crate::crafts::find_lodes;
use crate::environment::Environment;
use crate::ideas::{Idea, Ideas};
use crate::land::{Land, Region};
use crate::market::{Commerce, GOODS, Good, Market};
use crate::people::record::{Id, NOBODY};
use crate::people::tongue::Tongue;

/// Food from one plot of the best land.
const PLOT_YIELD: f32 = 16.0;
/// The most plots that a region of good land can hold.
const ROOM_FOR_FIELDS: f32 = 1500.0;
/// Plots that one person can harvest, sow or clear in a day.
const HARVEST: f32 = 0.9;
const SOW: f32 = 0.8;
const CLEAR: f32 = 0.32;
/// Days of good growing weather between sowing and harvest.
const GROWING_DAYS: f32 = 95.0;
/// Share of the soil's strength that a harvest takes.
const HARVEST_TOLL: f32 = 0.16;
const SOIL_REST: f32 = 0.000_75;
/// A day of building, in homes.
const BUILD: f32 = 0.022;
/// People that one home shelters, and the food it keeps dry.
pub const HOUSEHOLD: f32 = 5.0;
const STORE_PER_HOME: f32 = 2200.0;
/// A place with this many homes is a settlement, and gets a name.
const SETTLEMENT: f32 = 3.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Site {
    /// Day it became a settlement, counted like birthdays. Zero if it is not.
    pub founded: u32,
    /// Whoever finished the home that made it one.
    pub founder: Id,
    /// Plots cleared, and how many of them hold a crop.
    pub fields: f32,
    pub sown: f32,
    /// How far along the crop is. Ripe at 1.
    pub growth: f32,
    /// How much the land has given up, from 0 (fresh) to 1 (spent).
    pub wear: f32,
    pub store: f32,
    pub homes: f32,
    /// Timber, ore, tools and cloth, in the order of `Good`.
    pub goods: [f32; GOODS - 1],
    pub market: Market,
    pub commerce: Commerce,
    /// What its people have found out.
    pub ideas: Ideas,
    /// The realm it belongs to, or zero.
    pub realm: u32,
    /// Whoever its people look up to most.
    pub leader: Id,
    /// How close it is to leaving its realm, from 0 to 1.
    pub unrest: f32,
    /// How close it is to falling to an attacker, from 0 to 1.
    pub siege: f32,
    /// Food that came from towns under it in the last month, or went to the
    /// town above it if this is less than zero.
    pub tribute: f32,
    /// How much of each common building stands, from 0 to 1.
    pub civics: [f32; CIVICS],
    /// What is spoken here. It stays with the ruins, and gives them their name.
    pub tongue: Tongue,
    /// How its founder spoke on the day it became a settlement.
    pub first_sounds: u32,
}

/// The most useful thing to do in the fields today.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FieldWork {
    Harvest,
    Sow,
    Clear,
}

impl Site {
    pub fn is_used(&self) -> bool {
        self.fields > 0.0 || self.homes > 0.0 || self.store > 0.0 || self.has_goods()
    }

    /// Whether there is anything here that a snapshot has to hold.
    fn is_noted(&self) -> bool {
        self.is_used() || self.tongue != Tongue::default()
    }

    fn has_goods(&self) -> bool {
        self.goods.iter().any(|&units| units > 0.0)
    }

    pub fn is_settlement(&self) -> bool {
        self.founded > 0
    }

    pub fn is_ripe(&self) -> bool {
        self.sown > 0.0 && self.growth >= 1.0
    }

    /// Food that one plot will bring.
    pub fn plot(&self, region: &Region) -> f32 {
        let watered =
            if region.fresh_water { self.ideas.times(Idea::Irrigation, 1.25) } else { 1.0 };
        PLOT_YIELD * region.fertility * (1.0 - self.wear) * watered
    }

    /// Food in store and on the way.
    pub fn supply(&self, region: &Region) -> f32 {
        self.store + 0.6 * self.sown * self.plot(region)
    }

    /// Food that leaves in a year, by the look of the last year or two.
    pub fn exports(&self) -> f32 {
        0.72 * (-self.commerce.balance[Good::Food as usize]).max(0.0)
            + 12.0 * (-self.tribute).max(0.0)
    }

    /// Share of these people who have a roof.
    pub fn shelter(&self, people: f32) -> f32 {
        (self.homes * HOUSEHOLD / people.max(1.0)).min(1.0)
    }

    /// What there is to do in the fields, and the food a day of it brings in
    /// the end. `growing` is how well crops would grow now.
    pub fn work(&self, region: &Region, growing: f32) -> Option<(FieldWork, f32)> {
        if self.is_ripe() {
            return Some((FieldWork::Harvest, HARVEST * self.plot(region)));
        }
        if region.fertility < 0.15 {
            return None;
        }
        // What is sown late never ripens, so sowing ends when growth begins.
        let early = self.sown == 0.0 || self.growth < 0.3;
        if early && growing > 0.35 && self.sown + 0.5 < self.fields {
            return Some((FieldWork::Sow, 0.5 * SOW * self.plot(region)));
        }
        let room = ROOM_FOR_FIELDS * region.land * region.fertility;
        let fresh = PLOT_YIELD * region.fertility;
        (self.fields < room).then_some((FieldWork::Clear, 0.75 * CLEAR * fresh))
    }

    /// Does a day of field work.
    pub fn till(&mut self, region: &Region, work: FieldWork, skill: f32) {
        let skill = skill * self.ideas.times(Idea::Plough, 1.3);
        match work {
            FieldWork::Harvest => {
                let plots = (HARVEST * skill).min(self.sown);
                self.store += plots * self.plot(region);
                self.sown -= plots;
                self.wear += HARVEST_TOLL * (1.0 - self.wear) * plots / self.fields.max(1.0);
                if self.sown < 0.01 {
                    (self.sown, self.growth) = (0.0, 0.0);
                }
            }
            FieldWork::Sow => {
                let plots = (SOW * skill).min(self.fields - self.sown).max(0.0);
                // Later plots hold back the whole crop a little.
                self.growth *= self.sown / (self.sown + plots).max(0.01);
                self.sown += plots;
            }
            FieldWork::Clear => {
                let plots = CLEAR * skill * (1.0 - 0.45 * region.wood);
                // New ground is fresh, which dilutes the wear of the old.
                self.wear *= self.fields / (self.fields + plots);
                self.fields += plots;
            }
        }
    }

    /// Does a day of building. Returns true if this founds a settlement.
    pub fn build(&mut self, region: &Region, skill: f32, builder: Id, today: u32) -> bool {
        let wood = self.use_timber(region.wood);
        self.homes += BUILD * skill * (0.55 + 0.45 * wood);
        let founded = !self.is_settlement() && self.homes >= SETTLEMENT;
        if founded {
            (self.founded, self.founder) = (today, builder);
        }
        founded
    }

    /// Takes up to `wanted` out of the store.
    pub fn draw(&mut self, wanted: f32) -> f32 {
        let taken = wanted.clamp(0.0, self.store);
        self.store -= taken;
        taken
    }

    fn step(&mut self, growing: f32, temperature: f32, people: u16) {
        if self.sown > 0.0 {
            if self.growth < 1.0 {
                self.growth = (self.growth + growing / GROWING_DAYS).min(1.0);
            } else {
                // A ripe crop does not wait for ever.
                self.sown *= 0.988;
            }
            if temperature < -3.0 {
                self.sown *= 0.95;
            }
            if self.sown < 0.05 {
                (self.sown, self.growth) = (0.0, 0.0);
            }
        }
        // Soil recovers fastest where nothing is growing.
        let resting = 1.0 - 0.6 * self.sown / self.fields.max(1.0);
        self.wear = (self.wear - SOIL_REST * resting).max(0.0);

        // Pots keep out damp and mice.
        let dry = (self.homes * STORE_PER_HOME + 300.0)
            * self.ideas.times(Idea::Pottery, 1.5)
            * self.with(Civic::Granary, 1.5);
        self.store -= self.ideas.times(Idea::Pottery, 0.4)
            * self.with(Civic::Granary, 0.4)
            * 0.000_5
            * self.store
            + 0.012 * (self.store - dry).max(0.0);

        self.spend(temperature, f32::from(people));

        // Empty places fall down and grow over.
        let lived_in = people > 0;
        self.homes *= 1.0
            - self.ideas.times(Idea::Masonry, 0.4)
                * if lived_in { 1.0 / 18000.0 } else { 1.0 / 3600.0 };
        if !lived_in {
            self.civics.iter_mut().for_each(|built| *built = (*built - 1.0 / 7200.0).max(0.0));
        }
        self.fields *= 1.0 - if lived_in { 1.0 / 7200.0 } else { 1.0 / 2000.0 };
        self.sown = self.sown.min(self.fields);
        if !lived_in && self.fields < 1.0 && self.homes < 0.3 {
            *self = Self::default();
        }
    }

    fn visit(&mut self, f: &mut impl Fields) {
        f.number(&mut self.founded);
        f.number(&mut self.founder);
        f.number(&mut self.ideas.0);
        f.number(&mut self.realm);
        f.number(&mut self.leader);
        for value in [
            &mut self.fields,
            &mut self.sown,
            &mut self.growth,
            &mut self.wear,
            &mut self.store,
            &mut self.homes,
            &mut self.unrest,
            &mut self.siege,
            &mut self.tribute,
        ] {
            f.float(value);
        }
        self.goods.iter_mut().for_each(|units| f.float(units));
        self.civics.iter_mut().for_each(|built| f.float(built));
        self.tongue.visit(f);
        f.number(&mut self.first_sounds);
        self.market.visit(f);
        self.commerce.visit(f);
    }

    /// Whether a site read from a snapshot could have come from the rules.
    fn is_sound(&self, regions: usize) -> bool {
        let amounts = [self.fields, self.sown, self.growth, self.wear, self.store, self.homes];
        amounts.iter().chain(&self.goods).all(|amount| (0.0..1e7).contains(amount))
            && self.ideas.is_sound()
            && self.tongue.is_sound()
            && (0.0..=1.0).contains(&self.unrest)
            && (0.0..=2.0).contains(&self.siege)
            && self.tribute.abs() < 1e7
            && self.civics.iter().all(|built| (0.0..=1.0).contains(built))
            && self.market.is_sound()
            && self.commerce.is_sound(regions)
            && self.wear <= 1.0
            && self.growth <= 1.0
            && (self.founder == NOBODY) == (self.founded == 0)
    }

    /// Destroys a share of everything that stands or lies here, from 0 to 1.
    /// Returns the homes lost.
    pub fn raze(&mut self, share: f32) -> f32 {
        let lost = self.homes * share;
        let stocks = self.goods.iter_mut();
        for amount in [&mut self.homes, &mut self.sown, &mut self.store].into_iter().chain(stocks) {
            *amount *= 1.0 - share;
        }
        // Stone stands longer than timber and thatch.
        self.civics.iter_mut().for_each(|built| *built *= 1.0 - 0.5 * share);
        lost
    }
}

/// Every region's works. Most have none.
#[derive(Clone)]
pub struct Works {
    pub sites: Vec<Site>,
    /// How rich the ore is in each region. Fixed by the world.
    pub lodes: Vec<f32>,
}

impl Works {
    pub fn new(seed: u64, land: &Land) -> Self {
        Self { sites: vec![Site::default(); land.regions.len()], lodes: find_lodes(seed, land) }
    }

    pub(crate) fn step(&mut self, land: &Land, environment: &Environment, crowd: &[u16]) {
        for (i, site) in self.sites.iter_mut().enumerate() {
            if site.is_used() {
                let growing = growing(&land.regions[i], environment, i);
                site.step(growing, environment.temperature(i), crowd[i]);
            }
        }
    }

    /// Settlements in order of region.
    pub fn settlements(&self) -> impl Iterator<Item = (usize, &Site)> {
        self.sites.iter().enumerate().filter(|(_, site)| site.is_settlement())
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        let mut count = self.sites.iter().filter(|site| site.is_noted()).count() as u32;
        f.number(&mut count);
        for (i, site) in self.sites.iter_mut().enumerate().filter(|(_, site)| site.is_noted()) {
            f.number(&mut (i as u32));
            site.visit(f);
        }
    }

    pub(crate) fn read(&mut self, reader: &mut Reader<'_>) -> Result<(), SnapshotError> {
        let regions = self.sites.len();
        self.sites.fill(Site::default());
        for _ in 0..reader.u32()? {
            let region = reader.u32()? as usize;
            let site = self.sites.get_mut(region).ok_or(SnapshotError::Damaged)?;
            site.visit(reader);
            reader.check()?;
            if !site.is_sound(regions) {
                return Err(SnapshotError::Damaged);
            }
        }
        Ok(())
    }
}

/// How well crops grow today, from 0 to 1. River water stands in for rain.
pub fn growing(region: &Region, environment: &Environment, i: usize) -> f32 {
    let green = environment.greenness().data()[i];
    if region.fresh_water {
        green.max(0.85 * smoothstep(4.0, 15.0, environment.temperature(i)))
    } else {
        green
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn good_land() -> Region {
        Region { land: 1.0, fertility: 1.0, wood: 0.5, ..Region::default() }
    }

    #[test]
    fn a_year_of_farming_feeds_more_than_the_farmer() {
        let land = good_land();
        let mut site = Site { fields: 60.0, homes: 1.0, ..Site::default() };
        let mut days = 0;
        for day in 0..360 {
            let growing = if (90..270).contains(&day) { 1.0 } else { 0.0 };
            if let Some((work, _)) = site.work(&land, growing)
                && work != FieldWork::Clear
            {
                site.till(&land, work, 1.0);
                days += 1;
            }
            site.step(growing, 10.0, 1);
        }
        assert!(site.store > 450.0, "only {} days of food", site.store);
        assert!(days < 260, "took {days} days of work");
    }

    #[test]
    fn soil_tires_and_recovers() {
        let land = good_land();
        let mut site = Site { fields: 50.0, sown: 50.0, growth: 1.0, ..Site::default() };
        while site.is_ripe() {
            site.till(&land, FieldWork::Harvest, 1.0);
        }
        let tired = site.wear;
        assert!(tired > 0.1);
        (0..400).for_each(|_| site.step(0.0, 10.0, 1));
        assert!(site.wear < tired * 0.2);
    }

    #[test]
    fn abandoned_places_vanish() {
        let mut site = Site { founded: 5, founder: 9, homes: 6.0, fields: 90.0, ..Site::default() };
        (0..360 * 40).for_each(|_| site.step(0.0, 10.0, 0));
        assert_eq!(site, Site::default());
    }
}
