import '@fontsource-variable/hanken-grotesk/index.css';
import './ui/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { randomWorld } from './state/link';
import { Session } from './state/session';
import { useStore } from './state/store';
import { invite } from './state/tour';
import { App } from './ui/app';

// `?still` freezes time, clouds and water so that screenshots are repeatable.
const query = new URLSearchParams(location.search);
const session = new Session({ still: query.has('still') });
const led = session.follow(location.hash);
if (!useStore.getState().building) session.open(randomWorld());

// Somebody with a link to a certain day has come to see that.
if (!query.has('still') && !led) void invite();

// Following a different world link in the same tab only changes the hash.
addEventListener('hashchange', () => session.follow(location.hash));

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');
createRoot(root).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
