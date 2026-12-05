import { useEffect } from 'react';
import { applyTheme, TooltipLayer, useSystemDark } from '../ui';
import { JamProvider, useJam } from './store';
import { Sidebar } from './Sidebar';
import { SettingsPage } from './SettingsPage';
import { TopBar } from './TopBar';
import { Tracks } from './Tracks';
import { BottomPanel } from './BottomPanel';
import { FriendDock } from './FriendDock';

function Shell() {
  const { state } = useJam();
  const systemDark = useSystemDark();
  useEffect(() => { applyTheme(state.settings, systemDark); }, [state.settings, systemDark]);
  return (
    <>
      <div className="app-root lj-app">
        <Sidebar />
        <div className="lj-main">
          {state.view === 'settings' ? <SettingsPage /> : (
            <>
              <TopBar />
              <div className="lj-studio"><Tracks /></div>
              <BottomPanel />
            </>
          )}
        </div>
        {state.view === 'studio' && <FriendDock />}
        <TooltipLayer />
      </div>
    </>
  );
}

export function App() {
  return <JamProvider><Shell /></JamProvider>;
}
