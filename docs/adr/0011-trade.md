# 11. Prices are local, and news of them walks

## Decision

There is no money, no world market and no list of prices. Each settlement values five goods (food, timber, ore, tools and cloth) in days of food. The value drifts towards what plenty or want makes of it: a town with half the tools it could use values them more every day until some arrive.

Nobody sees the prices of another place. People remember what things were worth where they have been, and tell each other. A trader compares home with a remembered market, takes what is cheap at home and dear there, and finds out on arrival whether the memory still holds.

## Why

**Trade needs a reason.** Timber comes from woods, cloth from country with herds, and ore can be dug from about a quarter of the land. Tools need ore and timber. Each good has a use that shows up elsewhere: tools speed up farming, timber builds homes and warms them, and cloth keeps out the cold. A town that lacks something is worse off, so the difference in value is real.

**One rule for work and trade.** Making things and carrying them are options like any other. The engine works out what a day of it is worth in food, and the consideration `Worth` puts that on the same scale as hunger or company. A person who has practised a craft gets more done, so it is worth more to them, and specialists appear without a profession being assigned.

**Slow news makes geography matter.** With perfect knowledge, differences would vanish as soon as they appeared. Here a market has to be heard of first. In the test worlds, towns a few days apart can value tools ten times differently until somebody makes the trip, and the first routes grow from chains of neighbours.

**Roads and trade feed each other.** A loaded walker wears a path more, a better path is quicker, and a quicker path makes more trades worth the walk.

## How a price moves

With stock `s` and wanted amount `w`, the value aims for `usual x 2^(0.9 log2((w + 1) / (s + 1)))`, held between an eighth and eight times the usual. It covers 3% of the distance each day. Working with powers of two makes scarcity and plenty mirror images, and lets somebody remember five prices, to within a few percent, in one 32-bit number.

## Cost

Goods belong to the settlement, not to a person, so nobody grows rich. Traders act for their village.

The hosts give what they can spare. If they cannot pay for a whole load, the rest stays as a gift, because carrying it home again would complicate every return trip.

Places without ore nearby, and out of reach of anyone who has it, go without tools for good. That is left as it is: it is one of the things that makes worlds differ.
