//! A small binary format for snapshots.
//!
//! Written by hand because the format has to be stable, exact for floats and
//! safe on damaged input, and it only needs four types.

use std::fmt;

use genesis_core::StateHasher;

const MAGIC: &[u8; 4] = b"GNSS";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SnapshotError {
    /// Not a snapshot, cut short, or altered.
    Damaged,
    /// Written by an engine whose rules differ. Replay the log instead.
    WrongVersion,
    /// Taken from a different world.
    WrongWorld,
}

impl fmt::Display for SnapshotError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Damaged => "the snapshot is damaged",
            Self::WrongVersion => "the snapshot is from a different engine version",
            Self::WrongWorld => "the snapshot belongs to a different world",
        })
    }
}

impl std::error::Error for SnapshotError {}

/// Walks over the fields of a piece of state.
///
/// Saving, loading and hashing all go through one `visit` method per type, so
/// a new field cannot be saved but forgotten in the hash, or the reverse.
pub trait Fields {
    fn number(&mut self, value: &mut u32);
    fn float(&mut self, value: &mut f32);
}

/// Visits an array whose length both sides already know.
pub fn visit_f32s(values: &mut [f32], fields: &mut impl Fields) {
    for value in values {
        fields.float(value);
    }
}

impl Fields for Writer {
    fn number(&mut self, value: &mut u32) {
        self.u32(*value);
    }

    fn float(&mut self, value: &mut f32) {
        self.f32(*value);
    }
}

impl Fields for StateHasher {
    fn number(&mut self, value: &mut u32) {
        self.write_u64(u64::from(*value));
    }

    fn float(&mut self, value: &mut f32) {
        self.write_u64(u64::from(value.to_bits()));
    }
}

/// Fills fields from a snapshot. After damaged input it yields zeros and
/// remembers the failure, which `finish` reports.
impl Fields for Reader<'_> {
    fn number(&mut self, value: &mut u32) {
        *value = self.u32().unwrap_or_else(|_| self.spoil());
    }

    fn float(&mut self, value: &mut f32) {
        *value = self.f32().unwrap_or_else(|_| self.spoil());
    }
}

pub struct Writer(Vec<u8>);

impl Writer {
    pub fn new() -> Self {
        Self(MAGIC.to_vec())
    }

    pub fn u32(&mut self, value: u32) {
        self.0.extend(value.to_le_bytes());
    }

    pub fn u64(&mut self, value: u64) {
        self.0.extend(value.to_le_bytes());
    }

    pub fn f32(&mut self, value: f32) {
        self.0.extend(value.to_le_bytes());
    }

    pub fn f32s(&mut self, values: &[f32]) {
        self.u32(values.len() as u32);
        for &value in values {
            self.f32(value);
        }
    }

    pub fn finish(self) -> Vec<u8> {
        self.0
    }
}

pub struct Reader<'a> {
    rest: &'a [u8],
    spoiled: bool,
}

impl<'a> Reader<'a> {
    pub fn new(bytes: &'a [u8]) -> Result<Self, SnapshotError> {
        let rest = bytes.strip_prefix(MAGIC).ok_or(SnapshotError::Damaged)?;
        Ok(Self { rest, spoiled: false })
    }

    fn take<const N: usize>(&mut self) -> Result<[u8; N], SnapshotError> {
        let (head, rest) = self.rest.split_first_chunk::<N>().ok_or(SnapshotError::Damaged)?;
        self.rest = rest;
        Ok(*head)
    }

    pub fn u32(&mut self) -> Result<u32, SnapshotError> {
        Ok(u32::from_le_bytes(self.take()?))
    }

    pub fn u64(&mut self) -> Result<u64, SnapshotError> {
        Ok(u64::from_le_bytes(self.take()?))
    }

    /// Rejects NaN and infinity, which must never enter simulation state.
    pub fn f32(&mut self) -> Result<f32, SnapshotError> {
        let value = f32::from_le_bytes(self.take()?);
        if value.is_finite() { Ok(value) } else { Err(SnapshotError::Damaged) }
    }

    /// Reads into a field whose size is already known.
    pub fn f32s_into(&mut self, target: &mut [f32]) -> Result<(), SnapshotError> {
        if self.u32()? as usize != target.len() {
            return Err(SnapshotError::Damaged);
        }
        for slot in target {
            *slot = self.f32()?;
        }
        Ok(())
    }

    /// Reports whether any field so far could not be read.
    pub fn check(&self) -> Result<(), SnapshotError> {
        if self.spoiled { Err(SnapshotError::Damaged) } else { Ok(()) }
    }

    fn spoil<T: Default>(&mut self) -> T {
        self.spoiled = true;
        self.rest = &[];
        T::default()
    }

    pub fn finish(self) -> Result<(), SnapshotError> {
        if self.rest.is_empty() && !self.spoiled { Ok(()) } else { Err(SnapshotError::Damaged) }
    }
}
