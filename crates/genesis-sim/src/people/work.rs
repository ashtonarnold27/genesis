//! What people do all day, and what they learn from it.

use genesis_core::math::smoothstep;
use genesis_core::{Rng, Stream};

use super::record::*;
use super::voyage::{hold, nets};
use super::{People, Surroundings, YEAR};
use crate::ideas::{Idea, Ideas};
use crate::land::{Land, Region};
use crate::market::{best_deal, swap};
use crate::sea::Vessel;
use crate::works::{Works, growing};

impl People {
    /// Takes goods from the common store to trade with.
    pub(super) fn load(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        here: usize,
        goal: usize,
    ) {
        if self.livings[i].cargo.load().is_some() {
            return;
        }
        let Some(place) = self.memories[i].of(goal) else { return };
        let (land, vessel) = (around.land, self.vessel(i, around.works, here));
        let site = &mut around.works.sites[here];
        let spare = site.spare(f32::from(self.crowd[here]));
        let carts = site.carts() * hold(land, vessel, here, goal);
        if let Some(deal) = best_deal(site.market.worths(), place.prices.unpack(), spare, carts) {
            let units = site.take(deal.bring, deal.load);
            self.livings[i].cargo = Cargo::new(deal.bring, units);
        }
    }

    /// Hands over a load: in exchange for another, or to the store at home.
    /// Returns true if there is still something to carry home.
    pub(super) fn unload(&mut self, i: usize, around: &mut Surroundings<'_>, today: u32) -> bool {
        let here = self.plans[i].here as usize;
        let Some((good, units)) = self.livings[i].cargo.load() else { return false };
        let home = self.livings[i].home().unwrap_or(here);
        if home == here {
            around.works.sites[here].put(good, units);
            self.livings[i].cargo = Cargo::default();
            if self.stories[i].iter().all(|event| event.moment != Moment::Traded) {
                self.remember_moment(i, today, Moment::Traded, NOBODY);
            }
            return false;
        }
        let (prices, carts) = {
            let own = &around.works.sites[home];
            let vessel = self.vessel(i, around.works, home);
            (own.market.worths(), own.carts() * hold(around.land, vessel, home, here))
        };
        let host = &mut around.works.sites[here];
        if !host.is_settlement() {
            return true;
        }
        let people = f32::from(self.crowd[here]);
        let Some((fetched, back, taken)) =
            swap(&host.market, host.spare(people), prices, (good, units), carts)
        else {
            return true;
        };
        let worth = back * host.market.worth(fetched);
        host.take(fetched, back);
        host.put(good, taken);
        host.commerce.note(home, (good, taken), (fetched, back), worth);
        host.market.adjust(host.stocks(), host.wanted(people));
        // What the hosts could not pay for is given up as a gift of goodwill.
        host.put(good, units - taken);
        self.livings[i].cargo = Cargo::new(fetched, back);
        self.this_year.traded += worth as u32;
        let own = &mut around.works.sites[home];
        own.commerce.note(here, (fetched, back), (good, taken), worth);
        true
    }

    /// Takes a share of the common store along for the journey.
    pub(super) fn pack(&mut self, i: usize, around: &mut Surroundings<'_>, here: usize) {
        let site = &mut around.works.sites[here];
        let mouths = 1.0 + 0.7 * f32::from(self.dependents[i]);
        let share = site.store / f32::from(self.crowd[here].max(1)) * mouths;
        let wanted = (7.0 * mouths - self.bodies[i].stock).max(0.0);
        self.bodies[i].stock += site.draw(wanted.min(share));
    }

    /// Spends the day on whatever was decided.
    pub(super) fn act(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        today: u32,
        rng: &mut Rng,
    ) {
        let Surroundings { land, environment, ref mut ecology, .. } = *around;
        let plan = self.plans[i];
        let here = plan.here as usize;
        if plan.activity.is_journey() {
            self.walk(i, around, today, rng);
            return;
        }
        let able = self.ability(i, today);
        let region = &land.regions[here];
        let mut gained = 0.0;
        let mut tiring = 0.0;
        match plan.activity {
            Activity::Forage => {
                gained = (ecology.forage_yield(here) * able).min(ecology.plants[here]);
                ecology.plants[here] -= gained;
                tiring = 0.06;
                self.may_invent(i, region, gained, today, rng);
            }
            Activity::Hunt => {
                // Most days bring nothing, and one good day feeds many.
                const FEAST: f32 = 6.0;
                if rng.unit() < ecology.hunt_yield(here) * able / FEAST {
                    gained = FEAST.min(ecology.game[here]);
                    ecology.game[here] -= gained;
                }
                if rng.unit() < 0.0009 {
                    self.bodies[i].health -= rng.range(0.15, 0.75);
                    self.remember_moment(i, today, Moment::Hurt, NOBODY);
                }
                tiring = 0.10;
            }
            Activity::Fish => {
                let temperature = environment.temperature(here);
                let (catch, toll) = nets(land, here, self.vessel(i, around.works, here));
                let near = ecology.fish_yield(here, temperature).min(ecology.fish[here]);
                gained = catch * near * able;
                ecology.fish[here] -= (toll * gained).min(ecology.fish[here]);
                tiring = 0.04;
                self.may_launch(i, around, today, rng);
            }
            Activity::Rest => tiring = -0.38,
            Activity::KeepWarm => {
                tiring = -0.12;
                self.bodies[i].cold -= 0.20 + 0.30 * region.wood;
            }
            Activity::Talk => {
                tiring = -0.12;
                self.bodies[i].lonely -= 0.35;
            }
            Activity::Farm => {
                let growing = growing(region, environment, here);
                let site = &mut around.works.sites[here];
                if let Some((work, _)) = site.work(region, growing) {
                    let help = site.use_tools(f32::from(self.crowd[here]));
                    site.till(region, work, able * help * (0.5 + 0.5 * self.livings[i].farming));
                }
                let living = &mut self.livings[i];
                living.farming += 0.001 * (1.0 - living.farming);
                tiring = 0.07;
                self.belong(i, around.works, here, today);
            }
            Activity::Build => {
                let id = self.ids[i];
                let people = f32::from(self.crowd[here]);
                let site = &mut around.works.sites[here];
                // Roofs come first, and then what everybody can use.
                let roofless = 1.0 - site.shelter(people + 2.0);
                match site.missing(people).filter(|&(_, need)| need > roofless) {
                    Some((civic, _)) => {
                        if site.raise(civic, able, region.wood) {
                            around.realms.praise(civic, site.realm, here, today);
                            self.remember_moment(i, today, Moment::Raised, civic as Id);
                        }
                    }
                    None => {
                        if site.build(region, able, id, today) {
                            site.tongue = self.tongues[i];
                            site.first_sounds = site.tongue.sounds();
                            self.remember_moment(i, today, Moment::Founded, NOBODY);
                            self.bring_ideas(i, around, today);
                        }
                    }
                }
                tiring = 0.08;
                self.belong(i, around.works, here, today);
            }
            Activity::CutTimber | Activity::DigOre | Activity::MakeTools | Activity::MakeCloth => {
                if let Some(good) = plan.activity.makes() {
                    let skill = &mut self.livings[i].crafts[good as usize - 1];
                    let people = f32::from(self.crowd[here]);
                    let effort =
                        able * (0.5 + 0.5 * *skill) * around.works.sites[here].knack(people);
                    let before = *skill;
                    *skill += 0.0025 * (1.0 - *skill);
                    let mastered = before < MASTERY && *skill >= MASTERY;
                    let lode = around.works.lodes[here];
                    around.works.sites[here].make(good, region, lode, effort, people);
                    if mastered {
                        self.remember_moment(i, today, Moment::Mastered, NOBODY);
                    }
                }
                tiring = 0.07;
                self.belong(i, around.works, here, today);
            }
            Activity::Travel
            | Activity::Explore
            | Activity::Trade
            | Activity::March
            | Activity::Follow => {}
            Activity::Fight => tiring = 0.09,
        }
        let luck = rng.unit();
        self.may_devise(i, around, plan.activity, luck, today);
        let body = &mut self.bodies[i];
        body.stock += gained;
        body.fatigue += tiring;
        let homes = around.works.sites[here].homes;
        let at_sea = plan.activity == Activity::Fish
            && land.is_coast(here)
            && self.vessel(i, around.works, here) > Vessel::None;
        self.potter(i, land, region, homes, at_sea, today);
    }

    /// Whoever puts work into a place comes to see it as home.
    pub(super) fn belong(&mut self, i: usize, works: &Works, here: usize, today: u32) {
        let home = here as u32 + 1;
        if self.livings[i].home != home {
            // They know how things were done where they come from.
            if let Some(old) = self.livings[i].home() {
                self.livings[i].seen.0 |= works.sites[old].ideas.0;
            }
            self.livings[i].home = home;
            self.remember_moment(i, today, Moment::Settled, NOBODY);
        }
    }

    /// Now and then someone who gathers a lot notices what seeds do. It takes
    /// a curious person, on good ground, where wild food is getting short.
    pub(super) fn may_invent(
        &mut self,
        i: usize,
        region: &Region,
        found: f32,
        today: u32,
        rng: &mut Rng,
    ) {
        let thin = 1.0 - smoothstep(1.2, 3.0, found);
        let chance = 2.5e-5 * (0.2 + 1.6 * self.traits[i].curious) * region.fertility * thin;
        if !self.livings[i].is_farmer() && rng.unit() < chance {
            self.livings[i].farming = 0.5;
            self.remember_moment(i, today, Moment::Invented, NOBODY);
        }
    }

    /// Now and then someone at work in a settlement has an idea.
    pub(super) fn may_devise(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        activity: Activity,
        luck: f32,
        today: u32,
    ) {
        let here = self.plans[i].here as usize;
        let site = &mut around.works.sites[here];
        if !site.is_settlement() {
            return;
        }
        let idea = site.ideas.strike(activity, self.traits[i].curious, luck);
        if let Some(idea) =
            idea.filter(|&idea| idea != Idea::Sails || around.land.is_by_the_sea(here))
        {
            site.ideas.add(idea);
            around.realms.credit(idea, site.realm, here, today);
            self.remember_moment(i, today, Moment::Devised, idea as Id);
        }
    }

    /// A traveller tells of what they have seen, and sees what is done here.
    pub(super) fn exchange_ideas(
        &mut self,
        i: usize,
        around: &mut Surroundings<'_>,
        today: u32,
        rng: &mut Rng,
    ) {
        /// Chance that an idea takes hold when somebody brings it.
        const CATCHES_ON: f32 = 0.06;
        /// Days on the road that one arrival stands for.
        const DAYS: f32 = 15.0;
        let here = self.plans[i].here as usize;
        let known =
            self.livings[i].home().map_or(Ideas::default(), |h| around.works.sites[h].ideas);
        let site = &mut around.works.sites[here];
        if !site.is_settlement() {
            return;
        }
        let told = Ideas(self.livings[i].seen.0 | known.0);
        if let Some(idea) = site.ideas.learn_from(told)
            && rng.unit() < CATCHES_ON
        {
            site.ideas.add(idea);
        }
        let kept = self.livings[i].seen.0 & Ideas::OF_THE_SEA.0;
        self.livings[i].seen = Ideas(site.ideas.0 | kept);
        if self.livings[i].cargo.load().is_some() {
            let luck = rng.unit() / DAYS;
            self.may_devise(i, around, Activity::Trade, luck, today);
        }
    }

    /// Moves about the camp during the day, further out when working.
    pub(super) fn potter(
        &mut self,
        i: usize,
        land: &Land,
        region: &Region,
        homes: f32,
        at_sea: bool,
        today: u32,
    ) {
        let reach = match self.plans[i].activity {
            // Out where the fish are.
            Activity::Fish if at_sea => 5.5,
            Activity::Forage => 2.6,
            Activity::Hunt => 3.6,
            Activity::Fish => 1.6,
            Activity::Farm => 2.0,
            Activity::CutTimber | Activity::DigOre => 2.6,
            // Among the houses, however far they reach.
            _ => 0.6 + 0.32 * homes.min(150.0).sqrt(),
        };
        let id = u64::from(self.ids[i]);
        // The same spot for some days, so that people walk rather than jitter.
        let spell = u64::from((today + self.ids[i] % 11) / 5);
        let wander = Stream::new(id, "potter");
        let dx = (wander.unit(spell, 0) + wander.unit(spell, 1) - 1.0) * reach;
        let dy = (wander.unit(spell, 2) + wander.unit(spell, 3) - 1.0) * reach;
        let target = (region.camp[0] + dx, region.camp[1] + dy);
        // Those with a boat look for water, and everybody else keeps out of it.
        let wet = !land.is_dry(target.0, target.1);
        let target = if wet && !at_sea { region.camp.into() } else { target };
        self.bodies[i].approach(target, if at_sea { 3.0 } else { 1.6 });
    }

    /// How well someone gathers food, by age, character and condition.
    pub(super) fn ability(&self, i: usize, today: u32) -> f32 {
        let years = self.age_in_days(i, today) as f32 / YEAR as f32;
        let body = &self.bodies[i];
        (0.72 + 0.42 * self.traits[i].diligent)
            * smoothstep(8.0, 18.0, years)
            * (1.0 - 0.6 * smoothstep(52.0, 78.0, years))
            * (0.55 + 0.45 * body.health)
            * (1.0 - 0.35 * body.fatigue)
    }
}
