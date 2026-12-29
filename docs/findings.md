# Findings

What came out of asking questions of 40 worlds, and then of 40 others. Everything here is a finding about this simulation, and not about the real world.

Each world lived through both sides of a question for 100 years, with engine version 10. A shift is the typical difference within one world, with a 95% range. [Record 18](adr/0018-experiments.md) explains the test. To repeat any of it, run `npm run ask -- islands 40 100` for the first forty worlds and `npm run ask -- islands 40 100 40` for the next. The worlds are fixed, so the numbers come out the same.

## In short

The first forty worlds were searched: eight measures for each question. The table has all that passed there, corrected for the eight. The other forty worlds then tested exactly these, in the direction they had.

| Question                            | Found first                   | Shift                |       p | In fresh worlds      | One-sided p | Held up |
| ----------------------------------- | ----------------------------- | -------------------- | ------: | -------------------- | ----------: | ------- |
| What do islands change?             | Fewer languages               | −1 (−1.5 to −0.5)    |   0.023 | −0.5 (−1 to 0.5)     |        0.13 | **No**  |
| Do mountains keep people apart?     | More settlements              | +4.5 (1.5 to 7.5)    |   0.036 | −1.5 (−4.5 to 2)     |           1 | **No**  |
|                                     | More hunger, yearly per 1,000 | +1.08 (0.33 to 1.78) |   0.036 | +1.37 (0.58 to 2.2)  |      0.0005 | Yes     |
| What if a third of the rain failed? | More hunger, yearly per 1,000 | +1.37 (0.94 to 1.81) | <0.0001 | +1.29 (0.82 to 1.73) |     <0.0001 | Yes     |
|                                     | Fewer realms                  | −0.5 (−1 to −0.5)    |   0.028 | −0.5 (−0.5 to 0.5)   |        0.16 | **No**  |
| What do two dozen newcomers change? | More people                   | +73 (47 to 100)      | <0.0001 | +81 (46 to 113)      |     <0.0001 | Yes     |
|                                     | More languages                | +1.5 (1 to 2)        | <0.0001 | +1 (0.5 to 1.5)      |     <0.0001 | Yes     |
|                                     | More settlements              | +4.5 (2 to 7.5)      |   0.007 | +5 (2.5 to 8)        |      0.0002 | Yes     |

Nothing stood out when the world got 4° warmer, or 70 years after a plague. The placebo, a hundredth of a degree, sent histories elsewhere and moved nothing in particular, as it should.

The predictions for the fresh worlds were committed before those worlds were run ([7f60987](https://github.com/ashtonarnold27/genesis/commit/7f60987), and [5f61226](https://github.com/ashtonarnold27/genesis/commit/5f61226) for the newcomers).

## One that fell

I expected islands to have more languages: water keeps people apart, and people who live apart drift apart in speech. The first forty worlds said the opposite, 4 against 5, and it passed the test.

So I went looking for a reason:

1. _The first camps are closer together on islands._ No. The closest two are 370 km apart on islands and 364 km on continents.
2. _More peoples die out._ A little. After 100 years, 4.4 of the five founding peoples still have ten members or more on continents, and 4.1 on islands.
3. _Islanders cannot spread far enough to lose touch._ The furthest tenth of a people do live 34 km closer to the others on islands (9 to 53). But island worlds whose peoples spread further do not have more languages. The correlation is 0.02.

That is as far as I got when the fresh worlds came in, and there the difference is half as large and may well be luck. I had started to explain something that may not be there. There can still be a small difference, since both runs point the same way. But if there is one, it takes more than forty worlds to be sure of it.

This is why the page has a button that says "Check in fresh worlds".

## What held up

**Two dozen strangers matter more than anything else I tried.** They arrive in year 30. Seventy years later there are some eighty more people, about three for each newcomer, and one more language. My reading is that they bring families and a way of speaking of their own, and that both stay.

**Mountains bring hunger.** This is the third time. An earlier version of the engine showed it, and the rules have changed twice since. My guess is that high land is cold and grows less.

**Drought brings hunger.** The range is far from zero in both runs.

Drought also shows how much two looks can differ. The first forty worlds saw no clear loss of people: 24 fewer, from 54 fewer to 8 more. The others had 77 fewer (43 to 110). Either the first look missed something, or the second one had luck. Strictly, that is now a new finding, and it would need fresh worlds of its own.

So here is the prediction, committed before worlds 81 to 120 were run ([5c85ef8](https://github.com/ashtonarnold27/genesis/commit/5c85ef8)): after 100 years with a third less rain, fewer people are alive. One measure, one direction, and it holds up if the one-sided p is below 0.05.

It did not hold up. In worlds 81 to 120, there were 21 fewer people, from 54 fewer to 12 more, with a one-sided p of 0.096. All three runs point the same way, so I still think that drought costs some lives. But I said beforehand what would count, and this does not. Hunger came back for the third time: 0.96 more deaths a year per 1,000 (0.63 to 1.26, p < 0.0001). My guess is that more people go hungry, and that the births of later years make up for most of it.

**A plague is forgotten.** It kills in the year it comes. Seventy years later, no number stands out.

## What the second look says about the first

Of the eight findings, the four with a p below 0.01 all came back. Of the four between 0.02 and 0.04, one did. That is what one should expect: a p-value near the limit is a reason to look again, and not a conclusion.

## What not to read into this

- "Nothing" means nothing that 40 worlds could show. A small effect may still be there.
- Reasons given here are guesses unless it says how they were tested.
- Shifts in the first forty worlds are likely too large. Whatever is picked for standing out tends to have had some luck on its side.
