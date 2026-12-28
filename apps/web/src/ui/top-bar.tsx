import { Camera, ChartLine, CircleHelp, FolderOpen, Link, Plus, Save } from 'lucide-react';
import type { Session } from '../state/session';
import { useStore } from '../state/store';
import css from './app.module.css';

export function TopBar({ session }: { session: Session }) {
  const seed = useStore((s) => s.world?.settings.seed);
  const actions = [
    { name: 'New world', icon: Plus, run: () => useStore.setState({ dialog: 'new' }) },
    {
      name: 'Analytics',
      icon: ChartLine,
      run: () => useStore.setState({ dialog: 'analytics' }),
    },
    { name: 'Save', icon: Save, run: () => session.save() },
    { name: 'Saved worlds', icon: FolderOpen, run: () => useStore.setState({ dialog: 'saves' }) },
    { name: 'Picture', icon: Camera, run: () => session.downloadPicture() },
    { name: 'Copy link', icon: Link, run: () => session.share() },
    { name: 'Help', icon: CircleHelp, run: () => useStore.setState({ dialog: 'help' }) },
  ];
  return (
    <header className={`${css.panel} ${css.top}`}>
      <div className={css.brand}>
        <h1>GENESIS</h1>
        <span className={css.seed}>{seed}</span>
      </div>
      <nav className={css.actions} aria-label="World">
        {actions.map(({ name, icon: Icon, run }) => (
          <button
            key={name}
            type="button"
            className={css.button}
            aria-label={name}
            title={name}
            onClick={() => void run()}
          >
            <Icon aria-hidden />
            <span>{name}</span>
          </button>
        ))}
      </nav>
    </header>
  );
}
