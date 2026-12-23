import { memo } from 'preact/compat';
import { FLAG_TEXT } from '../core/flags';
import { groupOf, type Item, type Session } from '../core/session';
import type { CardSettings } from '../core/types';

interface Props {
  item: Item;
  session: Session;
  settings: CardSettings;
  onAdjust(id: number): void;
}

export const Card = memo(function Card({ item, session, settings, onAdjust }: Props) {
  const group = groupOf(item);
  const warn = group === 'check' || group === 'no-crop';
  return (
    <li class={`card ${group}`}>
      <div class="photo" style={{ aspectRatio: `${settings.widthMm} / ${settings.heightMm}` }}>
        {item.url
          ? <img src={item.url} alt={`Cropped photo of ${item.name}`} loading="lazy" decoding="async" />
          : <span>{item.state === 'waiting' ? 'Waiting…' : 'No crop'}</span>}
        <i class="eye-line" style={{ top: `${settings.eyeLine * 100}%` }} />
        <i class="middle" />
      </div>
      <p class="name" title={item.name}>{item.name}</p>
      {warn && (
        <ul class="flags">
          {item.flags.map((f) => <li key={f} title={FLAG_TEXT[f].help}>{FLAG_TEXT[f].label}</li>)}
        </ul>
      )}
      <div class="actions">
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
