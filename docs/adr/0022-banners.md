# 22. Derive a realm's banner from where it began

## Decision

Every realm has a banner, on the map, in the lists and in books. Nobody draws or picks one. Each part follows from something true about the realm:

| Part           | Says                                                       | Changes       |
| -------------- | ---------------------------------------------------------- | ------------- |
| Shape of cloth | A council, a chiefdom or a kingdom, which also has a crown | With the form |
| Division       | Which of the five founding peoples it goes back to         | Never         |
| Emblem         | What its birthplace has more of than most of the land      | Never         |
| Edge           | The colour of the realm on the map                         | Never         |

Real coats of arms work the same way: relatives carry similar arms, and many towns show what they live from.

## Why not only a colour

Realms had a coloured square. There are 12 base colours, and a world can have more realms than that. Also, a colour says nothing, and not everybody can tell all of them apart. A stag on a swallowtail can be recognised without any colour.

## Which emblem

There are ten: waves, a fish, a tree, a stag, grain, a pick, a mountain, a snowflake, the sun and a drop of fresh water.

The first idea was a list of rules, such as "a fish if there is more than so much fish". Such limits fit one world and not the next. In a wet world every realm would show water.

So places are compared with each other. For each of the ten things, the engine works out which share of all liveable places has less of it. The emblem is whatever comes out highest. A river counts for much in a desert and for little in a land of rivers. Places that have equally much share the middle of their ranks, which also covers the things that a place either has or has not.

## Why it never changes

A banner that changed with the weather would be useless for recognising anybody. So the ranks come from the world as it was made, not from the land as somebody has reshaped it since. The name of a realm already holds the place and people it began with, so nothing new has to be saved. `ENGINE_VERSION` stays the same, and old worlds get banners too.

It also makes them cheap. My first version compared a realm with every place each time somebody asked, which took 3 to 6 ms for each realm. Now all places are ranked once in each world.

## Drawing

A banner is about 1 KB of SVG, written by one function without a browser. The same text is a picture in a panel, a sign over a name on the map, and part of a book that has to work from a single file.

Emblems are pale on a darkened version of the realm's colour. The colours of the map are of middling brightness, and on some of them a pale sign would hardly show.

## What it costs

- Two realms can have the same emblem, and even the same division. Then the colour and the name tell them apart, and the name always stands beside it.
- An emblem says what the place is known for, not what the realm lives from now.
