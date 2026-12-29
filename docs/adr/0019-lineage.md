# 19. Remember everyone who was ever born

## Decision

The engine keeps six numbers for every birth: mother, father, first and last day, the realm they came to rule, and the cause of death. Nothing else is kept of the dead. That is enough for a family tree from any person back to the first people, for the descendants of a queen dead for two centuries, and for a rule that needed it: close relatives do not marry.

## How it is laid out

The dead used to vanish. A person's id already counted births, though, so the list needs no index: birth number 812 is in place 812.

That order carries more than it seems to. **Parents always come before their children.** So all descendants of somebody are found in one pass: walk the list from their birth on, and mark whoever has a marked parent. There is no recursion, no queue and no list of children to keep up to date. In a world with 12,000 births this looks at 12,000 rows of 24 bytes, which is less than a third of a megabyte.

It also makes a damaged save easy to reject. A parent with a later number than the child is impossible, so nobody can become their own ancestor.

The page asks for one family at a time. It gets names, dates and up to three generations back with the frames, and the ids of living descendants, which the renderer turns into a glow. While time passes, a fresh answer comes about twice a second.

## What the trees showed

The first tree I opened was that of a ruling queen. Her father's four grandparents were two people. Brothers and sisters had been marrying.

There was a rule against it, but it asked people whether they remembered being related. A person holds only so many bonds, and new friends push out old ones, so siblings who had drifted apart met as strangers. Now the record of births decides. Parents, grandparents, siblings, half siblings, aunts and uncles are out. Cousins are not, because a band of twenty would run out of couples.

Then populations fell by half. The young people of a small camp had been marrying each other because there was nobody else, and much of the growth had rested on that:

| 24 small worlds           | after 80 years | after 160 years |
| ------------------------- | -------------: | --------------: |
| Siblings may marry        |            164 |             458 |
| They may not              |            148 |             289 |
| They may not, and set out |            187 |             506 |

The last row is what people in small bands do: they marry out. Single people already gave some weight to places with company, but about as much as they gave to the family they would leave behind. Now that weight grows between the ages of 17 and 25. I tried three strengths and kept the mildest, which brings numbers back to about where they were.

A picture found what the tests had not. They checked that families form and that worlds grow, and both were true.

## What it costs

- 24 bytes in memory and in every save for each birth, forever. After 270 years that is still far less than what the living take.
- Finding descendants takes time in proportion to everyone ever born. It only happens while somebody looks at a family.
- `ENGINE_VERSION` rises to 9. Older saves start again from their first day, as they do after every change of the rules.
