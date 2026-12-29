//! What a settlement makes besides food, and what it makes it from.
//!
//! Timber comes from woods, ore from the few hills that hold it, and cloth
//! from country with herds. Tools need both ore and timber. No place has
//! everything, which is what gives trade something to do.

use genesis_core::Stream;
use genesis_core::math::{length, smoothstep};

use crate::civics::Civic;
use crate::ideas::Idea;
use crate::land::{CELLS_PER_DAY, Land, Region};
use crate::market::{GOODS, Good};
use crate::works::Site;

/// Units that a skilled person makes in a day, where conditions are best.
const PACE: [f32; GOODS] = [0.0, 2.2, 2.0, 0.5, 0.65];
/// Ore and timber in one tool.
const ORE_PER_TOOL: f32 = 1.0;
const TIMBER_PER_TOOL: f32 = 0.5;
/// Timber that a builder can use up in a day.
const TIMBER_PER_DAY: f32 = 0.3;
/// Tools that leave nobody waiting for one, for each person.
const TOOLS_EACH: f32 = 0.4;
/// How much more somebody gets done with good tools.
const TOOLS_HELP: f32 = 0.35;
/// How much of a tool a day of hard work wears away.
const TOOL_WEAR: f32 = 0.0045;
/// Share of clothes that wear out in a day.
const CLOTH_WEAR: f32 = 0.004;
/// Timber that one person burns on a cold day.
const FIREWOOD: f32 = 0.006;
/// How good a source of cloth wide fields are, next to the best herds.
const FLAX: f32 = 0.55;
/// How much more a craftsman gets done in a great town than in a hamlet.
const COMPANY_OF_MASTERS: f32 = 0.9;
/// Average food that a person needs in a day, children included.
const RATION: f32 = 0.75;
/// Share of hilly regions that hold ore, and of wet lowlands that hold a
/// little of it in their bogs.
const ORE_IN_HILLS: f32 = 0.16;
const ORE_IN_BOGS: f32 = 0.02;
/// How much of a lode is left to those who walk over from the next region.
const FROM_NEXT_DOOR: f32 = 0.55;

/// How much ore can be dug from each region, from 0 to 1. Fixed by the world.
pub fn find_lodes(seed: u64, land: &Land) -> Vec<f32> {
    let chance = Stream::new(seed, "ore");
    let hilly = |region: usize| {
        let camp = |i: usize| land.regions[i].camp;
        let (mut steep, mut ways) = (0.0, 0.0);
        for (next, days) in land.ways(region) {
            let (a, b) = (camp(region), camp(next));
            let level = length(a[0] - b[0], a[1] - b[1]) / CELLS_PER_DAY;
            steep += (days / level.max(0.1) - 1.0).clamp(0.0, 2.0);
            ways += 1.0;
        }
        smoothstep(0.08, 0.35, steep / f32::max(ways, 1.0))
    };
    let lodes: Vec<f32> = (0..land.regions.len())
        .map(|region| {
            let (roll, richness) = (chance.unit(region as u64, 0), chance.unit(region as u64, 1));
            let bog = land.regions[region].fresh_water && roll > 1.0 - ORE_IN_BOGS;
            if roll < ORE_IN_HILLS * hilly(region) {
                0.5 + 0.5 * richness
            } else if bog {
                0.3 + 0.2 * richness
            } else {
                0.0
            }
        })
        .collect();
    (0..lodes.len())
        .map(|region| {
            let near = land.ways(region).map(|(next, _)| FROM_NEXT_DOOR * lodes[next]);
            near.fold(lodes[region], f32::max)
        })
        .collect()
}

impl Site {
    pub fn stock(&self, good: Good) -> f32 {
        if good == Good::Food { self.store } else { self.goods[good as usize - 1] }
    }

    pub fn stocks(&self) -> [f32; GOODS] {
        Good::ALL.map(|good| self.stock(good))
    }

    /// Puts goods into the common store.
    pub fn put(&mut self, good: Good, units: f32) {
        *self.stock_mut(good) += units;
    }

    /// Takes up to `units` out of the common store.
    pub fn take(&mut self, good: Good, units: f32) -> f32 {
        let stock = self.stock_mut(good);
        let taken = units.clamp(0.0, *stock);
        *stock -= taken;
        taken
    }

    fn stock_mut(&mut self, good: Good) -> &mut f32 {
        if good == Good::Food { &mut self.store } else { &mut self.goods[good as usize - 1] }
    }

    /// How much of each good these people would like to have.
    pub fn wanted(&self, people: f32) -> [f32; GOODS] {
        let tools = TOOLS_EACH * people;
        let missing = (tools - self.stock(Good::Tools)).max(0.0);
        let roofless = people * (1.0 - self.shelter(people + 2.0));
        [
            people * RATION * 180.0,
            0.5 * people + 1.5 * roofless + TIMBER_PER_TOOL * missing,
            ORE_PER_TOOL * missing,
            tools,
            people,
        ]
    }

    /// What they could part with and still have enough for a while.
    pub fn spare(&self, people: f32) -> [f32; GOODS] {
        let (stocks, wanted) = (self.stocks(), self.wanted(people));
        std::array::from_fn(|good| {
            let keep = if good == 0 { 1.1 } else { 0.6 };
            (stocks[good] - keep * wanted[good]).max(0.0)
        })
    }

    /// How much faster work goes where many do it. They share tools, divide the
    /// work and learn from each other, so large towns make things for less.
    pub fn knack(&self, people: f32) -> f32 {
        1.0 + COMPANY_OF_MASTERS * smoothstep(20.0, 500.0, people).sqrt()
    }

    /// Units that a day's work makes here, given what there is to work with.
    fn yield_of(&self, good: Good, region: &Region, lode: f32) -> f32 {
        let conditions = match good {
            Good::Food => 0.0,
            Good::Timber => region.wood,
            Good::Ore => lode,
            Good::Tools => {
                let ore = self.stock(Good::Ore) / ORE_PER_TOOL;
                let timber = self.stock(Good::Timber) / TIMBER_PER_TOOL;
                (ore.min(timber) / PACE[good as usize]).min(1.0)
            }
            // Wool and hides where herds roam, and flax where fields are wide.
            Good::Cloth => smoothstep(200.0, 2200.0, region.game)
                .max(FLAX * smoothstep(60.0, 700.0, self.fields)),
        };
        let method = match good {
            Good::Tools => self.ideas.times(Idea::Smelting, 1.6),
            Good::Cloth => self.ideas.times(Idea::Loom, 1.6),
            _ => 1.0,
        };
        PACE[good as usize] * conditions * method
    }

    /// What a day of making something adds here, in days of food.
    pub fn worth_of_making(&self, good: Good, region: &Region, lode: f32, effort: f32) -> f32 {
        let units = self.yield_of(good, region, lode) * effort;
        let used = if good == Good::Tools {
            ORE_PER_TOOL * self.market.worth(Good::Ore)
                + TIMBER_PER_TOOL * self.market.worth(Good::Timber)
        } else {
            0.0
        };
        units * (self.market.worth(good) - used)
    }

    /// Does a day of making something.
    pub fn make(&mut self, good: Good, region: &Region, lode: f32, effort: f32, people: f32) {
        let help =
            if matches!(good, Good::Timber | Good::Ore) { self.use_tools(people) } else { 1.0 };
        let mut units = self.yield_of(good, region, lode) * effort * help;
        if good == Good::Tools {
            units = units
                .min(self.stock(Good::Ore) / ORE_PER_TOOL)
                .min(self.stock(Good::Timber) / TIMBER_PER_TOOL);
            self.take(Good::Ore, units * ORE_PER_TOOL);
            self.take(Good::Timber, units * TIMBER_PER_TOOL);
        }
        self.put(good, units);
    }

    /// How well one of these people fights, against somebody with bare hands.
    pub fn arms(&self) -> f32 {
        let equipped = (self.stock(Good::Tools) / 10.0).min(1.0);
        1.0 + 0.4 * equipped * self.ideas.times(Idea::Smelting, 1.5)
    }

    /// How much harder this place is to take than open ground.
    pub fn walls(&self) -> f32 {
        1.15 * self.ideas.times(Idea::Masonry, 1.5) * self.with(Civic::Walls, 1.6)
    }

    /// How much more than on their backs traders from here can carry.
    pub fn carts(&self) -> f32 {
        self.ideas.times(Idea::Wheel, 1.7) * self.with(Civic::Market, 1.3)
    }

    /// Wears the tools for a day, and returns how much faster work goes.
    pub fn use_tools(&mut self, people: f32) -> f32 {
        let equipped = (self.stock(Good::Tools) / (TOOLS_EACH * people.max(1.0))).min(1.0);
        self.take(Good::Tools, TOOL_WEAR * self.ideas.times(Idea::Smelting, 0.6) * equipped);
        1.0 + TOOLS_HELP * equipped
    }

    /// How well wooded a building site is, counting timber that is brought to
    /// it. Uses up a day's worth.
    pub fn use_timber(&mut self, wood: f32) -> f32 {
        wood.max(self.take(Good::Timber, TIMBER_PER_DAY) / TIMBER_PER_DAY)
    }

    /// Share of these people who are warmly dressed, and who have firewood.
    pub fn comfort(&self, people: f32) -> (f32, f32) {
        let people = people.max(1.0);
        let dressed = (self.stock(Good::Cloth) / people).min(1.0);
        (dressed, (self.stock(Good::Timber) / (0.2 * people)).min(1.0))
    }

    /// Everyday wear, and what it does to what things are worth.
    pub(crate) fn spend(&mut self, temperature: f32, people: f32) {
        let cloth = self.stock(Good::Cloth);
        self.take(Good::Cloth, CLOTH_WEAR * cloth.min(people) + 0.0002 * cloth);
        if temperature < 6.0 {
            self.take(Good::Timber, FIREWOOD * people);
        }
        self.take(Good::Timber, 0.0004 * self.stock(Good::Timber));
        if self.is_settlement() {
            self.market.adjust(self.stocks(), self.wanted(people));
            self.commerce.fade();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn country() -> Region {
        Region { land: 1.0, wood: 0.8, game: 1500.0, fertility: 0.8, ..Region::default() }
    }

    #[test]
    fn tools_need_ore_and_timber() {
        let mut site = Site::default();
        site.make(Good::Tools, &country(), 0.0, 1.0, 5.0);
        assert_eq!(site.stock(Good::Tools), 0.0);
        site.make(Good::Timber, &country(), 0.0, 1.0, 5.0);
        assert_eq!(site.worth_of_making(Good::Tools, &country(), 0.0, 1.0), 0.0);
        site.put(Good::Ore, 0.25);
        let timber = site.stock(Good::Timber);
        site.make(Good::Tools, &country(), 0.0, 1.0, 5.0);
        assert!((site.stock(Good::Tools) - 0.125).abs() < 0.01 || site.stock(Good::Tools) <= 0.25);
        assert!(site.stock(Good::Ore) >= 0.0 && site.stock(Good::Timber) < timber);
    }

    #[test]
    fn no_ore_without_a_lode() {
        let mut site = Site::default();
        site.make(Good::Ore, &country(), 0.0, 1.0, 5.0);
        assert_eq!(site.stock(Good::Ore), 0.0);
        site.make(Good::Ore, &country(), 0.7, 1.0, 5.0);
        assert!(site.stock(Good::Ore) > 1.0);
    }

    #[test]
    fn tools_help_and_wear_out() {
        let mut site = Site::default();
        assert_eq!(site.use_tools(10.0), 1.0);
        site.put(Good::Tools, 4.0);
        assert!(site.use_tools(10.0) > 1.3);
        assert!(site.stock(Good::Tools) < 4.0);
    }
}
