import { planConflicts, proposalWindow } from '@fuzl/planning';
import type { AnalysisResponse, AssessedPlace, PlanningSummary, ProposedPlan } from '@fuzl/planning';
import { choose } from '../extraction/propose.js';
import { ExtractionError } from '../extraction/errors.js';

// Start with public checks only. Neither private constraints nor a shortlist
// filtered by those constraints may cross the provider boundary.
export async function selectSuggestion(
  summary: PlanningSummary, options: AssessedPlace[], signal: AbortSignal, select = choose,
): Promise<{result: ProposedPlan; metrics: AnalysisResponse['metrics']}> {
  const window = proposalWindow(summary);
  const candidates = options.filter(item=>item.status!=='does-not-fit')
    .map(({candidate:{id,name,category}})=>({id,name,category}));
  if (!candidates.length) throw new ExtractionError(422,'no_idea','Review conflicting requirements before suggesting an outing.');
  const {id,metrics} = await select({candidates,window},signal);
  const activity = candidates.find(c=>c.id===id)?.name;
  if (!activity || !metrics) throw new ExtractionError(502,'invalid_proposal','The suggested activity was not available. Your plan was kept.');
  const result: ProposedPlan = {
    activity,activityType:activity,date:window.date,startTime:window.start,endTime:window.end,
    dateLabel:window.date ?? 'Pick a date together',costPerPerson:null,currency:null,
    travelNote:'Check travel once you choose a venue.',timingNote:window.label,
    why:summary.facts.some(f=>f.kind==='activity' && f.extraction?.scope!=='historical' &&
      f.description?.toLowerCase().includes(activity.toLowerCase()))
      ? 'This idea came up in the conversation.' : 'An alternative to consider with the group.',
    backup:'Choose another activity if the venue or timing falls through.',
    message:'How about '+activity+'?',questions:[],assumptions:['Venue and price are unknown.']
  };
  if(planConflicts(result,summary).length)throw new ExtractionError(422,'chat_timing','Review the proposed time against the group’s requirements.');
  return {result,metrics};
}
