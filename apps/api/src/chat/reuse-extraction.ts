import { savedSummarySchema, summaryReferencesValid } from '@fuzl/planning';
import type { AnalysisRequest, PlanningSummary } from '@fuzl/planning';
import { validateExtraction } from '../extraction/validate.js';
import type { ChatSnapshot } from './store.js';

// Recover a previously successful native extraction from an unchanged initial
// discussion. Legacy receipts contain the bound validated facts, not raw model
// output. Reconstruct the canonical candidate and run today's source rules.
export function revalidateStoredExtraction(value:unknown,sourceMap:Record<string,string>,snapshot:ChatSnapshot, request:AnalysisRequest):PlanningSummary|null {
  const parsed=savedSummarySchema.safeParse(value);
  if(!parsed.success||!summaryReferencesValid(parsed.data)||snapshot.thread.sharedVersion!==0||!parsed.data.facts.length)return null;
  const summary=parsed.data;
  if(summary.facts.some(f=>!f.id.startsWith('cf-')||!f.extraction||f.extraction.reviewed||f.guest||!f.sourceIds.length))return null;
  const speakers=summary.speakers.map(speaker=>{
    const member=snapshot.thread.members.find(m=>'csp-'+m.id===speaker.id);
    if(!member||speaker.participantId!==null&&speaker.participantId!==(member.planningParticipantId??member.id))return null;
    return {...speaker,label:'Member_'+member.id.replaceAll('-','')};
  });
  if(speakers.some(s=>!s))return null;
  const mapped=speakers.filter(s=>s!==null);
  for(const source of summary.sources){
    const message=snapshot.messages.find(m=>m.id===sourceMap[source.id]);
    const speaker=mapped.find(s=>s.id===source.speakerId);
    if(!message?.body||message.deletedAt||!speaker||'csp-'+message.memberId!==speaker.id||
      !(`${speaker.label}: ${JSON.stringify(message.body)}`).includes(source.text)||!request.conversation.includes(source.text))return null;
  }
  const participants=summary.participants.map(person=>({...person,name:mapped.find(s=>s.participantId===person.id)?.label??null}));
  try {
    return validateExtraction({participants,speakers:mapped,sources:summary.sources,questions:summary.questions,
      facts:summary.facts.map(({extraction,...fact})=>({fact:{...fact,status:extraction!.reportedStatus},scope:extraction!.scope,uncertainty:extraction!.uncertainty,supersedes:extraction!.supersedes}))},request).summary;
  } catch { return null; }
}
