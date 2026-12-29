//! Goods, what they are worth in each place, and what is worth carrying.
//!
//! There is no money and no list of prices. Everything is valued in days of
//! food, and each settlement values a good by how much of it there is and how
//! much its people could use. Two places that value things differently are a
//! reason for somebody to load up and walk.

use std::sync::LazyLock;

use genesis_core::math::{exp, ln};

use crate::codec::Fields;

fn exp2(x: f32) -> f32 {
    exp(x * std::f32::consts::LN_2)
}

fn log2(x: f32) -> f32 {
    ln(x) * std::f32::consts::LOG2_E
}

/// The order is part of the save format and the page protocol.
#[repr(usize)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Good {
    Food = 0,
    Timber = 1,
    Ore = 2,
    Tools = 3,
    Cloth = 4,
}

pub const GOODS: usize = 5;

impl Good {
    pub fn from_index(index: u32) -> Option<Self> {
        Self::ALL.get(index as usize).copied()
    }

    pub const ALL: [Self; GOODS] = [Self::Food, Self::Timber, Self::Ore, Self::Tools, Self::Cloth];

    /// Worth of one unit where there is just enough of it, in days of food.
    pub const fn usual_worth(self) -> f32 {
        [1.0, 1.4, 1.6, 9.0, 5.5][self as usize]
    }

    /// How much of it one person can carry.
    const fn load(self) -> f32 {
        [45.0, 14.0, 16.0, 9.0, 16.0][self as usize]
    }
}

/// How far worth can move from the usual, as a power of two either way.
const RANGE: f32 = 3.0;
/// Share of the way that worth moves in a day.
const ADJUST: f32 = 0.03;
/// Steps per doubling when prices are passed on by word of mouth.
const STEPS: f32 = 10.0;
/// Part of each deal that is lost to haggling and breakage.
const FRICTION: f32 = 0.06;

/// What a settlement holds and how it values it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Market {
    /// Worth relative to the usual, as a power of two. Zero is usual.
    pub mood: [f32; GOODS],
}

impl Default for Market {
    fn default() -> Self {
        Self { mood: [0.0; GOODS] }
    }
}

impl Market {
    pub fn worth(&self, good: Good) -> f32 {
        good.usual_worth() * exp2(self.mood[good as usize])
    }

    pub fn worths(&self) -> [f32; GOODS] {
        Good::ALL.map(|good| self.worth(good))
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        self.mood.iter_mut().for_each(|mood| f.float(mood));
    }

    pub(crate) fn is_sound(&self) -> bool {
        self.mood.iter().all(|mood| (-RANGE..=RANGE).contains(mood))
    }

    /// Moves each worth towards what plenty or want makes of it.
    pub fn adjust(&mut self, stock: [f32; GOODS], wanted: [f32; GOODS]) {
        for (mood, (stock, wanted)) in self.mood.iter_mut().zip(stock.into_iter().zip(wanted)) {
            let target = 0.9 * log2((wanted + 1.0) / (stock + 1.0));
            *mood += (target.clamp(-RANGE, RANGE) - *mood) * ADJUST;
        }
    }

    /// Prices in a form small enough to remember. Never zero.
    pub fn tell(&self) -> Prices {
        let digits = self.mood.iter().rev().fold(0, |all, mood| {
            let step = ((mood + RANGE) * STEPS + 0.5) as u32;
            all << 6 | step.min(63)
        });
        Prices(digits | 1 << 30)
    }
}

pub const PARTNERS: usize = 3;
/// Share of old dealings that is forgotten in a day.
const FADE: f32 = 0.002;

/// A settlement's dealings with others over the last year or two.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Commerce {
    /// Units of each good that came in, less those that went out.
    pub balance: [f32; GOODS],
    /// Region index plus one, or zero, and the worth of what was exchanged.
    pub partners: [(u32, f32); PARTNERS],
}

impl Commerce {
    /// Notes that some of one good came in for some of another.
    pub fn note(&mut self, with: usize, came: (Good, f32), went: (Good, f32), worth: f32) {
        self.balance[came.0 as usize] += came.1;
        self.balance[went.0 as usize] -= went.1;
        let region = with as u32 + 1;
        let slot = self.partners.iter().position(|partner| partner.0 == region);
        match slot {
            Some(slot) => self.partners[slot].1 += worth,
            // The least of the partners gives way to a better one.
            None if self.partners[PARTNERS - 1].1 < worth => {
                self.partners[PARTNERS - 1] = (region, worth);
            }
            None => {}
        }
        self.partners.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    }

    /// Worth of everything exchanged lately, in days of food.
    pub fn volume(&self) -> f32 {
        self.partners.iter().map(|partner| partner.1).sum()
    }

    pub fn fade(&mut self) {
        self.balance.iter_mut().for_each(|units| *units *= 1.0 - FADE);
        for partner in &mut self.partners {
            partner.1 *= 1.0 - FADE;
            if partner.1 < 0.5 {
                *partner = (0, 0.0);
            }
        }
    }

    pub(crate) fn visit(&mut self, f: &mut impl Fields) {
        self.balance.iter_mut().for_each(|units| f.float(units));
        for (region, worth) in &mut self.partners {
            f.number(region);
            f.float(worth);
        }
    }

    pub(crate) fn is_sound(&self, regions: usize) -> bool {
        self.balance.iter().all(|units| units.abs() < 1e7)
            && self
                .partners
                .iter()
                .all(|&(region, worth)| region as usize <= regions && (0.0..1e9).contains(&worth))
    }
}

/// Prices as somebody remembers them, to within a few percent. Zero stands for
/// a place without a market.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Prices(pub u32);

impl Prices {
    pub fn is_known(self) -> bool {
        self.0 != 0
    }

    pub fn unpack(self) -> [f32; GOODS] {
        /// A price is one of 64 steps, so there are few enough to know by heart.
        static WORTHS: LazyLock<[[f32; 64]; GOODS]> = LazyLock::new(|| {
            Good::ALL.map(|good| {
                std::array::from_fn(|step| good.usual_worth() * exp2(step as f32 / STEPS - RANGE))
            })
        });
        let worths = &*WORTHS;
        std::array::from_fn(|good| worths[good][(self.0 >> (6 * good)) as usize & 63])
    }
}

/// A round trip: what to bring, and what to come home with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Deal {
    pub bring: Good,
    pub fetch: Good,
    /// Units to set out with.
    pub load: f32,
    /// What the trip adds at home, in days of food.
    pub gain: f32,
}

/// The best trade between home and a place, going by its remembered prices.
/// `spare` is what home can do without, and `carts` how many people's loads
/// one of them can move.
pub fn best_deal(
    home: [f32; GOODS],
    there: [f32; GOODS],
    spare: [f32; GOODS],
    carts: f32,
) -> Option<Deal> {
    // How much further each good goes in one place than in the other.
    let ratios: [f32; GOODS] = std::array::from_fn(|g| there[g] / home[g]);
    let fetch = (0..GOODS).min_by(|&a, &b| ratios[a].total_cmp(&ratios[b]))?;
    let mut best: Option<Deal> = None;
    for bring in (0..GOODS).filter(|&g| g != fetch) {
        let load = (Good::ALL[bring].load() * carts).min(spare[bring]);
        if load <= 0.0 {
            continue;
        }
        let back = (load * there[bring] * (1.0 - FRICTION) / there[fetch])
            .min(Good::ALL[fetch].load() * carts);
        let gain = back * home[fetch] - load * home[bring];
        if gain > best.map_or(0.0, |deal| deal.gain) {
            best = Some(Deal { bring: Good::ALL[bring], fetch: Good::ALL[fetch], load, gain });
        }
    }
    best
}

/// Swaps a load for whatever is worth most at home. Returns the good, how much
/// of it, and what the hosts keep of the load.
pub fn swap(
    market: &Market,
    spare: [f32; GOODS],
    home: [f32; GOODS],
    (good, load): (Good, f32),
    carts: f32,
) -> Option<(Good, f32, f32)> {
    let offered = load * market.worth(good) * (1.0 - FRICTION);
    let mut best = None;
    let mut most = load * home[good as usize];
    for other in Good::ALL.into_iter().filter(|&other| other != good) {
        let price = market.worth(other);
        let units = (offered / price).min(other.load() * carts).min(spare[other as usize]);
        let worth = units * home[other as usize];
        if units > 0.0 && worth > most {
            most = worth;
            // Hosts only take as much as they can pay for.
            let taken = (units * price / (market.worth(good) * (1.0 - FRICTION))).min(load);
            best = Some((other, units, taken));
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    fn market(mood: [f32; GOODS]) -> Market {
        Market { mood }
    }

    #[test]
    fn remembered_prices_are_close_to_the_real_ones() {
        let real = market([-2.6, 0.0, 1.35, 2.9, -0.4]);
        for (good, price) in Good::ALL.into_iter().zip(real.tell().unpack()) {
            let off = price / real.worth(good);
            assert!((0.95..1.05).contains(&off), "{good:?} is off by {off}");
        }
        assert!(market([-RANGE; GOODS]).tell().is_known());
    }

    #[test]
    fn scarcity_raises_worth_and_plenty_lowers_it() {
        let mut market = Market::default();
        for _ in 0..200 {
            market.adjust([500.0, 0.0, 10.0, 10.0, 10.0], [50.0, 40.0, 10.0, 10.0, 10.0]);
        }
        assert!(market.worth(Good::Food) < 0.3);
        assert!(market.worth(Good::Timber) > 4.0 * Good::Timber.usual_worth());
        assert!((market.worth(Good::Cloth) - Good::Cloth.usual_worth()).abs() < 0.1);
    }

    #[test]
    fn trade_needs_a_difference() {
        let even = Market::default().tell().unpack();
        assert_eq!(best_deal(even, even, [100.0; GOODS], 1.0), None);

        // Plenty of ore here and plenty of cloth there.
        let home = market([0.0, 0.0, -2.0, 0.0, 1.5]);
        let away = market([0.0, 0.0, 1.0, 0.0, -1.5]);
        let (home, there) = (home.tell().unpack(), away.tell().unpack());
        let deal = best_deal(home, there, [100.0; GOODS], 1.0).unwrap();
        assert_eq!((deal.bring, deal.fetch), (Good::Ore, Good::Cloth));
        let (good, units, taken) =
            swap(&away, [100.0; GOODS], home, (deal.bring, deal.load), 1.0).unwrap();
        assert_eq!(good, Good::Cloth);
        assert!(units * home[4] > deal.load * home[2] && taken <= deal.load);
        // Nothing to spare means nothing to swap.
        assert_eq!(swap(&away, [0.0; GOODS], home, (deal.bring, deal.load), 1.0), None);
    }
}
