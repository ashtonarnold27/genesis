# 24. Put a whole history into a link

## Decision

A link can lead to one day of a world, with everything that people did to it before. It holds the settings, the day, the list of changes, a fingerprint of the world on that day, and what the map showed. A link to year 200 of an untouched world is about 120 characters long, and so is one to year 2.

Whoever opens it watches the world grow up to that day, and can stop on the way.

## Why it works

A world is its seed, its settings and its [command log](0002-command-log.md). The rest can always be worked out again, so the rest does not have to be sent. There is no server that keeps shared worlds, and none is needed.

Travelling to a day already repeated the recorded changes on the way ([time travel](0009-time-travel.md)). A link only hands the timeline a list of changes that lie ahead, and a day to go to.

## The fingerprint

On arrival, the engine compares its own state with the fingerprint in the link. If they are equal, the page says so: every person, field and price is as it was. If they are not, the link was made with other rules, and the page says that instead of showing another history as if it were the same.

Comparing the version of the engine would be easier. But that says what should be the case, and the fingerprint says what is.

## Keeping it short

A stroke of the brush is a dozen dabs or more. Written as plain numbers, four strokes and a drought took 5,100 characters. Now they take 1,900:

- **Steps instead of fractions.** The page moves each dab to the nearest eighth of a cell before the engine sees it. Nobody can see that, and the numbers become whole.
- **Differences instead of positions.** The next dab is near the last one and has the same size, so most numbers fit into one byte.
- **An exception for all others.** Worlds from before this change hold numbers that lie between steps. Those are written in full, so every history stays exact.

Above 8,000 characters there is no link, because some programs cut long addresses off. The page then points to world files, which carry everything.

## Trust

Anybody can write a link. Every number is checked while it is read, a day may be at most 1,000 years away, and the engine limits all values once more. Whatever cannot be read opens the plain world and says so. A test feeds the reader 3,000 pieces of nonsense.

## What it costs

- The reader waits for the history to happen again. It takes seconds for a young world and minutes for a very old one, and the Share dialog says roughly how long before anybody copies the link.
- A link leads to one line of history. Other branches need a world file.
- When the rules of the engine change, old links to a day no longer lead to the same history.
