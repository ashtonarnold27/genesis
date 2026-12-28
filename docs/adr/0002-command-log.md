# 2. History is a command log with snapshots

## Decision

Everything that influences a running world is a `Command`, recorded with the day it happened. A snapshot holds the present state and that log. Geography is never saved, because it can be rebuilt from the settings and the log. That stays true when [people reshape the land](0012-god-mode.md).

## Why

Recording the state of every year would grow without limit. With determinism in place, any moment can be rebuilt from the nearest earlier snapshot plus the commands that follow it. A branching timeline is then a copy of the log that takes a different turn.

Pause and speed are not commands. They change how a person watches history, not what happens in it.

## Cost

- Seeking takes time, so the spacing of snapshots trades memory against speed. [Time travel](0009-time-travel.md) describes how that is settled.
- Old snapshots stop working when the rules change. They carry `ENGINE_VERSION`, and a mismatch is reported to the person instead of producing a subtly wrong world.
