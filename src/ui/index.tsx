// The few shared pieces the studio needs.
import { useEffect, useState } from 'react';
import { Check, ChevronDown, MessageSquare, Mic, MicOff, PhoneOff, Redo2, Send, Sparkles, Undo2, User, Video, VideoOff } from 'lucide-react';
import { ACCENTS, type AccentId, type AppSettings, type Mode } from './theme';

export * from './theme';

const ICONS = {
  chat: MessageSquare, check: Check, 'chevron-down': ChevronDown, mic: Mic, 'mic-off': MicOff, 'phone-down': PhoneOff,
  redo: Redo2, send: Send, sparkle: Sparkles, undo: Undo2, user: User, video: Video, 'video-off': VideoOff,
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  const Glyph = ICONS[name];
  return <Glyph size={size} strokeWidth={1.75} className={className} aria-hidden="true" />;
}

/** A round initial for a person. */
export function Monogram({ id, name, size }: { id: string; name: string; size: number }) {
  return <span className={`ui-monogram ui-monogram--${id}`} style={{ width: size, height: size, fontSize: size * 0.48 }}>{name.charAt(0)}</span>;
}

export function Segmented<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick(v: T): void }) {
  return (
    <div className="ui-segmented" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" className={id === value ? 'is-on' : undefined} aria-pressed={id === value} onClick={() => onPick(id)}>{text}</button>
      ))}
    </div>
  );
}

/** Shows the `data-tip` text of whatever the pointer is over. */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]');
      if (!el) { setTip(null); return; }
      const box = el.getBoundingClientRect();
      setTip({ text: el.getAttribute('data-tip') ?? '', x: box.right + 8, y: box.top + box.height / 2 });
    };
    const hide = () => setTip(null);
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide);
    return () => { document.removeEventListener('pointerover', over); document.removeEventListener('pointerdown', hide); };
  }, []);
  return tip ? <div className="ui-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div> : null;
}

export function AppearancePanel({ settings, onChange }: { settings: AppSettings; onChange(patch: Partial<AppSettings>): void }) {
  const { mode, accent } = settings.appearance;
  const set = (patch: Partial<AppSettings['appearance']>) => onChange({ appearance: { ...settings.appearance, ...patch } });
  return (
    <div className="ui-appearance">
      <h2>Theme</h2>
      <Segmented<Mode> label="Theme" value={mode} onPick={(v) => set({ mode: v })} options={[['dark', 'Dark'], ['light', 'Light'], ['system', 'System']]} />
      <h2>Accent colour</h2>
      <div className="ui-swatches">
        {(Object.keys(ACCENTS) as AccentId[]).map((id) => (
          <button key={id} type="button" aria-label={ACCENTS[id].name} aria-pressed={id === accent} className={id === accent ? 'is-on' : undefined}
            style={{ background: ACCENTS[id].dark }} onClick={() => set({ accent: id })} />
        ))}
      </div>
    </div>
  );
}
