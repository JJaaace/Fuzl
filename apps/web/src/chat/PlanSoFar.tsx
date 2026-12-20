import { useState } from 'react';
import type { ChatThread, ChatRequest } from '@fuzl/planning';
import { presentChatPlan } from './PlanCard';
import Logo from '../ui/Logo';

export function visibleChatPlan(thread: ChatThread, latest: ChatRequest | null) {
  if (thread.confirmedVenue) return {
    plan: { venues: thread.confirmedVenue.comparison, summary: thread.sharedSummary, suggestions: [], followUp: '', usedMessages: 0 },
    summary: thread.sharedSummary, applied: true,
  };
  const applied = thread.currentPlanRemoved ? undefined : thread.requests.find(request => request.state === 'applied' &&
    request.sharedVersion === thread.sharedVersion - 1)?.plan;
  if (!thread.currentPlanRemoved && thread.sharedVersion && (applied || thread.sharedSummary.facts.length)) {
    return { plan: applied, summary: thread.sharedSummary, applied: true };
  }
  if (latest?.state === 'ready' && latest.plan) {
    return { plan: latest.plan, summary: latest.plan.summary, applied: false };
  }
  return null;
}

export default function PlanSoFar({ thread, latest, onPlan }: {
  thread: ChatThread; latest: ChatRequest | null; onPlan: () => void;
}) {
  const [copy, setCopy] = useState('');
  const current = visibleChatPlan(thread, latest);
  const data = current && presentChatPlan(thread, current.summary, current.plan);
  const venues = current?.plan?.venues;
  if (venues) {
    const selection = venues.kind === 'venues' && venues.selected ? venues.options.find(item=>item.candidate.id===venues.selected) : null;
    return <div className="chat-plan-so-far">
      <header><h2>{selection?'Shared plan':'Venue comparison'}</h2></header>
      <p>{selection?.candidate.name ?? (venues.kind==='choose-area'?'Choose an area to search.':venues.kind==='choose-time'?venues.message:`${venues.options.length} listed venues to review.`)}</p>
      {selection&&<p className="note">Nothing booked.</p>}
      <button type="button" className="quiet" onClick={onPlan}>Open Plan →</button>
    </div>;
  }
  const draft = data && `${current?.applied ? 'Our working plan' : 'What about'} ${data.title}?${data.date ? ' ' + data.when + '.' : ' Which date works?'} ${data.where}. Can we check the price before deciding?`;
  return <div className="chat-plan-so-far">
    <header><h2>Plan so far</h2></header>
    {data ? <>
      <p className="plan-state">{current?.applied ? 'Applied by the organizer' : 'Suggestion for review'}</p>
      <dl>
        <div><dt>When</dt><dd>{data.when}</dd></div>
        <div><dt>Budget ceiling</dt><dd>{data.ceiling ?? 'Still open'}</dd></div>
        {data.vibe && <div><dt>Vibe</dt><dd>{data.vibe}</dd></div>}
        <div><dt>Where</dt><dd>{data.title} · {data.where}</dd></div>
      </dl>
      <h3>Message for the group</h3>
      <p className="group-draft">{draft}</p>
      <button className="quiet" onClick={async () => {
        try { await navigator.clipboard.writeText(draft!); setCopy(draft!); }
        catch { setCopy('Copy is unavailable. Select the text above to copy it.'); }
      }}>{copy===draft?'Copied':'Copy message'}</button>
      {copy && copy!==draft && copy.startsWith('Copy is unavailable') && <small role="status">{copy}</small>}
      <button type="button" className="quiet" onClick={onPlan}>Open Plan →</button>
    </> : <div className="plan-panel-empty"><Logo size={38}/><p>Share an idea, then ask Fuzl to make a plan.</p></div>}
  </div>;
}
