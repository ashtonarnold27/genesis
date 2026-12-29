# 23. Compare two histories as maps of the same day

## Decision

"Compare" on the timeline lays two branches of a world over each other, with a line between them that can be moved. Both sides show the same day. Beside the maps stand a few numbers, and which realms exist in both histories or only in one.

Until now, branches could be compared as curves only. A curve says that fewer people live in the colder world, but not where they are missing.

## Why pictures and not two live maps

The app has one engine and one map, and each holds one world at a time. Two of each would double the memory and the work for the graphics card. A day that has passed does not change, so a picture of it is enough.

So the app travels to that day in the first history, takes a picture for each kind of map, does the same in the second, and goes back to where it was. Films and history books already worked like this. Books and comparisons now share one function that stops the clock, hides what is selected and puts everything back afterwards, also when something fails.

The slider is an ordinary range input lying invisibly over the pictures. This way it works with a mouse, a finger and the arrow keys, and a screen reader can read it.

## Which day, and which history

- **Which day:** the one being watched. If the other history has not got there yet, it lives on until then. That can take a minute for an old world, so there is a progress bar and a way to cancel. A day before the split would show the same map twice, so then it is the latest day that either has lived.
- **Which history:** the one that this branch left. For the original, it is the branch made last. Any other can be picked in the dialog.

## Which realms are the same

A realm that began before the split is the same realm in both histories. Its name is no proof, because names follow the language, and that goes its own way in each. In one try, sixty years after a split, the realm of Watsiywood was called Latsiywood in the colder world.

Its number is no proof either. Realms are numbered in the order in which they begin, so after the split the same number can mean two different realms. A realm therefore counts as the same if it has the same number and began before the split.

## What it costs

- The pictures cannot be zoomed into. To look closer, go to that day in either history.
- One pair of histories is one pair of lives. The colder world has fewer people here, but another world might not. Questions about causes belong in [experiments](0018-experiments.md).
