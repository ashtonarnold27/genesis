# 6. Plain arrays instead of a game engine

## Decision

Simulation state is stored as one array per attribute, updated by ordinary functions in a fixed order. There is no general entity system.

## Why

The layout is fast to walk, simple to snapshot and hash, and has the fixed order that determinism needs. A library such as Bevy's ECS is more flexible, but its scheduling and storage order would have to be constrained to get there. The engine also stays small: about 42 KB compressed.

## Cost

Some plumbing is written by hand. This is worth revisiting if the Life milestone needs many combinations of components.
