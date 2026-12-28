import { hasShowcase } from '../saves/showcase';
import type { Session } from './session';
import { useStore } from './store';

const SEEN = 'genesis.toured';

/** Offers the tour to people who have not been here before. */
export async function invite(): Promise<void> {
  useStore.setState({ showcase: await hasShowcase() });
  let seen = false;
  try {
    seen = localStorage.getItem(SEEN) !== null;
  } catch {
    // Without storage, everyone is new here.
  }
  useStore.setState({ invited: !seen });
}

export function decline(): void {
  useStore.setState({ invited: false });
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    // It will be offered again next time.
  }
}

/** Starts the tour, in a world with some history if there is one at hand. */
export async function startTour(session: Session): Promise<void> {
  decline();
  useStore.setState({ dialog: null });
  if (useStore.getState().showcase && !(await session.openShowcase())) return;
  useStore.setState({ tour: 0 });
}
