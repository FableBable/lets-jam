import { useEffect, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Icon, Monogram } from '../ui';
import { useJam, type ChatMsg } from './store';
import { FriendVideo } from './FriendVideo';
import './frienddock.css';

function Message({ m }: { m: ChatMsg }) {
  if (m.from === 'me') {
    return <div className="lj-msg lj-msg--me"><div className="lj-msg__bubble">{m.text}</div></div>;
  }
  const band = m.from === 'band';
  return (
    <div className="lj-msg lj-msg--them">
      <span className="lj-msg__avatar">{band ? <Icon name="sparkle" size={12} /> : <Monogram id="sam" name="Sam" size={18} />}</span>
      <div className="lj-msg__col">
        <span className="lj-msg__name">{band ? 'Bandleader' : 'Sam'}</span>
        <div className="lj-msg__bubble">{m.text}</div>
        {band && m.tool && (
          <div className="lj-msg__tool"><code>{m.tool}</code><span>Gemini Live</span></div>
        )}
      </div>
    </div>
  );
}

export function FriendDock() {
  const { state, actions } = useJam();
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const joined = state.friend === 'joined';

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [state.chat.length, state.dockOpen]);

  if (!state.dockOpen) {
    return (
      <button type="button" className="lj-pill" onClick={actions.toggleDock} aria-label="Open jam room">
        <Icon name="chat" size={18} />
        {joined && <i className="lj-pill__dot" />}
      </button>
    );
  }

  const send = () => {
    const t = text.trim();
    if (!t) return;
    actions.sendChat(t);
    setText('');
  };
  const people = joined ? 2 : 1;

  return (
    <section className="lj-dock" aria-label="Jam room">
      <header className="lj-dock__head">
        <span className="lj-dock__title">Jam room</span>
        <span className="lj-dock__count">{people} in the room</span>
        <button type="button" className="ui-iconbtn ui-iconbtn--26 lj-dock__collapse" onClick={actions.toggleDock} aria-label="Collapse jam room">
          <Icon name="chevron-down" size={16} />
        </button>
      </header>

      <div className="lj-dock__tile">
        {state.friend === 'none' && (
          <div className="lj-empty">
            <span className="lj-empty__icon"><UserPlus size={20} strokeWidth={1.75} /></span>
            <strong>Jam with a friend</strong>
            <span>They hear you and play along live</span>
            <button type="button" className="ui-btn ui-btn--solid" onClick={actions.inviteFriend}>Invite friend</button>
          </div>
        )}
        {state.friend === 'calling' && (
          <div className="lj-calling">
            <span className="lj-calling__ring"><i /><i /><Monogram id="sam" name="Sam" size={56} /></span>
            <strong>Calling Sam</strong>
          </div>
        )}
        {joined && <FriendVideo camOn={cam} />}
      </div>

      {state.friend !== 'none' && (
        <div className="lj-dock__controls">
          <button type="button" className={`lj-ctl${mic ? '' : ' is-off'}`} onClick={() => setMic(!mic)} aria-label={mic ? 'Mute mic' : 'Unmute mic'} aria-pressed={!mic}>
            {mic ? <Icon name="mic" size={16} /> : <Icon name="mic-off" size={16} />}
          </button>
          <button type="button" className={`lj-ctl${cam ? '' : ' is-off'}`} onClick={() => setCam(!cam)} aria-label={cam ? 'Turn camera off' : 'Turn camera on'} aria-pressed={!cam}>
            {cam ? <Icon name="video" size={16} /> : <Icon name="video-off" size={16} />}
          </button>
          <button type="button" className="lj-ctl lj-ctl--leave" onClick={actions.endCall} aria-label="Leave call">
            <Icon name="phone-down" size={16} /><span>Leave</span>
          </button>
        </div>
      )}

      <div className="lj-chat" ref={listRef}>
        {state.chat.map((m) => <Message key={m.id} m={m} />)}
      </div>

      <form className="lj-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input
          className="lj-composer__input" value={text} placeholder="Message the room" aria-label="Message the room"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); send(); } }}
          onKeyUp={(e) => e.stopPropagation()}
        />
        <button type="submit" className="lj-composer__send" disabled={!text.trim()} aria-label="Send message"><Icon name="send" size={16} /></button>
      </form>
    </section>
  );
}
