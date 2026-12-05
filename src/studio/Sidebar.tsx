import type { ReactNode } from 'react';
import { AudioWaveform, Drum, FileMusic, Mic, PanelLeftClose, PanelLeftOpen, Piano, Plus, Settings, UserPlus } from 'lucide-react';
import { Monogram } from '../ui';
import { useJam } from './store';
import './sidebar.css';

const ICON = { size: 17, strokeWidth: 1.75 } as const;

function Mark() {
  return (
    <svg className="lj-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="var(--ui-accent)" />
      <g stroke="var(--ui-accent-contrast)" strokeWidth="2.2" strokeLinecap="round">
        <path d="M8 12v4" /><path d="M12 9v10" /><path d="M16 7v14" /><path d="M20 11v6" />
      </g>
    </svg>
  );
}

interface RowProps {
  icon: ReactNode;
  label: string;
  open: boolean;
  active?: boolean;
  dim?: boolean;
  disabled?: boolean;
  live?: 'rec' | 'live';
  add?: boolean;
  onClick?: () => void;
}

function Row({ icon, label, open, active, dim, disabled, live, add, onClick }: RowProps) {
  return (
    <button
      type="button"
      className={`lj-row ${active ? 'is-active' : ''} ${dim ? 'is-dim' : ''}`}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      data-tip={open ? undefined : label}
      onClick={onClick}
    >
      <span className="lj-row__icon">{icon}{live && !open && <i className={`lj-dot lj-dot--${live} lj-dot--corner`} />}</span>
      {open && <span className="lj-row__label">{label}</span>}
      {open && live && <i className={`lj-dot lj-dot--${live}`} />}
      {open && add && <Plus className="lj-row__add" size={14} strokeWidth={1.75} aria-hidden="true" />}
    </button>
  );
}

function Group({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  return (
    <div className="lj-group">
      {open ? <div className="lj-group__label">{label}</div> : <div className="lj-group__sep" />}
      {children}
    </div>
  );
}

export function Sidebar() {
  const { state, actions } = useJam();
  const open = state.sidebarOpen;
  const joined = state.friend === 'joined';
  const inStudio = state.view === 'studio';

  return (
    <aside className={`lj-sidebar ${open ? 'is-open' : 'is-rail'}`} aria-label="Main menu">
      <div className="lj-brand">
        <Mark />
        {open && <span className="lj-brand__name">Let's Jam</span>}
      </div>

      <button
        type="button"
        className="lj-new"
        aria-label="New project"
        data-tip={open ? undefined : 'New project'}
        onClick={() => { actions.newProject(); actions.setView('studio'); }}
      >
        <Plus size={16} strokeWidth={2} />
        {open && <span>New project</span>}
      </button>

      <nav className="lj-nav">
        <Row open={open} icon={<AudioWaveform {...ICON} />} label="Studio" active={inStudio} onClick={() => actions.setView('studio')} />

        <Group label="Projects" open={open}>
          <Row open={open} icon={<FileMusic {...ICON} />} label="Jingle Jam" active={false} live={state.phase === 'recording' ? 'rec' : undefined} onClick={() => actions.setView('studio')} />
          <Row open={open} icon={<FileMusic {...ICON} />} label="Silent Night idea" dim />
          <Row open={open} icon={<FileMusic {...ICON} />} label="Warm up take" dim />
        </Group>

        <Group label="Band" open={open}>
          <Row open={open} icon={<Mic {...ICON} />} label="You, voice" />
          <Row open={open} icon={<Drum {...ICON} />} label="Drums" dim={state.drumsStart === null} add={state.drumsStart === null} onClick={state.drumsStart === null ? () => actions.addDrums() : undefined} />
          <Row open={open} icon={<Piano {...ICON} />} label="Sam, keys" dim={!joined} live={joined ? 'live' : undefined} />
          <Row open={open} icon={<UserPlus {...ICON} />} label="Invite friend" disabled={state.friend !== 'none'} onClick={() => actions.inviteFriend()} />
        </Group>
      </nav>

      <div className="lj-foot">
        <button
          type="button"
          className="lj-row"
          aria-label={open ? 'Collapse menu' : 'Expand menu'}
          data-tip={open ? undefined : 'Expand menu'}
          onClick={() => actions.toggleSidebar()}
        >
          <span className="lj-row__icon">{open ? <PanelLeftClose {...ICON} /> : <PanelLeftOpen {...ICON} />}</span>
          {open && <span className="lj-row__label">Collapse</span>}
        </button>
        <Row open={open} icon={<Settings {...ICON} />} label="Settings" active={state.view === 'settings'} onClick={() => actions.setView('settings')} />
        <div className="lj-account" data-tip={open ? undefined : 'You'}>
          <Monogram id="you" name="You" size={24} />
          {open && <span className="lj-row__label">You</span>}
        </div>
      </div>
    </aside>
  );
}
