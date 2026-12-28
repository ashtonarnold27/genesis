# 7. React stays out of the frame loop

## Decision

`WorldView` owns the canvas and runs its own frame loop. React draws panels only. `Session` connects the two and is the only place that talks to both.

## Why

Camera movement happens up to 120 times a second and must not cause component renders. Keeping the camera, input and quality logic free of React also means they can be unit tested as plain classes.

## Cost

There are two models of change to keep apart. The rule is that per-frame values stay in the renderer, and anything a panel shows goes through the store.
