//! What disasters do to people: blows, fire, flight and sickness.

use genesis_core::math::{bump, length};
use genesis_core::{Rng, Stream};

use super::record::*;
use super::{Cause, People, YEAR};
use crate::fires::Fires;
use crate::land::Land;
use crate::roads::Roads;

/// Days before someone who caught the plague passes it on.
const INCUBATION: u32 = 7;
/// Day of the illness on which it is over, one way or the other.
const COURSE: u32 = 35;
/// Those who live through it are safe for this long.
const IMMUNITY: u32 = 9 * YEAR;
/// Chance of dying on each day of being ill. It adds up to about a third.
const DEADLY: f32 = 0.016;

/// How much of a neighbouring region's sickness reaches this one each day: over
/// open country, and more for a good road between them.
const OVERLAND: f32 = 0.02;
const BY_ROAD: f32 = 0.25;

/// Where someone stands with the plague.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sickness {
    Well,
    /// Caught, and not yet showing.
    Brewing,
    Ill,
    Immune,
}

impl Body {
    pub fn sickness(&self, today: u32) -> Sickness {
        if self.infected == 0 {
            return Sickness::Well;
        }
        match today.saturating_sub(self.infected) {
            0..INCUBATION => Sickness::Brewing,
            INCUBATION..COURSE => Sickness::Ill,
            COURSE..IMMUNITY => Sickness::Immune,
            _ => Sickness::Well,
        }
    }
}

impl People {
    /// Everyone who is ill today.
    pub fn count_ill(&self, today: u32) -> u32 {
        let ill = |body: &&Body| body.sickness(today) == Sickness::Ill;
        self.bodies.iter().filter(ill).count() as u32
    }

    /// Strikes everyone within reach. `odds` turns the force of the blow at a
    /// person, from 0 to 1, and the region they are in into a chance of dying.
    /// Those who live through it are hurt. Returns how many died.
    pub(crate) fn strike(
        &mut self,
        (x, y): (f32, f32),
        radius: f32,
        today: u32,
        chance: Stream,
        odds: impl Fn(f32, usize) -> f32,
    ) -> u32 {
        let mut dead = Vec::new();
        for i in 0..self.len() {
            let body = self.bodies[i];
            let force = bump(length(body.x - x, body.y - y).min(radius), radius);
            if force <= 0.0 {
                continue;
            }
            let here = self.plans[i].here as usize;
            let risk = odds(force, here).clamp(0.0, 1.0);
            let mut rng = self.luck(chance, i, today);
            if rng.unit() < risk {
                dead.push((i, Cause::Disaster));
            } else if risk > 0.02 {
                self.hurt(i, 0.6 * risk * rng.unit(), today);
            }
        }
        self.lose(&dead)
    }

    /// Gives the plague to a few people near a place. Returns how many.
    pub(crate) fn sicken(
        &mut self,
        (x, y): (f32, f32),
        radius: f32,
        most: usize,
        today: u32,
    ) -> u32 {
        let mut near: Vec<(f32, usize)> = (0..self.len())
            .filter(|&i| self.bodies[i].sickness(today) == Sickness::Well)
            .map(|i| (length(self.bodies[i].x - x, self.bodies[i].y - y), i))
            .filter(|&(distance, _)| distance <= radius)
            .collect();
        near.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        near.truncate(most);
        for &(_, i) in &near {
            self.bodies[i].infected = today;
        }
        near.len() as u32
    }

    /// One day of plague and fire. Sickness travels with those who carry it on
    /// a journey, and with the daily coming and going between neighbours, which
    /// is busiest where roads are good.
    pub(crate) fn suffer(
        &mut self,
        land: &Land,
        roads: &Roads,
        fires: &Fires,
        today: u32,
        chance: Stream,
    ) {
        let burning = fires.is_burning();
        let mut ill = vec![0.0_f32; self.crowd.len()];
        let mut spreading = false;
        for (body, plan) in self.bodies.iter().zip(&self.plans) {
            if body.sickness(today) == Sickness::Ill {
                ill[plan.here as usize] += 1.0;
                spreading = true;
            }
        }
        if !burning && !spreading {
            return;
        }
        // How many sick people somebody in each region may run into.
        let exposure: Vec<f32> = (0..ill.len())
            .map(|here| {
                if self.crowd[here] == 0 || !spreading {
                    return 0.0;
                }
                let near = land.ways(here).filter(|&(next, _)| ill[next] > 0.0);
                let visitors = near.map(|(next, _)| {
                    ill[next] * (OVERLAND + BY_ROAD * roads.quality(land, here, next))
                });
                ill[here] + visitors.sum::<f32>()
            })
            .collect();
        let mut dead = Vec::new();
        for i in 0..self.len() {
            let here = self.plans[i].here as usize;
            let (fire, sick) = (fires.fire[here], exposure[here]);
            if fire == 0.0 && sick == 0.0 {
                continue;
            }
            let mut rng = self.luck(chance, i, today);
            if fire > 0.0 {
                if rng.unit() < 0.012 * fire {
                    dead.push((i, Cause::Disaster));
                    continue;
                }
                if rng.unit() < 0.1 * fire {
                    self.hurt(i, rng.range(0.05, 0.4), today);
                }
            }
            match self.bodies[i].sickness(today) {
                Sickness::Well => {
                    // In a small camp everybody meets the sick. In a village of
                    // hundreds nobody meets more than some.
                    if rng.unit() < 0.16 * sick / (sick + 7.0) {
                        self.bodies[i].infected = today;
                    }
                }
                Sickness::Ill => {
                    let body = &mut self.bodies[i];
                    body.fatigue = (body.fatigue + 0.16).min(1.0);
                    let frail = 1.0 + 1.5 * (1.0 - body.health) + body.hunger;
                    if rng.unit() < DEADLY * frail {
                        dead.push((i, Cause::Plague));
                    } else if today - body.infected + 1 == COURSE {
                        self.remember_moment(i, today, Moment::Recovered, NOBODY);
                    }
                }
                Sickness::Brewing | Sickness::Immune => {}
            }
        }
        self.lose(&dead);
    }

    /// Everyone finds firm ground after the land has changed, or drowns.
    pub(crate) fn find_footing(&mut self, land: &Land, today: u32) -> u32 {
        let lost = |region: u32| !land.regions[region as usize].is_habitable();
        let mut dead = Vec::new();
        for i in 0..self.len() {
            if self.livings[i].home().is_some_and(|home| lost(home as u32)) {
                self.livings[i].home = 0;
            }
            let duty = &mut self.livings[i].duty;
            if *duty > 0 && lost(*duty - 1) {
                *duty = 0;
            }
            for place in self.memories[i].places.iter_mut().filter(|place| place.region > 0) {
                if lost(place.region - 1) {
                    *place = Place::default();
                }
            }
            let plan = self.plans[i];
            let stranded = lost(plan.here);
            let cut_off = lost(plan.goal)
                || plan.next != plan.here && !land.can_go(plan.here as usize, plan.next as usize);
            let afloat =
                plan.next != plan.here && !land.is_beside(plan.here as usize, plan.next as usize);
            let refuge = if stranded { nearest_shore(land, plan.here as usize) } else { None };
            if stranded && refuge.is_none() {
                dead.push((i, Cause::Disaster));
                continue;
            }
            if !stranded && !cut_off {
                continue;
            }
            let here = refuge.map_or(plan.here, |region| region as u32);
            let child = plan.activity == Activity::Follow;
            let activity = if child { Activity::Follow } else { Activity::Rest };
            self.plans[i] = Plan { activity, here, goal: here, next: here, since: today };
            if stranded || afloat {
                [self.bodies[i].x, self.bodies[i].y] = land.regions[here as usize].camp;
                self.remember_moment(i, today, Moment::Fled, NOBODY);
            }
        }
        self.lose(&dead)
    }

    fn luck(&self, chance: Stream, i: usize, today: u32) -> Rng {
        chance.rng(u64::from(self.ids[i]) << 32 | u64::from(today))
    }

    fn hurt(&mut self, i: usize, harm: f32, today: u32) {
        // Wounds alone do not kill later: the blow already decided that.
        self.bodies[i].health = (self.bodies[i].health - harm).max(0.1);
        self.remember_moment(i, today, Moment::Survived, NOBODY);
    }

    /// Buries the dead, and notes who is where without them.
    fn lose(&mut self, dead: &[(usize, Cause)]) -> u32 {
        if dead.is_empty() {
            return 0;
        }
        for &(i, cause) in dead {
            self.this_year.deaths[cause as usize] += 1;
            self.release(i);
        }
        self.bury(dead);
        self.gather();
        dead.len() as u32
    }
}

/// The closest region next to this one where people can stand.
fn nearest_shore(land: &Land, region: usize) -> Option<usize> {
    (0..8)
        .filter_map(|k| land.neighbour(region, k))
        .filter(|&next| land.regions[next].is_habitable())
        .min_by(|&a, &b| land.distance(region, a).total_cmp(&land.distance(region, b)))
}
