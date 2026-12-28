# 5. Terrain in one shader, on WebGL

## Decision

World fields are uploaded once as textures, and a fragment shader works out every pixel. PixiJS provides the renderer, and will draw people and buildings in later milestones.

## Why

- Zoom stays sharp: detail is generated for the pixel being drawn, and detail finer than a pixel is faded out.
- Switching map layers changes a number instead of rebuilding a map.
- Seasons need only a small weather texture of 128 by 80 regions. The shader refines it with the height of each cell, so the snow line follows the mountains.

PixiJS [recommends its WebGL renderer for production](https://pixijs.com/8.x/guides/components/renderers) and calls WebGPU experimental. Heights use half floats, which every WebGL 2 device can filter. Cast shadows are computed once in Rust, in a single sweep, instead of per pixel per frame.

The renderer lowers its resolution when frames are slow, because losing sharpness is less noticeable than stuttering.

## Cost

Shader mistakes are invisible to type checks, so browser tests compare pictures of fixed worlds. The layer colours are generated into the shader from the same table as the legend, so they cannot disagree.
