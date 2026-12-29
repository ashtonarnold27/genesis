# 16. Films are made by living it again

## Decision

"Film" turns a timeline into a video file. The page travels from day to day through [time travel](0009-time-travel.md), draws each one, and gives the picture its place in the film by hand. It does not record the screen.

The browser's own encoder ([WebCodecs](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)) compresses the pictures, and fewer than two hundred lines of our own put them into a WebM file.

## Why

**Smooth on any machine.** A recording of the screen shows every stutter. Here, a picture may take half a second to make and still lasts a thirtieth of one in the film.

**No large library.** The usual way to make video in a page is a build of FFmpeg, which weighs tens of times more than all of Genesis. A WebM file is nested boxes, each with a name and a size, and a film with one track and no sound needs very few of them.

**Long histories must not flicker.** A picture of every month shows the seasons, but over centuries they become a strobe. So a long history is seen on the same day of every year, in early summer. A film never lasts longer than about 24 seconds.

## Cost

Making a film takes as long as living through the history again, which is minutes for an old and crowded world. The map can be moved meanwhile, and the film follows.

A browser without WebCodecs does not show the button.
