# 20. Let languages drift instead of designing them

## Decision

Every person speaks a tongue: ten everyday words and eleven sounds, packed into one 64-bit number. Three things happen to it, and nothing else:

1. **Children learn from both parents**, each word and sound from one of the two.
2. **Now and then something changes.** On average a child ends up with 0.7 new words or sounds out of 21.
3. **People pick up what they hear.** Any conversation may pass on one word or sound, more often to a child.

There is no list of languages in the engine. When the map or the census needs one, places whose people share at least 60% are gathered into a language, the largest first. Languages, families of languages, borrowed words and extinction all come from people who talk to some and not to others.

## How it is built

A word is one of 16 roots, held in four bits. A sound is one of four shifts, held in two. How alike two tongues are is an exclusive or and a count of bits, so it is cheap enough to ask in every conversation.

Words and sounds change apart from each other, as they do in real languages. When a people turns _k_ into _kh_, every word with a _k_ in it changes at once. That is why related languages look related in the table: _kom_ and _kem_, _rodo_ and _lodo_.

The speech of the parents is kept in the [record of births](0019-lineage.md), so a name keeps the sounds it was given with. A town's name follows whoever lives there now. If another people moves in, the town keeps its root and changes its sounds, and the page still knows what it was called first.

## Speech matters

A language that changed nothing would be decoration. So:

- Strangers who understand each other become friends faster, and pass on news. Below that, talk is slow and news stays put.
- Realms used to feel kinship if one of the first five bands had founded both. Now it is how much their capitals' speech has in common. Peoples who lose touch stop being kin, and neighbours can become it.

## What came out

Twelve worlds that were not used for tuning:

|                             | After 20 years | After 160 years |
| --------------------------- | -------------: | --------------: |
| Languages, on average       |            4.9 |             3.7 |
| Fewest and most             |        4 and 5 |         2 and 9 |
| Shared with neighbours, now |                |      91% to 99% |

So the common fate is that roads and trade level the differences, and the exception is a world whose peoples scatter. In the world of the tour, one small people has half of its words from one neighbour and half from the other.

My first values changed too much and passed on too little. After 170 years in a small world, people shared 68% of their speech with those beside them, and just as much with those far away. Nobody could be said to have a language. A test for that sentence now guards the numbers: after 40 years, people share 87% with those around them and 70% with others.

## The family tree is a guess

The table draws a tree of the languages in view. The engine could have kept the true history, but nobody has that for real languages, and a page that reconstructs one is more interesting. It joins the two most alike again and again, a method called UPGMA.

It can be wrong in the ways linguists know. It assumes that everybody changes equally fast. It draws a tree even where languages have mixed. And with 16 roots for a word, two peoples sometimes hit on the same one by chance. The page says that it is a guess.

## What it costs

- Eight bytes for each person, and a comparison in each conversation.
- Colours come from the tongue itself, so relatives look alike. Two strangers can look alike too, which is why the map also writes the names.
- Words have no grammar and no meaning beyond the ten.
- `ENGINE_VERSION` rises to 10.
