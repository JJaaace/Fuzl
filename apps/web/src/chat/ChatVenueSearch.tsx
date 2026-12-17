import { useId, useState } from 'react';
import { chatVenueSearchSchema, proposalWindow } from '@fuzl/planning';
import type { ChatThread, ChatVenueSearch } from '@fuzl/planning';
import Icon from '../ui/Icon';

const categories = [
  ['any', 'Any activity'], ['bowling', 'Bowling'], ['cafe', 'Coffee or dessert'], ['restaurant', 'Food'],
  ['museum', 'Museums'], ['park', 'Parks'],
] as const;

export default function ChatVenueSearch({ dialog, thread, onSubmit, demo = false }: {
  dialog: React.RefObject<HTMLDialogElement | null>; thread: ChatThread; demo?: boolean; onSubmit: (query: ChatVenueSearch) => void;
}) {
  const title = useId();
  const [error, setError] = useState('');
  const shared = proposalWindow(thread.sharedSummary);
  const [earliest] = useState(() => new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const future = shared.date !== null && shared.date >= earliest;
  const destination = thread.destination;
  return <dialog ref={dialog} className="fuzl-dialog chat-venue-search" aria-labelledby={title}>
    <form className="dialog-body" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const zone = String(values.get('zone') ?? '').trim();
      const parsed = chatVenueSearchSchema.safeParse({
        area: values.get('area'), date: values.get('date'), start: values.get('start'),
        end: values.get('end') || null, category: values.get('category'), radiusKm: Number(values.get('radius')), timeZone: zone || null,
      });
      if (!parsed.success) { setError('Use a US city and state or ZIP, a valid date and time, and an end time after the start.'); return; }
      setError(''); dialog.current?.close(); onSubmit(parsed.data);
    }}>
      <button type="button" className="quiet dialog-close" aria-label="Close venue search" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      <h2 id={title}>Find places for your plan</h2>
      <label className="field">Outing area<input required maxLength={100} name="area" placeholder="City, state or ZIP" defaultValue={destination?.label}/></label>
      <div className="venue-form-row">
        <label className="field">Date<input required type="date" min={earliest} name="date" defaultValue={future ? shared.date ?? '' : ''}/></label>
        <label className="field">Start time<input required type="time" name="start" defaultValue={future ? shared.start ?? '' : ''}/></label>
      </div>
      <label className="field">Activity<select name="category">{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <details><summary>Search options</summary>
        <label className="field">Radius<select name="radius" defaultValue="8"><option value="3">3 km</option><option value="8">8 km</option><option value="15">15 km</option><option value="30">30 km</option></select></label>
        <label className="field">End time (optional)<input type="time" name="end" defaultValue={future ? shared.end ?? '' : ''}/></label>
        <label className="field">Time zone override (optional)<input name="zone" placeholder="Uses the resolved area’s time zone" maxLength={80}/></label>
      </details>
      <p className="note">{demo ? 'This demo uses synthetic listings and makes no provider requests.' : 'Geoapify receives the search area and filters. Google Gemini receives recent eligible messages to extract planning details.'}</p>
      {!demo && <details><summary>Privacy &amp; provider details</summary><p className="note">Gemini receives up to 40 recent eligible messages, capped at 6,000 characters. Private session answers stay out. Unpaid Google content may be used for improvement and human review.</p></details>}
      {error && <p className="validation-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="quiet" onClick={() => dialog.current?.close()}>Cancel</button><button className="primary fuse-action">Find venues</button></div>
    </form>
  </dialog>;
}
