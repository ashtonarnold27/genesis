# 21. Write history books from the record alone

## Decision

"Book" turns a timeline into one HTML file: a cover, chapters with a map of each era, the realms and languages at the end, one person who is alive, and what everybody died of. It opens in the page, and can be saved, sent or printed.

Every sentence follows from something the engine counted or wrote down. There is no language model, and nothing is added for effect.

## Where a chapter begins

A chapter should be a time that has one character. Cutting every 40 years would split wars in half, and a rule such as "a new chapter when a realm forms" fits one history and not the next.

So the page looks at seven yearly numbers: people, settlements, realms, ideas, deaths, war and voyages. It cuts history so that a straight line through each piece misses these numbers by as little as possible. Straight lines and not averages, because steady growth is one story and not five.

The best cuts are found exactly, by dynamic programming. The best way to split the years up to some point does not depend on what comes later, so it can be reused for every later point. With running sums, asking how badly a line fits any stretch takes constant time. For 270 years and seven chapters, all of it takes about a tenth of a second. A test compares the result with trying every possibility.

Two adjustments came from reading the first books:

- **What jumps about counts for less.** Deaths and wars are noisy, and at full weight every bad winter began a chapter of six years.
- **No chapter is shorter than 45% of an even one.** Before that, one ran for 118 years.

## What it is called

There is a list of names, each with a condition, and the first that is true and not used yet wins. "The first realms" needs a realm in this chapter and none in any before. An early version looked at the previous chapter only, and gave that name to realms that formed after the first ones had fallen.

The engine keeps at most 400 lines of annals and drops small ones first. So a book says that the chronicle _tells of_ two wars, and not that there _were_ two.

## How it is made

By [time travel](0009-time-travel.md), like a [film](0016-films.md). It starts at the end, since only the whole record says where chapters begin. Then it goes to the last summer of each and takes a picture.

The file holds its pictures and needs no script, no font and no connection. Names in it come from links and files that anybody can write, so all of them are escaped, and the page shows the book in a frame that cannot run scripts.

## What it costs

- Going back to each era means living through parts of history again. In an old world that can take a minute or more.
- The names of chapters repeat between worlds. There are 19 of them.
- About 1.4 MB for seven chapters, nearly all of it pictures.
