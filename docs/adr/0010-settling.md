# 10. Villages are places that people keep working on

## Decision

There is no village object that decides anything. Each region of the map holds a small record of what has been done to it: plots cleared and sown, how far the crop has grown, how tired the soil is, the food in store and the homes standing. People change it by working there. Once three homes stand, the place gets a name.

Roads work the same way. Each stretch between neighbouring regions has one number for how worn it is. Walking adds to it, time takes it away, and a worn way is quicker.

## Why

**Settling down should be a result, not a stage.** Two considerations were added to how people decide: `Future`, for food that comes later, and `Home`, for the place they have put work into. Everything else follows. A farmer stays because leaving means walking away from a harvest. Children learn by growing up on a farm. A village on worn-out soil shrinks, and its people carry the skill elsewhere.

**Farming has to be found.** Nobody knows it at the start. Each day of gathering has a tiny chance of teaching a curious person what seeds do, and the chance is higher where wild food is thin. So worlds differ: in tests with 20 seeds, some had villages after 30 years, and most had none after 54.

**It stays cheap.** One record per region costs almost nothing to update. The map draws each village's fields as one rectangle, and the graphics card divides it into plots. Homes keep their spots as more are added, so villages grow outwards.

## Cost

Everybody in a region shares one store, so there is no private property and no trade yet. That is the work of the economy milestone.

A region has room for at most 1,500 plots, which holds villages to somewhere around 100 people. Towns will need food from outside.

Farming ends the old limit on numbers. Sickness now does part of that work: it rises with how many live in and around a place. Growth slows but does not stop within 400 years, and simulating a year takes longer as numbers rise: about 0.7 seconds at 4,000 people and 2.6 seconds at 11,500, measured natively with four runs side by side.

A road is drawn along the gentlest dry line between two camps, but people walk straight between them. The line is only for looking at.
