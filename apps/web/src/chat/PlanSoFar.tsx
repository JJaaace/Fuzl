import { useState } from 'react';
import type { ChatThread, ChatRequest } from '@fuzl/planning';
import { presentChatPlan } from './PlanCard';
import Logo from '../ui/Logo';

export function visibleChatPlan(thread: ChatThread, latest: ChatRequest | null) {
  const applied = thread.requests.find(request => request.state === 'applied' &&
    request.sharedVersion === thread.sharedVersion - 1)?.plan;
  if (thread.sharedVersion && (applied || thread.sharedSummary.facts.length)) {
    return { plan: applied, summary: thread.sharedSummary, applied: true };
  }
  if (latest?.state === 'ready' && latest.plan) {
    return { plan: latest.plan, summary: latest.plan.summary, applied: false };
  }
  return null;
}

export default function PlanSoFar({ thread, latest, onPlan, close }: {
  thread: ChatThread; latest: ChatRequest | null; onPlan: () => void; close: () => void;
}) {
  const [copy, setCopy] = useState('');
  const current = visibleChatPlan(thread, latest);
  const data = current && presentChatPlan(thread, current.summary, current.plan);
  const draft = data && `${current?.applied ? 'Our working plan' : 'What about'} ${data.title}?${data.date ? ' ' + data.when + '.' : ' Which date works?'} ${data.where}. Can we check the price before deciding?`;
  return <aside id="chat-plan-so-far" className="chat-plan-so-far" aria-label="Plan so far">
    <header><h2>Plan so far</h2><button type="button" className="quiet" aria-label="Collapse plan panel" onClick={close}>−</button></header>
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
  </aside>;
}
