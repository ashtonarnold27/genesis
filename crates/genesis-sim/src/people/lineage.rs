//! Who everybody's parents were, and what became of them.
//!
//! The rest of the engine forgets the dead. This keeps a few numbers for
//! everyone who was ever born. Ids count births, so the place in the list says
//! whose numbers they are, and parents always come before their children. That
//! makes any question about ancestors or descendants one pass over the list.

use super::record::{Id, NOBODY, band_of};
use super::{CAUSES, Cause};
use crate::codec::Fields;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Birth {
    /// Nobody, for those who came from beyond the map.
    pub mother: Id,
    pub father: Id,
    /// On the same scale as [`Family::born`](super::record::Family::born).
    pub born: u32,
    /// Zero for the living.
    pub died: u32,
    /// The realm they came to rule, as in [`Realm::name`](crate::realms::Realm).
    pub realm: u32,
    /// Cause of death, band, rank and the sounds of their first words, packed
    /// into one number: 4, 3, 3 and 22 bits.
    marks: u32,
}

impl Birth {
    pub(super) fn new(mother: Id, father: Id, born: u32, band: u32, sounds: u32) -> Self {
        Self { mother, father, born, marks: band << 4 | sounds << 10, ..Self::default() }
    }

    /// Index of a [`Cause`]. It means nothing while they live.
    pub fn cause(&self) -> u32 {
        self.marks & 0xf
    }

    fn band(&self) -> u32 {
        self.marks >> 4 & 7
    }

    /// Zero for most people, and one more than the [`Form`](crate::realms::Form)
    /// of the realm for those who led one.
    pub fn rank(&self) -> u32 {
        self.marks >> 7 & 7
    }

    /// How their parents said their name. See [`pronounce`](super::tongue::pronounce).
    pub fn sounds(&self) -> u32 {
        self.marks >> 10
    }

    pub fn is_alive(&self) -> bool {
        self.died == 0
    }

    fn visit(&mut self, f: &mut impl Fields) {
        f.number(&mut self.mother);
        f.number(&mut self.father);
        f.number(&mut self.born);
        f.number(&mut self.died);
        f.number(&mut self.realm);
        f.number(&mut self.marks);
    }
}

const fn order(id: Id) -> usize {
    (id >> 3) as usize
}

/// Everyone who was ever born, in that order.
#[derive(Clone, Debug, Default)]
pub struct Lineage {
    births: Vec<Birth>,
}

impl Lineage {
    pub fn len(&self) -> usize {
        self.births.len()
    }

    pub fn is_empty(&self) -> bool {
        self.births.is_empty()
    }

    pub fn of(&self, id: Id) -> Option<&Birth> {
        // Births are counted from one.
        self.births.get(order(id).checked_sub(1)?).filter(|birth| birth.band() == band_of(id))
    }

    fn of_mut(&mut self, id: Id) -> Option<&mut Birth> {
        self.births.get_mut(order(id).checked_sub(1)?)
    }

    fn id_at(&self, slot: usize) -> Id {
        (slot as u32 + 1) << 3 | self.births[slot].band()
    }

    pub(super) fn add(&mut self, id: Id, birth: Birth) {
        self.births.push(birth);
        debug_assert_eq!(self.births.len(), order(id), "births are noted in order");
    }

    pub(super) fn end(&mut self, id: Id, today: u32, cause: Cause) {
        if let Some(birth) = self.of_mut(id) {
            birth.died = today;
            birth.marks |= cause as u32;
        }
    }

    /// Notes that somebody leads a realm. The highest rank they reach stays.
    pub(crate) fn crown(&mut self, id: Id, realm: u32, form: u32) {
        if let Some(birth) = self.of_mut(id)
            && birth.rank() <= form
        {
            birth.realm = realm;
            birth.marks = birth.marks & !(7 << 7) | (form + 1) << 7;
        }
    }

    fn parents(&self, id: Id) -> [Id; 2] {
        self.of(id).map_or([NOBODY; 2], |birth| [birth.mother, birth.father])
    }

    /// Whether two people are too closely related to raise children together:
    /// parents, grandparents, siblings, half siblings, and aunts and uncles.
    /// Cousins are not. A band is small, and would run out of couples.
    pub fn are_close(&self, one: Id, other: Id) -> bool {
        let near = |id: Id| {
            let [mother, father] = self.parents(id);
            [id, mother, father]
        };
        let [a, b] = [near(one), near(other)];
        let shares = |mine: [Id; 3], theirs: [Id; 3]| {
            // Their grandparents are the parents of the last two.
            mine.into_iter().filter(|&id| id != NOBODY).any(|id| {
                theirs.contains(&id)
                    || theirs[1..].iter().any(|&parent| self.parents(parent).contains(&id))
            })
        };
        shares(a, b) || shares(b, a)
    }

    /// The children of somebody, oldest first.
    pub fn children(&self, id: Id) -> impl Iterator<Item = Id> + '_ {
        let later = self.births.iter().enumerate().skip(order(id));
        later
            .filter(move |(_, birth)| birth.mother == id || birth.father == id)
            .map(|(slot, _)| self.id_at(slot))
    }

    /// Everyone who descends from somebody, oldest first.
    pub fn descendants(&self, id: Id) -> Vec<Id> {
        let first = order(id).max(1) - 1;
        // Parents come first, so one pass finds children of children too.
        let mut is_kin = vec![false; self.births.len().saturating_sub(first)];
        let mut kin = Vec::new();
        for (slot, birth) in self.births.iter().enumerate().skip(first + 1) {
            let descends = [birth.mother, birth.father].into_iter().any(|parent| {
                let before = order(parent).wrapping_sub(first + 1);
                parent == id || (parent != NOBODY && is_kin.get(before) == Some(&true))
            });
            if descends {
                is_kin[slot - first] = true;
                kin.push(self.id_at(slot));
            }
        }
        kin
    }

    pub(super) fn visit(&mut self, f: &mut impl Fields) {
        self.births.iter_mut().for_each(|birth| birth.visit(f));
    }

    /// Makes room for this many births, to be filled by `visit`.
    pub(super) fn clear(&mut self, births: u32) {
        self.births.clear();
        self.births.resize(births as usize, Birth::default());
    }

    /// Whether this can be a record of births. Saves may be damaged.
    pub(super) fn is_sound(&self, regions: u32) -> bool {
        self.births.iter().enumerate().all(|(slot, birth)| {
            [birth.mother, birth.father].into_iter().all(|parent| order(parent) <= slot)
                && birth.cause() < CAUSES as u32
                && birth.rank() <= 3
                && birth.realm >> 3 < regions
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One, two and three came first. Four is a child of one and two, five of
    /// four and three, and six of three and a stranger to them all.
    fn family() -> (Lineage, [Id; 7]) {
        let ids = [0, 1, 2, 3, 4, 5, 6].map(|n: u32| if n == 0 { 0 } else { n << 3 | (n % 5) });
        let mut lineage = Lineage::default();
        let parents = [(0, 0), (0, 0), (0, 0), (1, 2), (4, 3), (3, 0)];
        for (n, (mother, father)) in parents.into_iter().enumerate() {
            let id = ids[n + 1];
            lineage.add(id, Birth::new(ids[mother], ids[father], n as u32, band_of(id), 0x3f_ffff));
        }
        (lineage, ids)
    }

    #[test]
    fn descendants_are_found_through_both_parents() {
        let (lineage, ids) = family();
        assert_eq!(lineage.descendants(ids[1]), [ids[4], ids[5]]);
        assert_eq!(lineage.descendants(ids[3]), [ids[5], ids[6]]);
        assert_eq!(lineage.descendants(ids[6]), []);
        assert_eq!(lineage.children(ids[3]).collect::<Vec<_>>(), [ids[5], ids[6]]);
        assert_eq!(lineage.children(ids[1]).collect::<Vec<_>>(), [ids[4]]);
    }

    #[test]
    fn close_kin_are_told_from_cousins() {
        // Three and four are siblings, five and six their children with
        // strangers, and so cousins. Seven is a child of five.
        let parents = [(0, 0), (0, 0), (1, 2), (1, 2), (3, 0), (4, 0), (5, 0)];
        let mut lineage = Lineage::default();
        let id = |n: u32| n << 3;
        for (n, (mother, father)) in (1..).zip(parents) {
            lineage.add(id(n), Birth::new(id(mother), id(father), n, 0, 0));
        }
        let close = |a, b| {
            assert_eq!(lineage.are_close(id(a), id(b)), lineage.are_close(id(b), id(a)));
            lineage.are_close(id(a), id(b))
        };
        assert!(close(3, 4), "siblings");
        assert!(close(3, 5), "a parent");
        assert!(close(4, 5), "an aunt");
        assert!(close(3, 7), "a grandparent");
        assert!(!close(5, 6), "cousins");
        assert!(!close(1, 2), "strangers");
    }

    #[test]
    fn lives_end_and_ranks_only_rise() {
        let (mut lineage, ids) = family();
        lineage.crown(ids[4], 72, 2);
        lineage.crown(ids[4], 80, 0);
        lineage.end(ids[4], 900, Cause::Sea);
        let birth = lineage.of(ids[4]).unwrap();
        assert_eq!((birth.realm, birth.rank(), birth.died), (72, 3, 900));
        assert_eq!(birth.cause(), Cause::Sea as u32);
        assert!(!birth.is_alive() && lineage.of(ids[5]).unwrap().is_alive());
        assert!(lineage.of(ids[4] ^ 1).is_none(), "that is somebody else's id");
        assert!(lineage.is_sound(100) && !lineage.is_sound(9));
    }

    #[test]
    fn nobody_can_be_their_own_ancestor() {
        let (mut lineage, ids) = family();
        lineage.births[1].mother = ids[5];
        assert!(!lineage.is_sound(100));
    }
}
