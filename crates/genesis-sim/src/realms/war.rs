//! Who goes to war, how the days of it pass, and what ends it.

use genesis_core::Rng;

use crate::land::Land;
use crate::people::People;
use crate::works::Works;

use super::{News, Realms, Stance, Town, YEAR};

/// Longest that a war goes on.
const LONGEST_WAR: u32 = 3 * YEAR;
/// Share of the grown people that a ruler can call on.
const LEVY: f32 = 0.22;

impl Realms {
    /// Calls people up for the wars of the day, and lets the others go home.
    pub(super) fn muster(&self, land: &Land, people: &mut People, towns: &[Town]) {
        for living in &mut people.livings {
            let over = living.duty > 0 && !self.is_embattled(living.duty as usize - 1);
            if over {
                living.duty = 0;
            }
        }
        for war in self.wars() {
            for town in towns.iter().filter(|town| town.realm == war.attacker) {
                if land.distance(town.region, war.target as usize) > 11.0 {
                    continue;
                }
                let duty = war.target + 1;
                let mut able: Vec<usize> = town
                    .adults
                    .iter()
                    .map(|&i| i as usize)
                    .filter(|&i| people.dependents(i) == 0 && people.bodies[i].health > 0.6)
                    .collect();
                let called = able.iter().filter(|&&i| people.livings[i].duty == duty).count();
                let wanted = (town.adults.len() as f32 * LEVY) as usize;
                // The boldest go first.
                able.sort_by(|&a, &b| {
                    people.traits[b].bold.total_cmp(&people.traits[a].bold).then(a.cmp(&b))
                });
                able.retain(|&i| people.livings[i].duty == 0);
                for &i in able.iter().take(wanted.saturating_sub(called)) {
                    people.livings[i].duty = duty;
                }
            }
        }
    }

    /// A day of every war: whoever has arrived fights whoever lives there.
    pub(super) fn fight(
        &mut self,
        works: &mut Works,
        people: &mut People,
        rng: &mut Rng,
        today: u32,
    ) {
        for slot in 0..self.relations.len() {
            let war = self.relations[slot];
            if !war.is_war() {
                continue;
            }
            let region = war.target as usize;
            let site = works.sites[region];
            let defender = war.other(war.attacker).unwrap_or(0);
            let (mut attackers, mut defenders) = (Vec::new(), Vec::new());
            for i in people.at(region) {
                let living = &people.livings[i];
                if living.duty == war.target + 1 {
                    attackers.push(i);
                } else if living.home() == Some(region) && people.is_grown(i, today) {
                    defenders.push(i);
                }
            }
            let ours = attackers.len() as f32 * people.arms_of(&attackers, works);
            let theirs = defenders.len() as f32 * site.arms() * site.walls();
            let edge = ours / (ours + theirs).max(1.0);
            let mut losses = [0.0_f32; 2];
            if !attackers.is_empty() {
                for (side, group, against) in [
                    (0, &attackers, theirs / ours.max(1.0)),
                    (1, &defenders, ours / theirs.max(1.0)),
                ] {
                    for &i in group {
                        if rng.unit() < 0.0035 * against.min(3.0) {
                            people.bodies[i].health = -1.0;
                            losses[side] += 1.0;
                        }
                    }
                }
            }
            for (id, lost) in [(war.attacker, losses[0]), (defender, losses[1])] {
                if let Some(slot) = self.slot(id).filter(|_| lost > 0.0) {
                    let size = people.living_in(works, id).max(10);
                    self.realms[slot].weary += 2.0 * lost / size as f32;
                }
            }
            let siege = &mut works.sites[region].siege;
            *siege = (*siege + if ours > 0.0 { 0.05 * (edge - 0.42) } else { -0.01 }).max(0.0);
            let taken = *siege >= 1.0;
            let lasted = today - war.since;
            let tired = self.find(war.attacker).is_none_or(|realm| realm.weary > 0.55);
            let gone = site.realm != defender || self.find(defender).is_none();
            if !taken && !gone && !tired && lasted < LONGEST_WAR {
                continue;
            }
            *siege = 0.0;
            let relation = &mut self.relations[slot];
            (relation.stance, relation.since) = (Stance::Peace as u32, today);
            let name = |id: u32| self.find(id).map_or(0, |realm| realm.name);
            let (one, two) = (name(war.attacker), name(defender));
            if taken {
                let site = &mut works.sites[region];
                (site.realm, site.unrest) = (war.attacker, 0.35);
                self.record(today, News::Captured, one, two, region);
            } else if !gone {
                self.record(today, News::Repelled, two, one, region);
            }
        }
    }
}
