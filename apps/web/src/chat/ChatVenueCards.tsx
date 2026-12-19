import { Fragment, useEffect, useRef, useState } from 'react';
import { chatRouteInputSchema, chatVenueResponseSchema, moneyText, newRecordId, shortlistPlace, venueWindow } from '@fuzl/planning';
import type { ChatThread, ChatVenueResults } from '@fuzl/planning';
import { useShortlist } from '../ballots/context';
import { localClock, zoneName } from './ChatDetails';
import Icon from '../ui/Icon';
import type { ChatClient } from './client';

const activity = { any: 'Outing', bowling: 'Bowling', cafe: 'Coffee or dessert', restaurant: 'Food', museum: 'Museum', park: 'Park' };
const modeLabel = {drive:'driving',walk:'walking',bicycle:'cycling'};
function savedOrigin(key:string){
  try {
    const stored=chatRouteInputSchema.safeParse(JSON.parse(sessionStorage.getItem(key)??'null'));
    return stored.success?stored.data:null;
  } catch {return null;}
}
const licenses = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

function Photo({ item }: { item: ChatVenueResults['options'][number] }) {
  const [loaded, setLoaded] = useState(false), [failed, setFailed] = useState(false);
  const photo = item.photo;
  return <figure className="chat-venue-photo">
    <div className="chat-venue-image" data-has-photo={Boolean(photo)}>
      {(!loaded||failed)&&<span><Icon name="image"/> {photo && !failed ? 'Loading venue photo…' : 'Photo unavailable'}</span>}
      {photo && !failed && <img src={photo.image} alt={`${item.candidate.name}, ${item.candidate.address ?? ''}`}
        loading="lazy" decoding="async" referrerPolicy="no-referrer" data-loaded={loaded}
        onLoad={() => setLoaded(true)} onError={() => setFailed(true)}/>}
    </div>
    {photo && !failed && <figcaption><a href={photo.source} target="_blank" rel="noreferrer">{photo.credit}</a> · <a href={licenses[photo.license]} target="_blank" rel="noreferrer">{photo.license}</a></figcaption>}
  </figure>;
}

function whenLabel(venue: ChatVenueResults['options'][number], result: ChatVenueResults) {
  const { date, start, end } = result.query;
  const window = venue.effectiveAddress && !venue.checks.some(check => check.kind === 'address' && check.status !== 'fits')
    ? venueWindow(date, start, end, result.timeZone, venue.candidate.timeZone ?? null) : null;
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date((window?.date ?? date) + 'T12:00:00Z'));
  return `${day} · ${localClock(window?.start ?? start)}${end ? '–' + localClock(window?.end ?? end) : ''} · ${zoneName(window?.timeZone ?? result.timeZone)}`;
}

export default function ChatVenueCards({ comparison, thread, client, requestId, active = true, onChoose, onSearch }: {
  comparison: ChatVenueResults; thread: ChatThread; client: ChatClient; requestId: string; active?: boolean;
  onChoose?: (id: string) => void; onSearch?: () => void;
}) {
  const [status, setStatus] = useState<ReturnType<typeof chatVenueResponseSchema.parse>>();
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const add = useShortlist();
  const path = `/threads/${thread.id}/requests/${requestId}`;
  const originKey=`fuzl-chat-origin-${thread.me.id}`;
  const [origin,setOrigin]=useState(()=>savedOrigin(originKey));
  const options = comparison.selected ? comparison.options.filter(item => item.candidate.id === comparison.selected) : comparison.options;
  const voters = thread.members.filter(member => member.active);
  useEffect(() => {
    if (!options.length || !active) return;
    const controller = new AbortController();
    void client.call(path + '/venues', 'GET', undefined, controller.signal).then(raw => {
      if (!controller.signal.aborted) setStatus(chatVenueResponseSchema.parse(raw));
    }).catch(() => { if (!controller.signal.aborted) setMessage('Couldn’t load votes or routes. Retry below.'); });
    return () => controller.abort();
  }, [client, thread.version, path, options.length, active, reload]);
  useEffect(() => () => pending.current?.abort(), [client, path]);
  async function change(kind: '/vote' | '/routes', data: unknown) {
    if (pending.current || !status?.canVote) return;
    const controller = new AbortController();
    pending.current = controller; setBusy(true); setMessage('');
    try {
      await client.call(path + kind, kind === '/vote' ? 'PUT' : 'POST', data, controller.signal);
      const fresh = await client.call(path + '/venues', 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) setStatus(chatVenueResponseSchema.parse(fresh));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Couldn’t update the comparison.');
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  const pick = comparison.selected ? undefined : options.find(item => !item.alternativeTo && !status?.blocked.includes(item.candidate.id))?.candidate.id;
  const fixture=options.some(item=>item.candidate.source==='demo');
  const title = comparison.selected ? 'Shared plan' : 'Pick your next move.';
  return <section className="chat-venue-compare" aria-label={title} data-confirmed={Boolean(comparison.selected)}>
    <h2 tabIndex={-1}>{title}</h2>
    {fixture&&<p className="badge">Demo · fictional venues, costs and routes</p>}
    <p className="note">{comparison.area.label} · {comparison.selected ? 'Confirmed by the organizer. Nothing booked.' : comparison.timing==='default'?'Suggested time · check who can make it.':'Proposed timing. Votes help you choose.'}</p>
    {!comparison.selected&&onSearch&&options[0]&&<button type="button" className="quiet chat-time-chip" onClick={onSearch}>{whenLabel(options[0],comparison)} · Refine</button>}
    {comparison.evidenceLimited&&<p className="note">Some details still need checking. A venue listing alone can’t verify total cost, opening hours, or your trip.</p>}
    {comparison.searchNote&&<p className="note">{comparison.searchNote}</p>}
    {!!options.length&&comparison.message&&<p role="status">{comparison.message}</p>}
    {options.length === 0 ? <div className="chat-empty"><h3>{comparison.found ? 'No listed venue clears the current checks.' : 'No venues were listed in this area.'}</h3>
      {comparison.message&&<p>{comparison.message}</p>}
      {onSearch && <button onClick={onSearch}>Refine the search</button>}</div> :
      [options.filter(item=>!item.alternativeTo),options.filter(item=>!!item.alternativeTo)].map((group,index)=>!group.length?null:<Fragment key={index}>
        {index===1&&!comparison.selected&&<div className="chat-venue-alternatives"><h3>Optional alternatives</h3><p className="note">Different from the requested {group[0].alternativeTo}. Included because the group is open to other ideas.</p></div>}
        <div className="chat-venue-grid" data-single={group.length===1}>{group.map(item => {
        const candidate = item.candidate, id = candidate.id;
        const ownRoute=status?.routes.find(route => route.memberId===thread.me.id);
        const own = ownRoute?.minutes[id];
        const count = status?.counts[id];
        const canVote = !comparison.selected && status?.canVote;
        const conflict = status?.blocked.includes(id);
        return <article className="chat-venue-card" key={id} data-pick={id === pick}>
          <Photo key={item.photo?.image ?? id} item={item}/>
          <div className="chat-venue-copy">
            <div className="chat-venue-tags"><span>{item.activityLabel??activity[candidate.category]}</span>{id === pick && <strong>Fuzl’s pick</strong>}</div>
            <h3>{candidate.name}</h3><p className="note">{item.visitor?.address ?? item.effectiveAddress ?? candidate.address}</p>
            <dl>
              <div><dt><Icon name="clock"/> When</dt><dd>{whenLabel(item, comparison)}</dd></div>
              <div><dt><Icon name="wallet"/> Cost</dt><dd>{candidate.price.amount !== null && candidate.price.currency && candidate.price.basis === 'per-person'
                ? candidate.price.coverage==='admission-only'?`${moneyText(candidate.price.amount,candidate.price.currency)} adult admission · total unknown`:`Est. ${moneyText(candidate.price.amount, candidate.price.currency)} each` : 'Price to check'}</dd></div>
              <div><dt><Icon name="car"/> Travel</dt><dd>{own == null ? 'Your travel time is unknown' : `About ${own} min ${modeLabel[ownRoute?.mode??'drive']}`}</dd></div>
            </dl>
            <p>{comparison.selected&&item.alternativeTo?'Selected by the organizer. Check the remaining details before going.':item.reason}</p>
            <p className="note">{conflict ? 'A firm travel check blocks this option' : item.status === 'fits' ? 'Meets the recorded checks' : 'Still needs checking'}</p>
            {canVote && <button className={id === pick ? 'primary' : ''} aria-pressed={status.vote === id} disabled={busy || conflict} onClick={() => void change('/vote', {optionId: id})}>
              {status.vote === id ? 'Your vote' : 'Vote for this'}
            </button>}
            <div className="chat-venue-choice">{count !== undefined && <span>{count} {count === 1 ? 'vote' : 'votes'}</span>}
              {onChoose && !comparison.selected && <button className="quiet" disabled={conflict} onClick={() => onChoose(id)}>Review choice</button>}</div>
            <details><summary>Group travel</summary>
              <ul>{voters.map(member => {
                const route=status?.routes.find(item=>item.memberId===member.id);
                const minutes = route?.minutes[id];
                return <li key={member.id}>{member.id === thread.me.id ? 'You' : member.name} · {minutes == null ? 'Unknown' : `about ${minutes} min ${modeLabel[route?.mode??'drive']}`}</li>;
              })}</ul>
                <p className="note">One-way estimates from ZIP centers. Traffic, departure address, and parking can change the trip.</p>
            </details>
            <details><summary>Evidence &amp; checks</summary>
              {candidate.sourceUrl && <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">View listed venue on the map</a>}
              {item.visitor&&<p><a href={item.visitor.url} target="_blank" rel="noreferrer">Official visitor directions</a> · {item.visitor.address}. Listing address: {candidate.address}.</p>}
              {item.postedHours&&<p><a href={item.postedHours.url} target="_blank" rel="noreferrer">Published regular hours</a> · {localClock(item.postedHours.start)}–{localClock(item.postedHours.end)} {zoneName(item.postedHours.timeZone)}. Confirm the outing date.</p>}
              {item.priceSource && <p><a href={item.priceSource} target="_blank" rel="noreferrer">Price source</a></p>}
              {item.activitySource&&<p><a href={item.activitySource} target="_blank" rel="noreferrer">Activity source</a></p>}
              <ul>{[...new Set(item.checks.filter(check => check.status !== 'fits' && check.kind !== 'travel').map(check => check.detail))].map(detail => <li key={detail}>{detail}</li>)}</ul>
              {thread.me.role === 'organizer' && add && !comparison.selected && <button disabled={conflict} onClick={() => add(() => ({
                ...shortlistPlace(item, newRecordId()), time: whenLabel(item, comparison),
              }))}>Add to guest shortlist</button>}
            </details>
          </div>
        </article>;
      })}</div></Fragment>)}
    {!!options.length && !comparison.selected && status?.canVote && thread.me.identity === 'account' && <details className="chat-route-options">
      <summary>Estimate my travel</summary>
      <form onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const input=chatRouteInputSchema.safeParse({zip:data.get('zip'),mode:data.get('mode'),shareMinutes:data.has('share')});
        if(!input.success)return;
        try {
          if(data.has('reuse')) sessionStorage.setItem(originKey,JSON.stringify({...input.data,shareMinutes:false}));
          else sessionStorage.removeItem(originKey);
          setOrigin(savedOrigin(originKey));
        } catch { /* Optional browser storage. Estimates still work. */ }
        void change('/routes',input.data);
      }}>
        <label className="field">Starting ZIP<input name="zip" inputMode="numeric" autoComplete="off" pattern="[0-9]{5}" maxLength={5} defaultValue={origin?.zip??''} required/></label>
        <label className="field">Travel mode<select name="mode" defaultValue={origin?.mode??'drive'}><option value="drive">Driving</option><option value="walk">Walking</option><option value="bicycle">Cycling</option></select></label>
        <label className="check-label"><input type="checkbox" name="share"/>Share the minutes with this chat</label>
        <label className="check-label"><input type="checkbox" name="reuse" defaultChecked={!!origin}/>Reuse this ZIP and travel mode in this tab</label>
        <p className="note">Geoapify receives the ZIP and route coordinates. Fuzl keeps the estimates. Your ZIP stays out of chat and saved plans.</p>
        <button disabled={busy}>Calculate travel times</button>
      </form>
      {origin&&<button className="quiet" onClick={()=>{try{sessionStorage.removeItem(originKey);}catch{/* Storage can be blocked. */}setOrigin(null);}}>Forget saved starting area</button>}
    </details>}
    {message && <p role="status">{message} <button className="quiet" onClick={() => {setMessage('');setReload(value => value + 1);}}>Refresh votes and routes</button></p>}
    {onSearch && !!options.length && !comparison.selected && <button className="quiet" onClick={onSearch}>Change the search</button>}
    {!fixture&&<p className="note"><a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Powered by Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>}
  </section>;
}
