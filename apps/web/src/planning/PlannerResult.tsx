import { useEffect, useRef, useState } from 'react';
import { ballotOptionSchema, moneyText, newRecordId } from '@fuzl/planning';
import type { OutingProposal } from '@fuzl/planning';
import { useShortlist, useShortlistDraft } from '../ballots/context';
import Icon from '../ui/Icon';
import Logo from '../ui/Logo';
import BowlingLanes from './BowlingLanes';
import OutingArt from './OutingArt';
import { homepageCopy as copy } from './homepageCopy';

function clock(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return `${hour % 12 || 12}${minute ? ':' + String(minute).padStart(2, '0') : ''} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function shortDate(date: string) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
}

export default function PlannerResult({ plan, stale = false, onReview, onFind, saveAction, reviewLabel = 'Review questions', localReview = false }: {
  plan: OutingProposal; stale?: boolean; onReview?: () => void; onFind?: () => void;
  reviewLabel?: string; saveAction?: { label: string; onClick: () => void }; localReview?: boolean;
}) {
  const add = useShortlist(), shortlist = useShortlistDraft();
  const message = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'error'>('idle');
  useEffect(() => {
    if (copied !== 'copied') return;
    const timer = window.setTimeout(() => setCopied('idle'), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const conflict = plan.fit === 'does-not-fit';
  const knownCost = plan.costPerPerson !== null;
  const when = [
    plan.date ? shortDate(plan.date) : plan.dateLabel,
    plan.startTime ? clock(plan.startTime) : null,
  ].filter(Boolean).join(' · ');
  const budget = knownCost ? `${moneyText(plan.costPerPerson, plan.currency)} each` : 'Price to check';
  const art = /bowl/i.test(plan.activity) ? 'bowling' : /café|cafe|patio|dinner|coffee/i.test(`${plan.activity} ${plan.activityType}`) ? 'cafe' : 'park';
  const nextQuestion = !plan.date && /^Friday$/i.test(plan.dateLabel) ? 'Which Friday?' : plan.questions[0];
  const needsReview = !!onReview && (stale || conflict || !plan.date || !plan.startTime);
  const details = [...new Set([...plan.assumptions, ...plan.checks])];
  const why = /^.+?[.!?](?:\s|$)/.exec(plan.why)?.[0].trim() ?? plan.why;

  function shortlistPlan() {
    add?.(() => ballotOptionSchema.parse({
      id: newRecordId(), kind: 'idea', name: plan.activity,
      time: `Proposed: ${plan.date ?? plan.dateLabel} · ${plan.startTime ?? 'time unknown'}`,
      location: plan.activityType,
      cost: { amount: plan.costPerPerson, currency: plan.currency, kind: knownCost ? 'starting' : 'unknown', basis: 'per-person' },
      links: [], unresolved: [...details, copy.proposal.shortlistCheck], sample: plan.origin === 'sample',
    }));
  }
  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(plan.message);
      setCopied('copied');
    } catch {
      message.current?.focus(); message.current?.select(); setCopied('error');
    }
  }

  return <div className="plan-result-layout">
    <section className="planner-result" aria-label="Suggested plan">
      <figure className="proposal-image">
        {art === 'bowling' ? <BowlingLanes/> : <OutingArt kind={art}/>}
        <figcaption>Activity illustration</figcaption>
      </figure>
      <div className="proposal-content">
        <p className="proposal-brand"><Logo size={28}/> {plan.origin === 'ai' ? 'Fuzl’s pick · unreviewed' : 'Fuzl’s pick'}</p>
        <h3>{plan.activity}</h3>
        <p className="proposal-why">{why}</p>
        <dl className="proposal-facts">
          <div><Icon name="clock"/><dt>When</dt><dd>{when || 'Choose a time'}</dd><dd className="proposal-caveat">{plan.date ? 'Proposed' : 'Exact date open'}</dd></div>
          <div><Icon name="wallet"/><dt>{knownCost ? 'Estimated cost' : 'Cost'}</dt><dd>{budget}</dd>{knownCost && <dd className="proposal-caveat">{plan.origin === 'sample' ? 'Example estimate' : 'Check fees and availability'}</dd>}</div>
          <div><Icon name="pin"/><dt>Where</dt><dd>{plan.activityType}</dd></div>
        </dl>
        {stale && <p role="alert" className="source-warning">{copy.proposal.stale}</p>}
        {conflict && <p className="validation-error">{copy.proposal.firmConflict}</p>}
        {!stale && nextQuestion && (needsReview || !onReview) && <p className="proposal-question">{nextQuestion}</p>}
        <div className="proposal-actions">
          {needsReview ? <button className="primary fuse-action" onClick={onReview}>{reviewLabel}</button> :
            onFind && <button className="primary fuse-action" onClick={onFind}>Find a spot <Icon name="arrow"/></button>}
          {add && !stale && !conflict && <button onClick={shortlistPlan}>Shortlist</button>}
        </div>
        {shortlist?.message && <p role="status" className="note">{shortlist.message}</p>}
        <details className="proposal-details">
          <summary>Details</summary>
          <p>{plan.travelNote} {plan.timingNote}</p>
          <h4>Backup idea</h4><p>{plan.backup}</p>
          {details.length > 0 && <ul>{details.map(item => <li key={item}>{item}</li>)}</ul>}
          {localReview && <p className="note">Open Plan details below to review people, questions, and sources.</p>}
        </details>
      </div>
    </section>
    {(saveAction || onReview) && <div className="plan-follow-up">
      <section className="plan-share">
        <h4><Icon name="send"/> Share with friends</h4>
        {stale || conflict ? <p className="note">Review the plan before sharing it.</p> : <>
          <div className="share-message">
            <textarea readOnly ref={message} value={plan.message} aria-label={copy.proposal.messageLabel} rows={2}/>
            <button type="button" onClick={() => void copyMessage()}>{copied === 'copied' ? 'Copied' : 'Copy message'}</button>
          </div>
          <span role="status" className={copied === 'error' ? 'note' : 'sr-only'}>{copied === 'error' ? copy.proposal.copyFailed : copied === 'copied' ? 'Message copied.' : ''}</span>
        </>}
      </section>
      {saveAction && <section className="plan-keep"><h4><Icon name="bookmark"/> Keep this plan</h4>
        <p className="note">Save the reviewed summary and supporting excerpts.</p>
        <button className="primary" onClick={saveAction.onClick}>{saveAction.label}</button>
      </section>}
    </div>}
  </div>;
}
