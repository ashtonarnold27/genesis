# 3. Geography from simulated causes

## Decision

Worlds are built by a chain of simple simulations: plates, uplift, erosion, wind and rain, rivers, then biomes. Each step reads the result of the one before.

## Why

Layered noise looks like terrain, but its features do not explain each other: rivers run nowhere, and deserts sit at random. Later milestones need places that matter for a reason, such as a river mouth that is worth settling.

## How

- **Plates.** Every nearby plate contributes with a smooth weight, so nothing jumps where the nearest plate changes. Sea level is the height that leaves the requested share of land dry.
- **Drainage and erosion.** [Priority-Flood](https://ar5iv.arxiv.org/html/1511.04463) (Barnes et al.) visits cells from the sea upwards. That is the same order that the [Braun and Willett](https://ar5iv.labs.arxiv.org/html/1803.02977) erosion solver needs, so one pass yields basins, flow paths and solver order. A bucket queue makes it linear in the number of cells.
- **Stability.** The solver is implicit: a cell uses the updated height of the cell it drains into, so it can never cut below it, however large the step.
- **Two resolutions.** Most steps run at half resolution, where each is four times cheaper. A few full-resolution steps then carve the detail.
- **Rain.** Air picks up water over the sea and drops it where it rises. Rain shadows are not coded anywhere; they appear because the air arrives dry. The rain then feeds back into erosion.

Property tests check many random seeds: water never flows uphill, every route reaches the sea, and rivers never shrink downstream.

## Cost

- About two seconds for the default world, compared with milliseconds for plain noise.
- Latitude is compressed so that each map runs from subarctic to tropical. That is a choice for variety, not realism.
- Erosion fills every lake in time, so lake beds are scooped out near the end, standing in for glaciers and rifts.
