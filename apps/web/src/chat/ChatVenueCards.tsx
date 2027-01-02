import { Fragment, useEffect, useRef, useState } from 'react';
import { chatVenueResponseSchema, newRecordId, shortlistPlace } from '@fuzl/planning';
import type { ChatThread, ChatVenueResults } from '@fuzl/planning';
import { useShortlist } from '../ballots/context';
import { localClock, zoneName } from './ChatDetails';
import Icon from '../ui/Icon';
import type { ChatClient } from './client';
import { ChatFailure } from './client';
import PersonalTravel from './PersonalTravel';
import AvailabilityConflict from './AvailabilityConflict';
import type {TravelPhase} from './PersonalTravel';
import VenuePhoto,{PhotoEvidence} from './VenuePhoto';
import {activityLabels,costLabel,fitReason,shortAddress,visibleChecks,whenLabel,sharedWhenLabel} from './venue-presentation';

const modeLabel = {drive:'driving',walk:'walking',bicycle:'cycling'};
const fitLabels = {activity:'Activity',spending:'Spending',travel:'Travel',discovery:'Discovery'};
const fitStatuses = {match:'Match',conflict:'May differ',unknown:'Unknown',info:'Context'};
export default function ChatVenueCards({ comparison, thread, client, requestId, active = true, onChoose, onSearch, newOptions = false, demo = false, onPeople, onChat }: {
  comparison: ChatVenueResults; thread: ChatThread; client: ChatClient; requestId: string; active?: boolean;
  demo?:boolean;onPeople?:()=>void;onChat?:()=>void;onChoose?: (id: string) => void; onSearch?: () => void; newOptions?: boolean;
}) {
  const [status, setStatus] = useState<ReturnType<typeof chatVenueResponseSchema.parse>>();
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const add = useShortlist();
  const path = `/threads/${thread.id}/requests/${requestId}`;
  const travelPanel=useRef<HTMLDetailsElement>(null),routeRevision=useRef(0);
  const [routeDirty,setRouteDirty]=useState(false);
  const [travelPhase,setTravelPhase]=useState<TravelPhase>('idle');
  function openTravel(){if(travelPanel.current){travelPanel.current.open=true;travelPanel.current.closest('.chat-travel-setup')?.scrollIntoView({block:'center'});travelPanel.current.querySelector<HTMLElement>(':scope > summary')?.focus();}}
  const options = comparison.selected ? comparison.options.filter(item => item.candidate.id === comparison.selected) : comparison.options;
  const voters = thread.members.filter(member => member.active);
  useEffect(() => {
    if (!options.length || !active) return;
    const controller = new AbortController(),revision=routeRevision.current;
    void client.call(path + '/venues', 'GET', undefined, controller.signal).then(raw => {
      if (!controller.signal.aborted&&revision===routeRevision.current) setStatus(chatVenueResponseSchema.parse(raw));
    }).catch(error => {
      if (controller.signal.aborted || revision !== routeRevision.current) return;
      if (error instanceof ChatFailure && [401,403,404].includes(error.status)) setStatus(undefined);
      else setStatus(value => value && { ...value, personalFit: undefined });
      setMessage('Couldn’t load votes, travel or fit. Retry below.');
    });
    return () => controller.abort();
  }, [client, thread.version, path, options.length, active, reload]);
  useEffect(() => {
    if (!active || thread.me.identity !== 'account') return;
    const refresh = () => {
      routeRevision.current++;
      setStatus(value => value && { ...value, personalFit: undefined });
      setReload(value => value + 1);
    };
    window.addEventListener('fuzl:preferences-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('fuzl:preferences-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [active, thread.me.identity]);
  useEffect(() => () => pending.current?.abort(), [client, path]);
  useEffect(()=>{
    const expiry=status?.routes.find(route=>route.memberId===thread.me.id)?.expiresAt;
    if(!expiry)return;
    const timer=setTimeout(()=>{setRouteDirty(true);setReload(value=>value+1);},Math.max(0,Date.parse(expiry)-Date.now())+20);
    return ()=>clearTimeout(timer);
  },[status,thread.me.id]);
  async function change(kind: '/vote' | '/routes', data: unknown) {
    if (pending.current || !status?.canVote) return;
    const controller = new AbortController();
    pending.current = controller; setBusy(true); setMessage('');
    try {
      await client.call(path + kind, kind === '/vote' ? 'PUT' : 'POST', data, controller.signal);
      const revision=routeRevision.current;
      const fresh = await client.call(path + '/venues', 'GET', undefined, controller.signal);
      if (!controller.signal.aborted&&revision===routeRevision.current) setStatus(chatVenueResponseSchema.parse(fresh));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Couldn’t update the comparison.');
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  const pick = comparison.selected || status?.timingIssue ? undefined : options.find(item => item.candidate.id===comparison.recommendedId && !item.alternativeTo && item.status!=='does-not-fit' && !status?.blocked.includes(item.candidate.id) && !status?.personalBlocked.includes(item.candidate.id))?.candidate.id;
  const fixture=demo||options.some(item=>item.candidate.source==='demo');
  const title=comparison.selected?'Shared plan':newOptions?'New options':'Pick your next move.';
  const commonChecks=options.length>1?visibleChecks(options[0]).filter(detail=>options.every(item=>visibleChecks(item).includes(detail)&&!item.checks.some(check=>check.status==='does-not-fit'||check.blocking))):[];
  const sharedTime=sharedWhenLabel(comparison);
  const leadingCount=Math.max(0,...Object.values(status?.counts??{}));
  const travel=!!options.length&&thread.me.identity==='account'&&status&&<PersonalTravel key={`${requestId}:${thread.me.id}`} client={client} path={path} memberId={thread.me.id} status={status} panel={travelPanel} dirty={routeDirty} onPhase={setTravelPhase}
    onDirty={()=>{setRouteDirty(true);}} onStatus={(value,fresh)=>{
      routeRevision.current++;
      setStatus({ ...value, personalFit: undefined });
      setRouteDirty(!fresh);
      setReload(count => count + 1);
    }}/>;
  return <section className="chat-venue-compare" aria-label={title} data-confirmed={Boolean(comparison.selected)} data-comparison-id={requestId}>
    <header className="chat-comparison-intro"><div className="chat-comparison-heading"><div><h2 tabIndex={-1}>{title}</h2><p className="note">{comparison.area.city&&comparison.area.state?`${comparison.area.city}, ${comparison.area.state}`:comparison.area.label}{comparison.selected?' · Nothing booked.':''}</p></div>
      {fixture&&<span className="badge">Demo · fictional venues & estimates</span>}</div>
    {sharedTime&&<div className="chat-comparison-time"><Icon name="clock"/><span>{sharedTime}<small>{comparison.selected?'Organizer confirmed':comparison.timing==='default'?'Suggested · availability not confirmed':'Proposed'}</small>{comparison.timingNote&&<small>{comparison.timingNote}</small>}</span>
      {!comparison.selected&&onSearch&&<button type="button" className="quiet" onClick={onSearch} aria-label="Change proposed date and time">Change</button>}</div>}</header>
    {newOptions&&<p className="note chat-current-notice">Your current plan stays until the organizer confirms a replacement.</p>}
    {!!options.length&&comparison.message&&<p role="status">{comparison.message}</p>}
    {comparison.partialDiscovery&&<p className="note" role="status">Some activity searches were unavailable. These are the options returned so far.</p>}
    {status?.timingIssue&&<p role="alert" className="error">This comparison’s time needs review. {status.timingIssue} Voting and confirmation are paused; the confirmed plan is unchanged.</p>}
    {status?.availability&&<AvailabilityConflict items={status.availability} thread={thread} onPeople={onPeople} onChat={onChat}/>}
    {options.length === 0 ? <div className="chat-empty"><h3>{comparison.message??(comparison.found?'No listed venue clears the current checks.':'No venues were listed in this area.')}</h3>
      {comparison.review&&onPeople?<button className="primary" onClick={onPeople}>Review {comparison.review==='budget'?'spending limits':'group requirements'}</button>:onSearch&&<button className="primary" onClick={onSearch}>Refine the search</button>}</div> :
      [options.filter(item=>!item.alternativeTo),options.filter(item=>!!item.alternativeTo)].map((group,index)=>!group.length?null:<Fragment key={index}>
        {index===1&&!comparison.selected&&<div className="chat-venue-alternatives"><h3>Optional alternatives</h3><p className="note">These differ from the main preference. Consider them if the group wants an alternative.</p></div>}
        <div className="chat-venue-grid" data-count={group.length}>{group.map(item => {
        const candidate = item.candidate, id = candidate.id;
        const ownRoute=routeDirty?undefined:status?.routes.find(route => route.memberId===thread.me.id);
        const own = ownRoute?.minutes[id];
        const count = status?.counts[id];
        const canVote = !comparison.selected && status?.canVote;
        const personalConflict=!routeDirty&&status?.personalBlocked.includes(id);
        const conflict = item.status==='does-not-fit'||status?.blocked.includes(id)||personalConflict;
        const voted=status?.vote===id;
        const attention=visibleChecks(item).filter(detail=>!commonChecks.includes(detail));
        const address=item.visitor?.address??item.effectiveAddress??candidate.address;
        const reason=comparison.selected&&item.alternativeTo?'':fitReason(item);
        const differentTime=whenLabel(item,comparison)!==sharedTime;
        const needsStart=own==null&&thread.me.identity==='account'&&travelPhase==='idle'&&!routeDirty&&!status?.routeState&&!ownRoute;
        return <article className="chat-venue-card" key={id} data-pick={id === pick} data-voted={voted} data-leading={leadingCount>0&&count===leadingCount}>
          <VenuePhoto key={item.photo?.image ?? id} item={item}/>
          <div className="chat-venue-copy">
            <div className="chat-venue-tags"><span>{item.activityLabel??activityLabels[candidate.category]}</span>{id === pick && <strong>Fuzl’s pick</strong>}</div>
            <h3>{candidate.name}</h3><div className="chat-venue-address-row"><p className="chat-venue-address" title={address??undefined}>{shortAddress(item)}</p>{candidate.sourceUrl&&<a href={candidate.sourceUrl} className="chat-venue-map" target="_blank" rel="noreferrer" aria-label={`Map for ${candidate.name}`}>Map<Icon name="arrow"/></a>}</div>
            {reason&&<p className="chat-venue-reason">{reason}</p>}
            <dl>
              {differentTime&&<div><dt><Icon name="clock"/> When</dt><dd>{whenLabel(item, comparison)}</dd></div>}
              <div><dt><Icon name="wallet"/><span className="plan-metric-label">Cost</span></dt><dd>{costLabel(item)}</dd></div>
              <div><dt><Icon name="car"/><span className="plan-metric-label">Your travel</span></dt><dd>{own == null && thread.me.identity!=='account' ? 'Sign in to add your starting point' : own == null ? <button type="button" className="quiet chat-personal-travel-link" onClick={openTravel}><span className={needsStart?'sr-only':undefined}>{travelPhase==='locating'?'Finding your location…':travelPhase==='routing'?'Calculating your travel…':status?.routeState?.state==='pending'?'Calculating your travel…':status?.routeState?.state==='unavailable'?'Travel unavailable · change starting point':status?.routeState?.state==='expired'?'Estimate expired · refresh':routeDirty?'Starting point changed · recalculate':ownRoute?'Route unavailable for this option':'Add your starting point'}</span>{needsStart&&<span aria-hidden="true">+ My start</span>}</button> : <><span>{`About ${own} min ${modeLabel[ownRoute?.mode??'drive']}`}</span><small className="note">{ownRoute?.originKind==='location'?'From your device snapshot':ownRoute?.originKind==='address'?`${ownRoute.approximate?'Approx. from':'From'} your address match`:ownRoute?.originKind==='area'?'Approx. from your neighborhood':'Approx. from your ZIP code'}{ownRoute?.approximate&&ownRoute.originKind==='location'?' · approximate location':''}</small>{ownRoute?.meters?.[id]!=null&&<small className="note">About {(ownRoute.meters[id]!/1609.344).toFixed(1)} miles by route</small>}</>}</dd></div>
            </dl>
            {(!!attention.length||conflict)&&<ul className="chat-venue-cautions" data-conflict={conflict}>
              {personalConflict&&<li>Your estimate exceeds your firm travel limit</li>}
              {!personalConflict&&status?.blocked.includes(id)&&<li>A shared firm travel check blocks this option</li>}
              {attention.map(detail=><li key={detail}>{detail}</li>)}
            </ul>}
            <div className="chat-venue-actions">
              <div className="chat-venue-choice"><span className="plan-vote-pebbles" aria-hidden="true">{voters.map((member,index)=><i key={`${member.id}:${index<(count??0)}`} data-filled={index<(count??0)}/>)}</span><span key={count} className="plan-vote-count" role="status" aria-label={`${candidate.name}: ${count??'loading'} votes`}>{count===undefined?'Loading votes…':`${count} ${count===1?'vote':'votes'}`}</span>{voted&&<span className="chat-vote-mark"><Icon name="check"/>Your choice</span>}</div>
              {!comparison.selected&&<button className="chat-vote-button" aria-pressed={voted} disabled={!canVote||busy||conflict} onClick={()=>void change('/vote',{optionId:id})}>{voted?'Your vote':'Vote for this'}</button>}
              {onChoose&&thread.me.role==='organizer'&&!comparison.selected&&<button className={voted?'primary':'quiet'} disabled={!canVote||busy||conflict} onClick={()=>onChoose(id)}>Review choice</button>}
            </div>
            {thread.me.identity==='account'&&<details className="chat-venue-details chat-personal-fit">
              <summary>My fit</summary>
              {status?.personalFit?.some(fit=>fit.optionId===id) ? <ul aria-label={`Your private fit for ${candidate.name}`}>{status.personalFit.find(fit=>fit.optionId===id)?.rows.map(row => {
                const updating = row.kind==='travel' && routeDirty;
                const tone = updating ? 'unknown' : row.status;
                return <li key={row.kind} data-fit={tone}><strong>{fitLabels[row.kind]} <small>{fitStatuses[tone]}</small></strong>
                  <span>{updating ? 'A current private route estimate is needed to check travel.' : row.detail}</span></li>;
              })}</ul> : <p className="note">Private fit is currently unavailable.</p>}
            </details>}
            <details className="chat-venue-details"><summary>Details</summary>
              <h4>Venue & sources</h4><p>{address??'Address not provided'}</p>
              <PhotoEvidence photo={item.photo}/>
              {candidate.sourceUrl && <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">View listed venue on the map</a>}
              {item.visitor&&<p><a href={item.visitor.url} target="_blank" rel="noreferrer">Official visitor directions</a> · {item.visitor.address}. Listing address: {candidate.address}.</p>}
              {item.postedHours&&<p><a href={item.postedHours.url} target="_blank" rel="noreferrer">{item.postedHours.date?`Published hours for ${item.postedHours.date}`:'Published regular hours'}</a> · {localClock(item.postedHours.start)}–{localClock(item.postedHours.end)} {zoneName(item.postedHours.timeZone)}. {item.postedHours.date?'Booking remains separate.':'Confirm the outing date, including holiday exceptions.'}</p>}
              {candidate.listing?.website&&<p><a href={candidate.listing.website} target="_blank" rel="noreferrer">Website listed for this venue</a> · Confirm the branch and current details.</p>}
              {candidate.hours.kind==='regular'&&candidate.hours.text&&<p><a href={candidate.sourceUrl??undefined} target="_blank" rel="noreferrer">Provider-listed regular hours</a> · {candidate.hours.text}. Confirm this date, including holiday exceptions.</p>}
              {candidate.listing?.indoor!==undefined&&<p>Listing describes {candidate.listing.indoor?'indoor':'outdoor'} access. Confirm activity-specific access.</p>}
              {candidate.listing?.minimumAge!==undefined&&<p>Listed minimum age: {candidate.listing.minimumAge}. Check current admission requirements.</p>}
              {candidate.listing?.reservation&&<p>Reservation listing: {candidate.listing.reservation}. Confirm availability.</p>}
              {item.priceSource && <p><a href={item.priceSource} target="_blank" rel="noreferrer">{item.priceSource.startsWith('https://www.openstreetmap.org/')?'Provider-listed admission fee':'Price source'}</a></p>}
              {candidate.source==='geoapify'&&<p className="note">Listing retrieved {candidate.retrievedAt.slice(0,10)}. Confirm current details with the venue.</p>}
              {item.activitySource&&<p><a href={item.activitySource} target="_blank" rel="noreferrer">Activity source</a></p>}
              <h4>Group travel</h4><ul>{voters.map(member=>{
                const route=member.id===thread.me.id&&routeDirty?undefined:status?.routes.find(value=>value.memberId===member.id),minutes=route?.minutes[id];
                return <li key={member.id}>{member.id===thread.me.id?'You':member.name} · {minutes==null?'Unknown':`about ${minutes} min ${modeLabel[route?.mode??'drive']}`}</li>;
              })}</ul><p className="note">Only deliberately shared minutes are visible. One-way estimates, without live traffic.</p>
              <h4>All checks</h4>
              <ul>{[...new Set(item.checks.filter(check => check.status !== 'fits' && check.kind !== 'travel').map(check => check.detail))].map(detail => <li key={detail}>{detail}</li>)}</ul>
              {thread.me.role === 'organizer' && add && !comparison.selected && <button disabled={conflict} onClick={() => add(() => ({
                ...shortlistPlace(item, newRecordId()), time: whenLabel(item, comparison),
              }))}>Add to guest shortlist</button>}
            </details>
          </div>
        </article>;
      })}</div></Fragment>)}
    {travel}
    {!comparison.selected&&!!options.length&&<p className="chat-vote-guidance">{status?.vote?thread.me.role==='organizer'?'Ready to choose? Review your choice before confirming.':'Vote saved. Waiting for the organizer to review and confirm.':'Choose one option. You can change your vote.'} <small>Votes are not RSVPs. Nothing booked.</small></p>}
    {!!commonChecks.length&&<details className="chat-common-checks"><summary>{commonChecks.length} things to confirm <span aria-hidden="true">+</span></summary><ul>{commonChecks.map(check=><li key={check}>{check}</li>)}</ul></details>}
    {comparison.searchNote&&<p className="note chat-search-note">{comparison.searchNote==='Listing categories do not verify quietness, popularity or novelty. Check those details before deciding.'?'Quietness, popularity and novelty unverified.':comparison.searchNote}</p>}
    {!!options.length&&thread.me.identity!=='account'&&<p className="note">Sign in with your conversation account to calculate personal travel. Voting does not require a starting address.</p>}
    {message && <p role="status">{message} <button className="quiet" onClick={() => {setMessage('');setReload(value => value + 1);}}>Refresh votes and routes</button></p>}
    {onSearch && !!options.length && !comparison.selected && <button className="quiet" onClick={onSearch}>Change the search</button>}
    {!fixture&&<p className="note"><a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Powered by Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></p>}
  </section>;
}
