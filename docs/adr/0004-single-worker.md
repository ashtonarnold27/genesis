# 4. One worker and no shared memory

## Decision

The engine runs in one Web Worker. Data reaches the page as typed arrays that are transferred, not copied or shared.

## Why

A slow simulated day must never freeze the map. Sharing memory between threads would need two security headers that [GitHub Pages does not let sites set](https://github.com/orgs/community/discussions/13309), and free static hosting is a requirement.

World data crosses once, when a world is created. After that, each update is about 40 KB.

If the machine cannot keep up with the chosen speed, the pacer lets time run slower instead of building a backlog. That never affects results, because the engine only sees whole days.

## Cost

The engine uses one core in the browser. If a later milestone needs more, world generation is the easiest part to split.
