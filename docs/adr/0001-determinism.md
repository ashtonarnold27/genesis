# 1. Same seed, same world, on every machine

## Decision

A world depends only on its seed, its settings and its commands. The native build and the WebAssembly build must agree to the last bit.

## Why

Saves, replay, branching timelines, shared links and bug reports all become simple once this holds. It also lets tests run natively, where they are fast, and still speak for the browser.

## How

- **Maths.** Rust documents `sin`, `exp`, `powf` and similar functions as [varying by platform and Rust version](https://doc.rust-lang.org/std/primitive.f32.html). `genesis_core::math` uses the `libm` crate on every target instead, and `clippy.toml` rejects the standard versions. Basic arithmetic and `sqrt` are exactly specified, so they are used directly.
- **Randomness.** Values are looked up by purpose, place and time (`Stream`), not drawn from a shared sequence. Adding a random choice to one system cannot change another.
- **Order.** State lives in arrays with a fixed order. Hash maps, clocks and thread timing never touch it.
- **NaN.** WebAssembly leaves [NaN bit patterns](https://www.webassembly.org/docs/nondeterminism/) open, so NaN must never enter state. Commands and snapshots are checked where they come in.

`fixtures/golden.txt` pins the fingerprints of three worlds and 400 days of their history. `cargo test` checks the native build against it, and `npm run test:parity` checks the WebAssembly build.

## Cost

Slightly slower maths, and a rule that contributors must follow. A deliberate change to world generation changes every world, so the fixture has to be regenerated with it.
