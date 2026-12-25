import { useRef, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import { FLAG_TEXT } from '../core/flags';
import { groupOf, type Item, type Session } from '../core/session';
import { outputSize } from '../core/settings';
import type { CardSettings } from '../core/types';
import { signed } from './settings-panel';

interface Props {
  item: Item;
  session: Session;
  settings: CardSettings;
  onAdjust(id: number): void;
}

export const Card = memo(function Card({ item, session, settings, onAdjust }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const group = groupOf(item);
  const size = outputSize(settings);
  const warn = group === 'check' || group === 'no-crop';
  return (
    <li aria-label={item.name} class={`card ${group}`}>
      <div class="photo" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        {item.url
          ? <img src={item.url} alt={`Cropped photo of ${item.name}`} loading="lazy" decoding="async" />
          : <span>{item.state === 'waiting' ? 'Waiting…' : 'No crop'}</span>}
        <i class="eye-line" style={{ top: `${settings.eyeLine * 100}%` }} />
        <i class="middle" />
      </div>
      {item.student && <strong class="student">{item.student.roll} · {item.student.name}</strong>}
      <p class="name" title={item.name}>{item.name}</p>
      {warn && (
        <ul class="flags">
          {item.flags.map((f) => <li key={f} title={FLAG_TEXT[f].help}>{FLAG_TEXT[f].label}</li>)}
        </ul>
      )}
      {item.brightness !== 0 && <small>Brightness {signed(Math.round(item.brightness * 100))}</small>}
      {item.original && <small>Retake for {item.original}</small>}
      {error && <p role="alert">{error}</p>}
      <div class="actions">
        <button disabled={item.state === 'waiting'} aria-label={'Replace photo ' + item.name} onClick={() => input.current!.click()}>Replace photo</button>
        <input ref={input} hidden type="file" accept="image/*,.heic,.heif" aria-label={'Retake for ' + item.name} onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          try { session.replace(item.id, file); setError(''); }
          catch (err) { setError((err as Error).message); }
        }} />
        {group === 'left-out' ? (
          <button onClick={() => session.leaveOut(item.id, false)}>Put back</button>
        ) : (
          item.state !== 'waiting' && (
            <>
              {group === 'check' && <button onClick={() => session.approve(item.id)}>Looks fine</button>}
              {item.state === 'done' && <button onClick={() => onAdjust(item.id)}>{item.crop ? 'Adjust' : 'Place frame'}</button>}
              <button onClick={() => session.leaveOut(item.id)}>Leave out</button>
            </>
          )
        )}
      </div>
    </li>
  );
});
