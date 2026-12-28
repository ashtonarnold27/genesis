# 6. Plain arrays instead of a game engine

## Decision

Simulation state is stored in plain parallel arrays, updated by ordinary functions in a fixed order. Weather has one array per attribute. People have one array per group of attributes that are used together: a body, a plan, a memory, and so on. There is no general entity system.

## Why

The layout is fast to walk, simple to snapshot and hash, and has the fixed order that determinism needs. A library such as Bevy's ECS is more flexible, but its scheduling and storage order would have to be constrained to get there. The engine also stays small: about 92 KB compressed, people included.

## Cost

Some plumbing is written by hand. To keep it honest, each kind of record has one `visit` method that saving, loading and hashing all share, so a new field cannot be saved but left out of the hash.
