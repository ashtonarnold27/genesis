import '@fontsource-variable/hanken-grotesk/index.css';
import './ui/theme.css';
import { DEFAULT_SETTINGS } from '@genesis/protocol';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { fromLink, randomSeed } from './state/link';
import { Session } from './state/session';
import { invite } from './state/tour';
import { App } from './ui/app';

// `?still` freezes time, clouds and water so that screenshots are repeatable.
const query = new URLSearchParams(location.search);
const session = new Session({ still: query.has('still') });
session.open(fromLink(location.hash) ?? { seed: randomSeed(), ...DEFAULT_SETTINGS });

if (!query.has('still')) void invite();

// Following a different world link in the same tab only changes the hash.
addEventListener('hashchange', () => {
  const settings = fromLink(location.hash);
  if (settings) session.open(settings);
});

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element');
createRoot(root).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
