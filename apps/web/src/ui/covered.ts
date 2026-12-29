import type { Covered } from '@genesis/renderer';

/** How far the panels reach into the page. Each says which side it is on. */
export function coveredByPanels(): Covered {
  const covered: Covered = { left: 0, top: 0, right: 0, bottom: 0 };
  for (const panel of document.querySelectorAll<HTMLElement>('[data-covers]')) {
    const box = panel.getBoundingClientRect();
    if (box.width === 0) continue;
    const side = panel.dataset.covers as keyof Covered;
    const reach = {
      left: box.right,
      top: box.bottom,
      right: innerWidth - box.left,
      bottom: innerHeight - box.top,
    }[side];
    covered[side] = Math.max(covered[side], reach);
  }
  return covered;
}
