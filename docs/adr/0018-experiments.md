# 18. One world proves nothing, so ask many

## Decision

The page can put a question to a few dozen worlds, such as "what do islands change?" or "does a plague leave a mark?". Each world lives through both sides, and a statistical test says whether the difference is more than luck.

## Why

While I worked on [ships](0017-sea.md), I grew the world `genesis` with and without boats. With them, it ended with 71% more people. It would have made a fine headline. Then I grew `atoll`, and there boats came with 47% fewer.

Small differences grow over centuries until two histories have little in common. So any single comparison shows a large effect of anything. The branches of the timeline have the same trap built in, and it takes something like this to stay honest.

## Pairs

Worlds differ from each other far more than either side of a question does. So worlds are compared with themselves. If the question is about something that happens, such as a plague, both sides share one history until that year, and go on from the same snapshot. If it is about the land, both sides come from the same seed.

## The test

Numbers of people are skewed, and one odd world can drag an average anywhere. So everything goes by ranks:

- **How large is it?** Take the difference in every world, and the middle between every two of them. The median of all those is the estimate (Hodges and Lehmann), and counting in from both ends gives a 95% range.
- **Could it be luck?** If a side did nothing, each world would be as likely to rise as to fall. The Wilcoxon signed-rank test counts how many of the 2ⁿ ways to deal out the signs look at least this lopsided. The counts are exact, not an approximation.

These are the same calculation seen from two ends, so the range and the test never contradict each other. There is no random resampling in it either, so the same worlds always give the same answer.

## Three ways to fool oneself, and what is done about them

- **Asking many things at once.** Out of twenty measures that nothing happened to, one looks remarkable. The page shows eight, so each has to clear a higher bar (Holm's correction). What passes only without it is called "may be luck".
- **Stopping when it looks good.** The dots appear as worlds finish, but verdicts only come at the end. Whoever stops early is told to take it as a hint.
- **Trusting the machinery.** One of the questions is a placebo. A hundredth of a degree sends every history down another path, without a reason for them to go any better or worse. It should find nothing. My first placebo was a light shower, and that was too weak: ten years on, four of six worlds had not noticed it. A test that nothing happens to cannot find a fault in anything. The hundredth of a degree changed all of eight worlds, mostly within a year. A test in the repository does the same with random numbers, 600 times.

## Asking again

What stands out among eight measures may still be luck, and correcting for it only makes that rarer. The strongest answer is to look again. So once something comes out clear, "Check in fresh worlds" runs the same question in as many worlds that had no part in the first answer.

The second time, only what was clear is tested, and only in the direction it had. That is fewer things to be fooled by, so each needs less to pass. The other measures are drawn, but get no verdict: otherwise the search would simply start over.

`npm run ask -- islands 40 100 40` does the same on the command line, and [the findings](../findings.md) have been through it.

## Many workers, after all

One world runs in [one worker](0004-single-worker.md), because splitting it would need shared memory. Many worlds have nothing to say to each other, so each gets a worker of its own, up to six. The page compiles the engine once and hands it to all of them. Whoever is done takes the next world, so a crowded one holds nobody up.

Every dot is a real world. Its last day is kept, and a click goes there.

## What it costs

- Time. Twelve worlds over 60 years took five minutes here with three workers, on a machine that was busy with other work.
- About 80 MB of memory for each worker. Devices with little memory get two.
- The rank test assumes that differences spread evenly to both sides of their middle. Where they do not, the chance is a little off.
