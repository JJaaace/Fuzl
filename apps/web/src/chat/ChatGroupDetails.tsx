import type { ChatThread, PlanningSummary, SavedSession } from '@fuzl/planning';
import { factValue, kindLabels, subjectLabel } from '../planning/model';

function PlanningFacts({ summary }: { summary: PlanningSummary }) {
  const facts = summary.facts.filter(fact =>
    (fact.kind === 'schedule' || fact.kind === 'budget' || fact.kind === 'preference' || fact.kind === 'travel') &&
    fact.extraction?.scope !== 'historical');
  return facts.length ? <ul className="chat-group-facts">{facts.map(fact =>
    <li key={fact.id}>
      <strong>{subjectLabel(fact.subject, summary)} · {kindLabels[fact.kind]}</strong>
      <span>{factValue(fact)}</span>
      <small>{[fact.status, fact.strength, fact.extraction && !fact.extraction.reviewed ? 'Needs review' : ''].filter(Boolean).join(' · ')}</small>
    </li>
  )}</ul> : <p>No availability, budgets, preferences or travel limits recorded for this outing.</p>;
}

export default function ChatGroupDetails({ thread, saved, error }: { thread: ChatThread; saved: SavedSession | null; error: string }) {
  return <section aria-label="Group planning details">
    <details>
      <summary>Shared planning details</summary>
      <PlanningFacts summary={thread.sharedSummary}/>
    </details>
    {thread.me.role === 'organizer' && <details>
      <summary>Organizer’s saved details</summary>
      <p>Private to the organizer. These details belong to this saved outing. Fuzl checks them when evaluating this outing’s options.</p>
      {error ? <p role="status">{error}</p> : saved
        ? <PlanningFacts summary={saved.payload.summary}/> : <p role="status">Loading saved details…</p>}
    </details>}
  </section>;
}
