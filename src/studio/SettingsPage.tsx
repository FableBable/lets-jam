import { ArrowLeft, Palette, SlidersHorizontal, User } from 'lucide-react';
import { AppearancePanel } from '../ui';
import { useJam } from './store';
import './settings.css';

const NAV = [
  { id: 'appearance', label: 'Appearance', icon: Palette, enabled: true },
  { id: 'audio', label: 'Audio', icon: SlidersHorizontal, enabled: false },
  { id: 'account', label: 'Account', icon: User, enabled: false },
];

export function SettingsPage() {
  const { state, actions } = useJam();
  return (
    <div className="lj-settings">
      <header className="lj-settings__head">
        <button type="button" className="lj-settings__back" onClick={() => actions.setView('studio')}>
          <ArrowLeft size={16} strokeWidth={1.75} />
          <span>Back to studio</span>
        </button>
        <h1>Settings</h1>
      </header>
      <div className="lj-settings__body">
        <nav className="lj-settings__nav" aria-label="Settings sections">
          {NAV.map(({ id, label, icon: Ico, enabled }) => (
            <button key={id} type="button" className={`lj-settings__item ${enabled ? 'is-active' : ''}`} disabled={!enabled}
              aria-current={enabled ? 'page' : undefined} title={enabled ? undefined : 'Coming soon'}>
              <Ico size={16} strokeWidth={1.75} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <main className="lj-settings__scroll">
          <div className="lj-settings__col">
            <AppearancePanel settings={state.settings} onChange={(p) => actions.updateSettings(p)} />
          </div>
        </main>
      </div>
    </div>
  );
}
