//! Pins exact output. `scripts/check-parity.mjs` checks the WebAssembly build
//! against the same file, which proves both targets agree to the last bit.
//!
//! If a change is meant to alter worlds, raise `ENGINE_VERSION` when it affects
//! the simulation, then regenerate the fixture:
//! `cargo run --release -- hash 400 ember-coast genesis aurora > fixtures/golden.txt`

use std::process::Command;

#[test]
fn output_matches_the_recorded_fingerprints() {
    let golden = include_str!("../../../fixtures/golden.txt");
    let output = Command::new(env!("CARGO_BIN_EXE_genesis"))
        .args(["hash", "400", "ember-coast", "genesis", "aurora"])
        .output()
        .unwrap();
    assert_eq!(String::from_utf8(output.stdout).unwrap(), golden);
}
