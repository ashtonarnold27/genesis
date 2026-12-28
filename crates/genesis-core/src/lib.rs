//! Deterministic building blocks shared by every Genesis crate.
//!
//! Everything here gives bit-identical results on every platform. That property
//! carries the whole project: saves, replays and branching timelines all assume
//! that the same inputs produce the same world.

pub mod grid;
pub mod hash;
pub mod math;
pub mod noise;
pub mod random;

pub use grid::Grid;
pub use hash::StateHasher;
pub use noise::Noise;
pub use random::{Rng, Stream, seed_from_text};
