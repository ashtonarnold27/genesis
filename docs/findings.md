# Findings

What came out of asking questions of 40 worlds at a time. Everything here is a finding about this simulation, and not about the real world.

Each world lived through both sides of a question for 100 years, with engine version 10. A shift is the typical difference within one world, with a 95% range. The chance is how likely so lopsided a result would be if nothing had been going on. It is corrected for looking at eight things at once, but not for asking seven questions. [Record 18](adr/0018-experiments.md) explains the method.

To repeat any of it: `npm run ask -- islands 40 100`. The worlds are fixed, so the numbers come out the same.

## In short

| Question                            | What stood out                | Shift                |  Chance |
| ----------------------------------- | ----------------------------- | -------------------- | ------: |
| What do islands change?             | Fewer languages               | −1 (−1.5 to −0.5)    |   0.023 |
| Do mountains keep people apart?     | More settlements              | +4.5 (1.5 to 7.5)    |   0.036 |
|                                     | More hunger, yearly per 1,000 | +1.08 (0.33 to 1.78) |   0.036 |
| What if it got 4° warmer?           | Nothing                       |                      |         |
| What if a third of the rain failed? | More hunger, yearly per 1,000 | +1.37 (0.94 to 1.81) | <0.0001 |
|                                     | Fewer realms                  | −0.5 (−1 to −0.5)    |   0.028 |
| Does a plague leave a mark?         | Nothing that lasts            |                      |         |
| What do two dozen newcomers change? | More people                   | +73 (47 to 100)      | <0.0001 |
|                                     | More languages                | +1.5 (1 to 2)        | <0.0001 |
|                                     | More settlements              | +4.5 (2 to 7.5)      |   0.007 |
| What does a passing shower change?  | PENDING                       |                      |         |

## What I expected, and got wrong

**Islands would have more languages.** People who live apart stop talking, and languages drift. So water between people should give more of them. It gives fewer: 4 instead of 5, in the middle.

I looked for the reason:

1. _The first camps are closer together on islands._ No. The closest two are 370 km apart on islands and 364 km on continents.
2. _More peoples die out._ A little. After 100 years, 4.4 of the five founding peoples still have ten members or more on continents, and 4.1 on islands.
3. _Islanders cannot move far enough from their own people to lose touch._ In part. The furthest tenth of a people live 34 km closer to the others on islands (9 to 53). But if that were the whole story, island worlds whose peoples spread further would have more languages, and they do not: the correlation is 0.02.

On continents, one people often splits into two languages, with 5.4 languages from 4.4 peoples. On islands it hardly happens, with 4.3 from 4.1. Why the sea holds a people together is still open. My next guess is boats: an island people with ships may be closer in days than one spread over hills.

**Mountains would have more languages.** The middle world has half a language more, which could well be luck.

## What held up

**Mountains bring hunger.** An earlier version of the engine showed this in the same 40 worlds, with +1.76 deaths a year per 1,000 people. The rules have changed twice since, and I wrote down beforehand that it should come back. It did, at +1.08. My guess at the reason is that high land is cold and grows less, but I have not tested it.

**Drought is the clearest result of all.** There are not clearly fewer people: 24 fewer, with a range from 54 fewer to 8 more.

**Two dozen strangers matter more than anything else I tried.** They arrive in year 30. Seventy years later there are three people for each newcomer who would not have been there, and one or two more languages. A plague takes people away and the rest fill the gap. My reading is that newcomers bring a way of speaking and families of their own, and that both stay.

**A plague is forgotten.** It kills in the year it comes. Seventy years later, no number stands out.

## What not to read into this

- "Nothing" means nothing that 40 worlds could show. A small effect may still be there.
- Seven questions with eight measures each are 56 chances to be fooled, and the correction covers only the eight. The results near 0.03 deserve a second look in fresh worlds. The drought does not need one.
- The search for a reason behind the islands came after the result, with no correction. It is a source of guesses.

## The second look

Three results were worth testing again, in worlds 41 to 80, which had no part in the first answers. These predictions were committed before the run:

1. Islands have fewer languages.
2. High mountains bring more hunger, and more settlements.
3. Less rain brings more hunger. It also leaves fewer realms, though I would not bet on that one.
4. Newcomers bring more people, more languages and more settlements. (Added later, and also before its run.)

The run had not finished when this was written.
