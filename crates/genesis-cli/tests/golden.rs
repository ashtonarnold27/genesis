//! Pins exact output. `scripts/check-parity.mjs` checks the WebAssembly build
//! against the same file, which proves both targets agree to the last bit.
//!
//! The first worlds cover the land and its first people. The last one runs for
//! forty years, by when it has fields, homes and roads.
//!
//! If a change is meant to alter worlds, raise `ENGINE_VERSION` when it affects
//! the simulation, then write the output of `genesis hash <days> <seed>` for
//! each line of `fixtures/golden.txt` back into it. `upheaval.txt` is the same
//! for worlds in which every possible deed is done.

use std::process::Command;

fn check(command: &str, fixture: &str) {
    for golden in fixture.lines() {
        let mut fields = golden.split(' ');
        let (seed, days) = (fields.next().unwrap(), fields.next().unwrap());
        let output = Command::new(env!("CARGO_BIN_EXE_genesis"))
            .args([command, days, seed])
            .output()
            .unwrap();
        assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), golden);
    }
}

#[test]
fn output_matches_the_recorded_fingerprints() {
    check("hash", include_str!("../../../fixtures/golden.txt"));
}

#[test]
fn deeds_have_the_recorded_outcome() {
    check("upheaval", include_str!("../../../fixtures/upheaval.txt"));
}
