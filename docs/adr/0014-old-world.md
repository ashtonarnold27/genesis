# 14. The page brings a world that is already old

## Decision

The guided tour opens a world that has lived through 270 years. It is a save like any other: a script grows it with the same engine, packs the present and four earlier moments into one compressed file of a few megabytes, and the publish workflow puts that next to the page. It is only downloaded when somebody asks for it.

## Why

**Emergence takes time.** Villages, trade and realms need a century or more. Somebody who has one minute for this project would otherwise see a hundred people looking for berries.

**It is not a fake.** Nothing in the file was arranged. `npm run showcase` produces it from the seed `aurora`, and anyone who types that word and waits will get the same history.

**Growing it on each release keeps it honest.** A save only fits the engine version that made it. A file in the repository would go stale as soon as a rule changes, and a megabyte or two would be added to the history of the repository each time.

## Cost

Publishing takes about two minutes longer. A local copy has no old world until the script has run, so the tour then uses whatever world is open and leaves out the stops that have nothing to show.

Travelling to a year between the stored moments has to simulate the years since the last one, which takes up to half a minute far back in time.
