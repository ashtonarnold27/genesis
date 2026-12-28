//! The land as it is now, which may differ from the land as it was made.
//!
//! Changed land is a pure function of the first world and the acts that shaped
//! it, so it is never saved. Working it out takes a few hundred milliseconds,
//! which is too long for scrubbing through time, so recent results are kept.

use std::sync::{Arc, Mutex, PoisonError};

use genesis_worldgen::{Canvas, World};

use crate::acts::Act;
use crate::environment::Norms;
use crate::land::Land;

/// Results to keep. Each takes about 40 MB for a world of the usual size.
const KEPT: usize = 3;

/// One state of the land, with everything that follows from it.
pub struct Ground {
    pub world: World,
    pub(crate) land: Arc<Land>,
    pub(crate) norms: Arc<Norms>,
    /// The acts that shaped it, oldest first.
    acts: Vec<Act>,
    /// Ready for the next act. The land of day 0 has none until it is needed.
    canvas: Option<Canvas>,
}

impl Ground {
    fn new(world: World, acts: Vec<Act>, canvas: Option<Canvas>) -> Self {
        let (land, norms) = (Arc::new(Land::new(&world)), Arc::new(Norms::new(&world)));
        Self { world, land, norms, acts, canvas }
    }
}

/// The first land of a world, and the latest others that were worked out.
///
/// All copies of a simulation share one atlas. It is only a cache: what it
/// holds affects how soon an answer comes, and never the answer.
pub(crate) struct Atlas {
    pub first: Arc<Ground>,
    recent: Mutex<Vec<Arc<Ground>>>,
}

impl Atlas {
    pub fn new(world: &World) -> Self {
        let first = Arc::new(Ground::new(world.clone(), Vec::new(), None));
        Self { first, recent: Mutex::new(Vec::new()) }
    }

    /// The land after these acts, if it is known already.
    pub fn find(&self, acts: &[Act]) -> Option<Arc<Ground>> {
        if acts.is_empty() {
            return Some(self.first.clone());
        }
        let mut recent = self.recent.lock().unwrap_or_else(PoisonError::into_inner);
        let at = recent.iter().position(|ground| ground.acts == acts)?;
        // The latest one used comes last, and is dropped last.
        let found = recent.remove(at);
        recent.push(found.clone());
        Some(found)
    }

    fn keep(&self, ground: &Arc<Ground>) {
        let mut recent = self.recent.lock().unwrap_or_else(PoisonError::into_inner);
        if recent.len() >= KEPT {
            recent.remove(0);
        }
        recent.push(ground.clone());
    }
}

/// Land that is being changed, before the consequences are worked out.
#[derive(Clone)]
pub(crate) struct Draft {
    pub canvas: Canvas,
    acts: Vec<Act>,
}

impl Draft {
    /// Picks up the brush where `ground` left off.
    pub fn of(ground: &Ground) -> Self {
        let canvas = ground.canvas.clone().unwrap_or_else(|| Canvas::new(&ground.world));
        Self { canvas, acts: ground.acts.clone() }
    }

    /// Repeats acts on the first land.
    pub fn from_acts(atlas: &Atlas, acts: Vec<Act>) -> Self {
        let mut draft = Self::of(&atlas.first);
        acts.into_iter().for_each(|act| draft.add(act));
        draft
    }

    pub fn add(&mut self, act: Act) {
        if let Some(dab) = act.dab() {
            self.canvas.dab(dab);
            self.acts.push(act);
        }
    }

    /// Works out what follows.
    pub fn finish(self, atlas: &Atlas) -> Arc<Ground> {
        if let Some(known) = atlas.find(&self.acts) {
            return known;
        }
        let world = atlas.first.world.reshaped(&self.canvas);
        let ground = Arc::new(Ground::new(world, self.acts, Some(self.canvas)));
        atlas.keep(&ground);
        ground
    }
}
