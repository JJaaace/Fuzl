import { useId, useState } from 'react';
import { chatVenueIntentSchema } from '@fuzl/planning';
import type { ChatThread, ChatVenueIntent } from '@fuzl/planning';
import Icon from '../ui/Icon';

const categories = [
  ['any', 'Open to ideas'], ['bowling', 'Bowling'], ['cafe', 'Coffee or dessert'],
  ['restaurant', 'Food'], ['museum', 'Museums'], ['gallery','Art galleries'], ['arts-centre','Arts centres'], ['cinema','Cinema'], ['arcade','Arcades'], ['escape-room','Escape rooms'], ['aquarium','Aquariums'], ['planetarium','Planetariums'], ['climbing','Climbing'], ['park', 'Parks'],
] as const;

export default function ChatVenueSearch({ dialog, thread, initial, onlyArea, onSubmit, demo = false }: {
  dialog: React.RefObject<HTMLDialogElement | null>; thread: ChatThread; initial?: ChatVenueIntent;
  onlyArea: boolean; demo?: boolean; onSubmit: (query: ChatVenueIntent) => void;
}) {
  const title = useId();
  const [error, setError] = useState('');
  const destination = thread.destination;
  return <dialog ref={dialog} className="fuzl-dialog chat-venue-search" aria-labelledby={title}>
    <form className="dialog-body" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const zone = String(values.get('zone') ?? '').trim(), area = String(values.get('area') ?? '').trim();
      const parsed = chatVenueIntentSchema.safeParse({
        area, ...(initial?.area===area && initial.resolutionId ? {resolutionId: initial.resolutionId} : {}),
        date: values.get('date') || null, start: values.get('start') || null, end: values.get('end') || null,
        category: values.get('category') || 'any', radiusKm: Number(values.get('radius') || 8),
        timeZone: zone || (area===destination?.label ? destination.timeZone : null),
      });
      if (!parsed.success) { setError('Use a US city and state or ZIP, with an end time after the start if you enter a window.'); return; }
      setError(''); dialog.current?.close(); onSubmit(parsed.data);
    }}>
      <button type="button" className="quiet dialog-close" aria-label="Close search settings" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      <h2 id={title}>{onlyArea ? 'Where are you planning?' : 'Refine the outing'}</h2>
      <label className="field">Outing area<input required maxLength={100} name="area" placeholder="City, state or ZIP" defaultValue={initial?.area ?? destination?.label}/></label>
      {!onlyArea&&<>
        <p className="note">Leave timing blank to use the conversation and local time.</p>
        <div className="venue-form-row">
          <label className="field">Date<input type="date" name="date" defaultValue={initial?.date ?? ''}/></label>
          <label className="field">Start time<input type="time" name="start" defaultValue={initial?.start ?? ''}/></label>
        </div>
        <label className="field">Activity<select name="category" defaultValue={initial?.category ?? 'any'}>{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <details><summary>Search options</summary>
          <label className="field">Radius (km)<input type="number" name="radius" min="1" max="30" defaultValue={initial?.radiusKm ?? 8}/></label>
          <label className="field">End time (optional)<input type="time" name="end" defaultValue={initial?.end ?? ''}/></label>
          <label className="field">Time zone override (optional)<input name="zone" placeholder="Uses the resolved area’s time zone" defaultValue={initial?.timeZone ?? ''} maxLength={80}/></label>
        </details>
      </>}
      <p className="note">{demo ? 'This demo makes no provider requests.' : 'Planning sends recent eligible chat to Google Gemini and the area and filters to Geoapify.'}</p>
      {error&&<p className="validation-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="quiet" onClick={() => dialog.current?.close()}>Cancel</button><button className="primary fuse-action">Make a plan</button></div>
    </form>
  </dialog>;
}
