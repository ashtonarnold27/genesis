//! A small binary format for snapshots.
//!
//! Written by hand because the format has to be stable, exact for floats and
//! safe on damaged input, and it only needs four types.

use std::fmt;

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

pub struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    pub fn new(bytes: &'a [u8]) -> Result<Self, SnapshotError> {
        bytes.strip_prefix(MAGIC).map(Self).ok_or(SnapshotError::Damaged)
    }

    fn take<const N: usize>(&mut self) -> Result<[u8; N], SnapshotError> {
        let (head, rest) = self.0.split_first_chunk::<N>().ok_or(SnapshotError::Damaged)?;
        self.0 = rest;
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

    pub fn finish(self) -> Result<(), SnapshotError> {
        if self.0.is_empty() { Ok(()) } else { Err(SnapshotError::Damaged) }
    }
}
