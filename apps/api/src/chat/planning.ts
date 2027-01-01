import { venueActivityIntent } from '@fuzl/planning';
import { enrichVenuePhotos } from '../places/photos.js';
import { readChatImage } from './vision.js';
import { selectSuggestion } from './suggestion.js';
import {makeConversationPlan} from '../extraction/planner.js';
import { PlaceStore } from '../places/store.js';
import { chatVenueProvider, compareVenues, discoverChatVenues, futureWindow, conflictingPublicBudgets } from './venues.js';
import type { ChatVenueProvider } from './venues.js';
import { proposalWindow, normalizeNativeMeaning, analysisResponseSchema, answerRecordedPlan, assessIdeaOptions, chatPlanResultSchema, emptySummary, ideaChoices, manualPlaces, savedSummarySchema, summaryReferencesValid, localParts, suggestVenueTime, venueDateHints } from '@fuzl/planning';
import type { AnalysisRequest, AnalysisResponse, PlanningSummary, PlanningFact, ChatRequestInput } from '@fuzl/planning';
import type { ChatActor } from '@fuzl/planning';
import { extractConversation } from '../extraction/provider.js';
import { ensureAIConfigured } from '../extraction/configuration.js';
import { ExtractionError } from '../extraction/errors.js';
import { ChatStore, digest } from './store.js';
import type { ChatSnapshot } from './store.js';
import { mergeNativeSummary } from './summary.js';
import {reconcileNativeSchedules} from './schedule-corrections.js';
import {outingAreaFromMessages,previousAreaChoice} from './outing-area.js';
import {revalidateStoredExtraction} from './reuse-extraction.js';
import {chatVenueIntentSchema,parseUsArea} from '@fuzl/planning';
export type ChatExtractor=(input:AnalysisRequest,signal:AbortSignal)=>Promise<AnalysisResponse>;
export function nativeContext(snapshot:ChatSnapshot){
  const lines:{messageId:string;memberId:string;label:string;text:string}[]=[];let length=0;
  for(const message of [...snapshot.messages].reverse()){
    if(!message.body||message.deletedAt||message.kind!=='person'||!message.memberId||(/^@fuzl\b/i.test(message.body.trim())&&!(Array.isArray(message.mentions)&&message.mentions.some(mention=>mention&&typeof mention==='object'&&'start' in mention&&mention.start===message.body?.indexOf('@')))))continue;
    const label=`Member_${message.memberId.replaceAll('-','')}`;
    // JSON quoting keeps embedded newlines from impersonating another sender.
    const text=`${label}: ${JSON.stringify(message.body)}`;
    if(length+text.length+1>6000)break;
    lines.unshift({messageId:message.id,memberId:message.memberId,label,text});length+=text.length+1;
  }
  return{conversation:lines.map(line=>line.text).join('\n'),lines};
}
export function bindNativeSummary(summary:PlanningSummary,snapshot:ChatSnapshot,context:ReturnType<typeof nativeContext>){
  const prefix=(tag:string,id:string)=>`${tag}-${digest(snapshot.job.id+id).slice(0,24)}`;
  const members=new Map(snapshot.thread.members.map(m=>[m.id,m]));
  const speakerMap=new Map<string,string>(),personMap=new Map<string,string>(),sourceMap:Record<string,string>={};
  const sources:PlanningSummary['sources']=[];
  for(const speaker of summary.speakers){
    const line=context.lines.find(l=>l.label===speaker.label);
    if(!line)throw new ExtractionError(502,'chat_source_invalid','Fuzl could not bind an extracted speaker to a native message. No proposal was accepted.');
    const member=members.get(line.memberId)!;speakerMap.set(speaker.id,`csp-${member.id}`);if(speaker.participantId){const stable=member.planningParticipantId??member.id;if(personMap.has(speaker.participantId)&&personMap.get(speaker.participantId)!==stable)throw new ExtractionError(502,'chat_source_invalid','One extracted person was attributed to different conversation identities. No proposal was accepted.');personMap.set(speaker.participantId,stable);}
  }
  if(summary.participants.some(p=>!personMap.has(p.id)))throw new ExtractionError(502,'chat_source_invalid','An extracted person has no native sender identity. No proposal was accepted.');
  const sourceIds=new Map<string,string>();
  for(const source of summary.sources){
    const speaker=summary.speakers.find(s=>s.id===source.speakerId),line=context.lines.find(l=>l.label===speaker?.label&&l.text.includes(source.text));
    if(!line)throw new ExtractionError(502,'chat_source_invalid','A source quote did not belong to its recorded sender and message. No proposal was accepted.');
    const id=prefix('cs',source.id);sourceIds.set(source.id,id);sourceMap[id]=line.messageId;sources.push({id,speakerId:speakerMap.get(source.speakerId)!,text:source.text});
  }
  const facts:PlanningFact[]=summary.facts.map(f=>{
    if(f.guest||!f.sourceIds.length||f.sourceIds.some(id=>!sourceIds.has(id)))throw new ExtractionError(502,'chat_source_invalid','A native claim is missing its message evidence. No proposal was accepted.');
    const subject=f.subject.kind==='speaker'?{kind:'speaker' as const,speakerId:speakerMap.get(f.subject.speakerId)!}:f.subject.kind==='participant'?{kind:'participant' as const,participantId:personMap.get(f.subject.participantId)!}:f.subject;
    if((subject.kind==='speaker'||subject.kind==='participant')&&f.sourceIds.some(id=>{const original=summary.sources.find(source=>source.id===id)!;return subject.kind==='speaker'?speakerMap.get(original.speakerId)!==subject.speakerId:!summary.speakers.some(s=>s.id===original.speakerId&&s.participantId&&personMap.get(s.participantId)===subject.participantId);}))throw new ExtractionError(502,'chat_source_invalid','A personal claim did not have evidence from that conversation identity. No proposal was accepted.');
    return{...f,id:prefix('cf',f.id),subject,sourceIds:f.sourceIds.map(id=>sourceIds.get(id)!),...(f.extraction?{extraction:{...f.extraction,reviewed:false,supersedes:f.extraction.supersedes.map(id=>prefix('cf',id))}}:{})};
  });
  const value:PlanningSummary={...emptySummary(),participants:[...new Map([...personMap.values()].map(id=>{const member=snapshot.thread.members.find(m=>(m.planningParticipantId??m.id)===id)!;return[id,{id,name:member.displayName}];})).values()],speakers:[...new Map(summary.speakers.map(s=>[speakerMap.get(s.id)!,{id:speakerMap.get(s.id)!,label:s.label,participantId:s.participantId?personMap.get(s.participantId)??null:null}])).values()],sources,facts,questions:summary.questions.map(q=>({...q,id:prefix('cq',q.id),relatedFactIds:q.relatedFactIds.map(id=>prefix('cf',id)),resolution:null}))};
  const parsed=savedSummarySchema.safeParse(value);if(!parsed.success||!summaryReferencesValid(value))throw new ExtractionError(502,'chat_source_invalid','The native proposal could not preserve valid participant and source references.');return{summary:normalizeNativeMeaning(parsed.data,snapshot.thread.members),sourceMap};
}
export class ChatPlanner{
  private running=new Map<string,AbortController>();
  private attempts:{at:number;member:string}[]=[];
  private total=0;
  // Public outing-area results only. Never cache personal starting locations.
  private areas=new Map<string,{value:Awaited<ReturnType<NonNullable<ChatVenueProvider['resolve']>>>;expires:number}>();
  constructor(private store:ChatStore,private extract:ChatExtractor=extractConversation,private check=ensureAIConfigured,private now=Date.now,private select?:typeof import('../extraction/propose.js').choose,private venueProvider?:ChatVenueProvider,private photos:typeof enrichVenuePhotos=enrichVenuePhotos){}
  async run(actor:ChatActor,id:string,input:ChatRequestInput,outer:AbortSignal){
    const began=performance.now();
    const snapshot=await this.store.begin(actor,id,input);
    if(snapshot.existing)return this.store.requestDTO(snapshot.job,snapshot.thread);
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,outer,AbortSignal.timeout(45000)]),abort=()=>controller.abort();
    if(outer.aborted)abort();else outer.addEventListener('abort',abort,{once:true});
    this.running.set(input.requestId,controller);
    let stage:NonNullable<ExtractionError['chatStage']>='recorded_answer';
    let reusableExtraction:AnalysisResponse|undefined;
    let extractionReferenceDate:string|null=null;
    const timings:Record<string,number>={begin:Math.round(performance.now()-began)};
    let phase='context',phaseAt=performance.now(),aiCalls=0,areaCalls=0,venueCalls=0,extractionReused=false;
    let usage:AnalysisResponse['metrics']|undefined;
    let discoveryCounts:Extract<import('@fuzl/planning').PlaceDiscovery,{area:unknown}>['discoveryCounts'];
    let detailCalls=0;
    let extractionBytes:number|undefined,photoMetadataCalls=0,geoProvider:ChatVenueProvider|null=null,geoAtStart=0;
    let outcome='failed';
    const mark=(next:string)=>{timings[phase]=(timings[phase]??0)+Math.round(performance.now()-phaseAt);phase=next;phaseAt=performance.now();};
    const finish:typeof this.store.finish=async(...args)=>{signal.throwIfAborted();mark('receipt');const result=await this.store.finish(...args);outcome=result.state;return result;};
    try{
      signal.throwIfAborted();
      if(input.kind==='question'&&!input.imageId){
        const shared=normalizeNativeMeaning(savedSummarySchema.parse(snapshot.thread.sharedSummary),snapshot.thread.members);
        const answer=answerRecordedPlan(shared,input.question!,input.participantId);
        if(input.question==='when is the group available?'){
          const window=proposalWindow(shared);
          const date=window.date&&new Date(window.date+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
          const clock=(time:string)=>new Date('2000-01-01T'+time+'Z').toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'UTC'});
          answer.text=date&&window.start&&window.end?`A recorded window is ${date}, ${clock(window.start)}–${clock(window.end)} local time. Confirm who can make it.`:
            shared.questions.find(q=>!q.resolution&&/when|time|date|availab/i.test(q.text))?.text??'Which date and time window can the group make?';
        }
        return await finish(actor,id,input.requestId,{answer},snapshot.thread.sharedSources as Record<string,string>);
      }
      const time=this.now();this.attempts=this.attempts.filter(a=>time-a.at<60000);
      const checkDevLimit=()=>{if(process.env.NODE_ENV!=='production'&&(this.total>=10||this.attempts.filter(a=>a.member===snapshot.me.id).length>=3))throw new ExtractionError(429,'chat_ai_limit','The development AI limit was reached. Wait for the minute limit or review usage before restarting; no automatic retry.');};
      const context=nativeContext(snapshot);
      const previouslyShared=savedSummarySchema.parse(snapshot.thread.sharedSummary);
      const eligibleMessages=snapshot.messages.filter(message=>context.lines.some(line=>line.messageId===message.id));
      let requestedArea=input.venueIntent?.area??(snapshot.thread.destination as {label?:string}|null)?.label??outingAreaFromMessages(eligibleMessages);
      const namedArea=requestedArea?parseUsArea(requestedArea):null;
      if(input.venueIntent&&!input.venueIntent.area&&namedArea?.city&&!namedArea.state){
        const earlier=await this.store.db.chatRequest.findMany({where:{threadId:id,memberId:snapshot.me.id,kind:'plan',state:'ready',contentVersion:snapshot.job.contentVersion,sharedVersion:snapshot.job.sharedVersion,sessionRevision:snapshot.sessionRevision},orderBy:{createdAt:'desc'},take:8});
        let recordedArea=earlier.map(row=>previousAreaChoice(namedArea.city!,row,digest)).find(value=>value!==null);
        if(!recordedArea){
          // Applying a comparison increments the planning revision, even if
          // the eligible messages are identical. Reuse the previously chosen
          // state only for the same current source versions and same city.
          const applied=await this.store.db.chatRequest.findMany({where:{threadId:id,kind:'plan',state:'applied'},orderBy:{createdAt:'desc'},take:8});
          const versions=context.lines.map(line=>({id:line.messageId,version:snapshot.messages.find(m=>m.id===line.messageId)!.changeVersion}));
          const known=applied.filter(row=>JSON.stringify(row.sourceVersions)===JSON.stringify(versions)).map(row=>previousAreaChoice(namedArea.city!,row,digest)).filter((area):area is string=>!!area);
          if(new Set(known.map(area=>parseUsArea(area)?.state)).size===1)recordedArea=known[0];
        }
        requestedArea=recordedArea??requestedArea;
      }
      const intent=input.venueIntent?chatVenueIntentSchema.safeParse({...input.venueIntent,area:requestedArea}):null;
      if(intent&&!intent.success){
        return await finish(actor,id,input.requestId,{plan:chatPlanResultSchema.parse({summary:emptySummary(),suggestions:[],followUp:'Where should the group meet?',usedMessages:0,venues:{kind:'choose-area',choices:[],message:'Where should the group meet? Enter a city and state or ZIP.'}})});
      }
      const explicitIntent=intent?.success?intent.data:undefined;
      if (input.venueSearch||explicitIntent) {stage = 'venue_discovery';mark('destination');}
      const provider=input.venueIntent||input.venueSearch?this.venueProvider??chatVenueProvider():null;
      geoProvider=provider;geoAtStart=provider?.httpRequests??0;
      const venueDiscovery = input.venueSearch
        ? await discoverChatVenues(provider!, input.venueSearch, time, signal)
        : null;
      if(input.venueSearch)venueCalls++;
      const areaKey=explicitIntent?JSON.stringify([explicitIntent.area,explicitIntent.resolutionId??null]):'';
      const cachedArea=this.areas.get(areaKey);
      let resolved=cachedArea&&cachedArea.expires>time?cachedArea.value:null;
      if(explicitIntent&&!resolved&&provider?.resolve){
        areaCalls++;resolved=await provider.resolve(explicitIntent,AbortSignal.any([signal,AbortSignal.timeout(6500)]));
        if(this.areas.size>=40)this.areas.delete(this.areas.keys().next().value!);
        this.areas.set(areaKey,{value:resolved,expires:time+120000});
      }
      if (explicitIntent && !resolved) throw new ExtractionError(503,'places_unconfigured','Location resolution is unavailable. Try again after checking venue discovery setup.');
      if (resolved && 'choices' in resolved) {
        return await finish(actor,id,input.requestId,{plan:chatPlanResultSchema.parse({
          summary:emptySummary(),suggestions:[],followUp:'Choose the area to search.',usedMessages:0,
          venues:{kind:'choose-area',choices:resolved.choices.map(({id,label})=>({id,label})),intent:explicitIntent},
        })});
      }
      const zone = explicitIntent && resolved && 'area' in resolved ? explicitIntent.timeZone ?? resolved.area.timeZone : null;
      if (explicitIntent && !zone) throw new ExtractionError(422,'venue_zone','This area has no reliable time zone. Choose one in Refine.');
      if (venueDiscovery && 'choices' in venueDiscovery) {
        const plan = chatPlanResultSchema.parse({
          summary: emptySummary(), suggestions: [], followUp: 'Choose the area to search.',
          usedMessages: 0, venues: { kind: 'choose-area', choices: venueDiscovery.choices.map(({id, label}) => ({id, label})) },
        });
        return await finish(actor, id, input.requestId, {plan});
      }
      if (venueDiscovery && 'area' in venueDiscovery && input.venueSearch) {
        const zone = input.venueSearch.timeZone ?? venueDiscovery.area.timeZone;
        if (!zone) throw new ExtractionError(422, 'venue_zone', 'This area did not supply a local time zone. Choose a time zone and try again.');
        futureWindow(input.venueSearch, zone, time);
        if (!venueDiscovery.candidates.length) {
          const plan = chatPlanResultSchema.parse({
            summary: emptySummary(), suggestions: [], followUp: 'No venues were listed. Try a wider radius or another activity.',
            usedMessages: 0, venues: { kind: 'venues', area: venueDiscovery.area, query: { ...input.venueSearch, timeZone: zone }, timeZone: zone, options: [], found: 0 },
          });
          return await finish(actor, id, input.requestId, {plan});
        }
      }
      const config=this.check();if(config.provider!=='gemini')throw new ExtractionError(503,'chat_gemini_required','Select Gemini on the backend for conversation planning. No other provider was called.');
      if(input.imageId){
        stage='image_reading';
        const image=await this.store.attachment(actor,id,input.imageId);
        checkDevLimit();this.total++;this.attempts.push({at:time,member:snapshot.me.id});
        const response=await readChatImage(image.data,config.apiKey,signal);
        signal.throwIfAborted();
        return await finish(actor,id,input.requestId,{
          image:{...response.result,attachmentId:image.id,messageId:image.messageId},
        });
      }
      mark('context');
      const privateSession=await this.store.db.planningSession.findUniqueOrThrow({where:{id:snapshot.thread.sessionId}}),privateSummary=savedSummarySchema.parse(privateSession.summary),privateStore=new PlaceStore(this.store.db,this.now);
      const baseline=await privateStore.context(snapshot.thread.group.owner.authSubject,snapshot.thread.sessionId,{summary:privateSummary,sessionRevision:snapshot.sessionRevision});
      if(!context.lines.length&&(!explicitIntent||!previouslyShared.facts.length))throw new ExtractionError(422,'chat_messages_needed','Add an outing message first. Questions and Fuzl responses are not extracted as new claims.');
      const sourceVersions=context.lines.map(line=>({id:line.messageId,version:snapshot.messages.find(m=>m.id===line.messageId)!.changeVersion}));
      await this.store.db.chatRequest.update({where:{id:input.requestId},data:{contextHash:baseline.version,sourceVersions}});
      const referenceDate=input.referenceDate??(zone?localParts(time,zone).date:null);
      extractionReferenceDate=referenceDate;
      const extractionInput:AnalysisRequest={conversation:context.conversation,expectedProvider:'gemini',referenceDate};
      stage='extraction';mark('extraction');
      let response:AnalysisResponse|null=null;
      let restored:PlanningSummary|null=null;
      if(context.lines.length){
        // An explicit application has already committed these source-linked
        // facts. Its single revision increment does not require re-extracting
        // identical messages, provided calendar interpretation is unchanged.
        const applied=explicitIntent&&referenceDate&&zone&&!input.referenceDate&&snapshot.thread.sharedVersion>0?
          await this.store.db.chatRequest.findFirst({where:{threadId:id,kind:'plan',state:'applied',contentVersion:snapshot.job.contentVersion-1,sharedVersion:snapshot.job.sharedVersion-1,sessionRevision:snapshot.sessionRevision-1},orderBy:{createdAt:'desc'}}):null;
        if(applied&&JSON.stringify(applied.sourceVersions)===JSON.stringify(sourceVersions)&&previouslyShared.facts.length&&referenceDate&&zone){
          const before=localParts(applied.createdAt.getTime(),zone).date;
          const schedules=previouslyShared.facts.filter(f=>f.kind==='schedule');
          const stable=before===referenceDate||schedules.length>0&&schedules.every(f=>{const old=venueDateHints(f,previouslyShared,before),fresh=venueDateHints(f,previouslyShared,referenceDate);return old.length>0&&JSON.stringify(old)===JSON.stringify(fresh);});
          if(stable)extractionReused=true;
        }
        const previous=extractionReused?[]:await this.store.db.chatRequest.findMany({where:{threadId:id,kind:'plan',...(explicitIntent?{id:{not:input.requestId},state:{in:['ready','failed']}}:{id:input.retryOf??input.requestId,state:'failed',memberId:snapshot.me.id}),contentVersion:snapshot.job.contentVersion,sharedVersion:snapshot.job.sharedVersion,sessionRevision:snapshot.sessionRevision,contextHash:baseline.version},orderBy:{createdAt:'desc'},take:8});
        for(const row of previous){
          const versions=row.sourceVersions as {id:string;version:number}[];
          if(!Array.isArray(versions)||versions.length!==sourceVersions.length||sourceVersions.some((source,index)=>source.id!==versions[index]?.id||source.version!==versions[index]?.version))continue;
          const stored=row.result as {extraction?:unknown;extractionReferenceDate?:string|null;plan?:{summary:unknown;usedMessages:number;venues?:unknown}}|null;
          if(!stored)continue;
          const cached=analysisResponseSchema.safeParse(stored.extraction);
          if(cached.success&&!cached.data.proposal&&(stored.extractionReferenceDate===referenceDate||row.id===input.retryOf&&stored.extractionReferenceDate===undefined)){
            response=cached.data;extractionReused=true;break;
          }
          // Pre-cache releases stored bound results. Only an initial unchanged
          // native-only receipt with exact sources and the same reference day
          // can be revalidated. Never recycle an applied or stale plan.
          if(explicitIntent&&row.state==='ready'&&stored.plan?.venues&&stored.plan.usedMessages===context.lines.length&&
            !input.referenceDate&&zone&&referenceDate){
            const candidate=revalidateStoredExtraction(stored.plan.summary,row.sourceMap as Record<string,string>,snapshot,extractionInput);
            const originalDay=localParts(row.createdAt.getTime(),zone).date;
            // Across midnight, reuse only dates whose actual source-linked
            // calendar interpretation is unchanged. Relative days need fresh review.
            const schedules=candidate?.facts.filter(f=>f.kind==='schedule')??[];
            const stableDay=originalDay===referenceDate||schedules.length>0&&schedules.every(f=>{const before=venueDateHints(f,candidate!,originalDay),after=venueDateHints(f,candidate!,referenceDate);return before.length>0&&JSON.stringify(before)===JSON.stringify(after);});
            if(candidate&&stableDay){restored=candidate;extractionReused=true;break;}
          }
        }
        if(!response&&!restored&&!extractionReused){
          checkDevLimit();this.total++;this.attempts.push({at:time,member:snapshot.me.id});aiCalls++;
          response=analysisResponseSchema.parse(await this.extract(extractionInput,AbortSignal.any([signal,AbortSignal.timeout(explicitIntent?30000:40000)])));
          usage=response.metrics;extractionBytes=Buffer.byteLength(JSON.stringify(response.summary));
        }
      }
      signal.throwIfAborted();stage='validation';mark('validation');
      const extracted=response?.summary??restored;
      const bound=extracted?bindNativeSummary(extracted,snapshot,context):{summary:emptySummary(),sourceMap:{}};
      if(response&&!response.proposal)reusableExtraction={...response,warnings:[]};
      const evidence={...snapshot.thread.sharedSources as Record<string,string>, ...bound.sourceMap};
      const shared=reconcileNativeSchedules(mergeNativeSummary(previouslyShared,bound.summary),evidence,snapshot.messages,referenceDate??localParts(time,'UTC').date);
      let discovery=venueDiscovery && 'area' in venueDiscovery?venueDiscovery:null;
      let query=input.venueSearch&&discovery?{...input.venueSearch,timeZone:input.venueSearch.timeZone??discovery.area.timeZone}:null;
      let timing: 'conversation'|'default'|'organizer'|undefined,timingNote:string|undefined;
      if (explicitIntent && zone && resolved && 'area' in resolved) {
        mark('timing');
        const chosen = suggestVenueTime(explicitIntent,shared,zone,this.now(),referenceDate??undefined);
        if ('message' in chosen) return await finish(actor,id,input.requestId,{plan:chatPlanResultSchema.parse({
          summary:shared,suggestions:[],usedMessages:context.lines.length,followUp:chosen.message,venues:{kind:'choose-time',...chosen},
        }),...(reusableExtraction?{extraction:reusableExtraction,extractionReferenceDate}:{})},evidence);
        stage = 'venue_discovery';mark('discovery');
        const activityIntent=venueActivityIntent(shared);
        const categories=conflictingPublicBudgets(shared)?[]:activityIntent.categories;
        if(categories.length)venueCalls++;
        discovery=categories.length?await provider?.searchResolved?.(resolved.area,chosen.query,AbortSignal.any([signal,AbortSignal.timeout(6500)]),categories,activityIntent.preferred.flatMap(request=>request.categories))??null:{area:resolved.area,candidates:[]};
        if(!discovery)throw new ExtractionError(503,'places_unconfigured','Venue search is unavailable.');
        discoveryCounts=discovery.discoveryCounts;
        query=chosen.query;
        timing=chosen.timing;timingNote=chosen.timingNote;
      }
      if (query && discovery) {
        stage='fit_check';mark('fit');
        if(response?.proposal)throw new ExtractionError(502,'invalid_proposal','The extraction response included an unexpected suggestion.');
        const checking=reconcileNativeSchedules(mergeNativeSummary(privateSummary,bound.summary),evidence,snapshot.messages,referenceDate??localParts(time,'UTC').date);
        const owned=await privateStore.context(snapshot.thread.group.owner.authSubject,snapshot.thread.sessionId,
          {summary:checking,sessionRevision:snapshot.sessionRevision,query});
        const { area } = discovery;
        const venueQuery = query;
        let candidates = discovery.candidates;
        let comparison=compareVenues(area,candidates,venueQuery,owned,checking,this.now(),undefined,timing,shared);
        const detailBudget=Math.min(1500,Math.max(0,42000-(performance.now()-began)));
        if(provider?.enrichListing&&detailBudget>100&&comparison.options.length){
          // Enrich only the initial top three, concurrently, then compare the
          // full pool again. An optional detail failure keeps the original.
          mark('listing_details');
          const detailSignal=AbortSignal.any([signal,AbortSignal.timeout(Math.round(detailBudget))]);
          const detailOptions=comparison.options.filter(option=>!option.priceSource||option.candidate.hours.kind==='unknown'||!option.candidate.providerIdentity?.wikidata);
          const enriched=new Map<string,typeof discovery.candidates[number]>();
          const work=Promise.allSettled(detailOptions.map(async option=>{
            detailCalls++;const original=discovery.candidates.find(candidate=>candidate.id===option.candidate.id)!;
            const candidate=await provider.enrichListing!(original,detailSignal);
            if(!detailSignal.aborted)enriched.set(candidate.id,candidate);
          }));
          let stop:()=>void=()=>{};
          const deadline=new Promise<void>(resolve=>{stop=resolve;detailSignal.addEventListener('abort',stop,{once:true});if(detailSignal.aborted)stop();});
          await Promise.race([work,deadline]);detailSignal.removeEventListener('abort',stop);
          signal.throwIfAborted();
          if (enriched.size) {
            candidates = candidates.map(candidate => enriched.get(candidate.id) ?? candidate);
            comparison = compareVenues(area,candidates,venueQuery,owned,checking,this.now(),undefined,timing,shared);
          }
        }
        const compared={...comparison,...(timingNote?{timingNote}:{}),...(discovery.partial?{partialDiscovery:true}:{})};
        mark('enrichment_and_revision');
        const photoSignal=AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,Math.min(2000,Math.round(43500-(performance.now()-began)))))]);
        const photoWork=this.photos(compared,provider?.photoIdentity?.bind(provider),photoSignal,()=>{photoMetadataCalls++;}).catch(()=>compared);
        // Independent optional photo work runs alongside the final mandatory
        // private-context read. An uncancellable photo promise cannot hold cards.
        let onPhotoAbort:()=>void=()=>{};
        const photoDeadline=new Promise<typeof compared>(resolve=>{onPhotoAbort=()=>resolve(compared);photoSignal.addEventListener('abort',onPhotoAbort,{once:true});if(photoSignal.aborted)onPhotoAbort();});
        const [venues,latest]=await Promise.all([Promise.race([photoWork,photoDeadline]).finally(()=>photoSignal.removeEventListener('abort',onPhotoAbort)),privateStore.context(snapshot.thread.group.owner.authSubject,snapshot.thread.sessionId,
          {summary:privateSummary,sessionRevision:snapshot.sessionRevision})]);
        if(latest.version!==baseline.version)throw new ExtractionError(409,'chat_private_context_stale','Planning constraints changed during search. Try again with the current plan.');
        const plan=chatPlanResultSchema.parse({summary:shared,suggestions:[],usedMessages:context.lines.length,venues,...(extractionReused?{extractionReused:true}:{}),
          followUp:venues.options.length?'Compare these venues before choosing.':venues.message??'No listed venue meets the current checks. Review the constraints or refine your search.'});
        signal.throwIfAborted();
        // Only the provider-independent comparison uses saved account data.
        return await finish(actor,id,input.requestId,{plan,...(reusableExtraction?{extraction:reusableExtraction,extractionReferenceDate}:{})},evidence,(base,profiles) => {
          signal.throwIfAborted();
          const ranked = compareVenues(area,candidates,venueQuery,owned,checking,this.now(),undefined,timing,shared,profiles);
          const photos = new Map(venues.options.map(option => [option.candidate.id, option.photo]));
          return chatPlanResultSchema.parse({ ...base, venues: { ...ranked, ...(timingNote?{timingNote}:{}), ...(discovery.partial?{partialDiscovery:true}:{}), options: ranked.options.map(option => {
            const photo = photos.get(option.candidate.id);
            return photo ? { ...option, photo } : option;
          }) }, followUp: ranked.options.length ? 'Compare these venues before choosing.' : ranked.message ?? base.followUp });
        });
      }
      if(!response)throw new ExtractionError(422,'chat_messages_needed','Add an outing message or choose a planning area.');
      const ideas=ideaChoices(shared,undefined,0).map(({candidate})=>({
        ...candidate,name:candidate.name.slice(0,160)
      }));
      const candidates=manualPlaces(ideas,new Date(this.now()).toISOString());
      const publicOptions=assessIdeaOptions(candidates,shared);
      // Extraction supplies facts only. Select by ID, never ask for free-form prices.
      if(response.proposal)throw new ExtractionError(502,'invalid_proposal','Unexpected suggestion in the extraction stage. No plan was applied.');
      if(publicOptions.some(option=>option.status!=='does-not-fit')){
        reusableExtraction={...response,warnings:[]};
        stage='idea_selection';mark('idea_selection');aiCalls++;
        const extraction={...response,summary:bound.summary};
        response=await makeConversationPlan(
          {conversation:context.conversation,referenceDate:input.referenceDate??null,expectedProvider:'gemini'},
          signal,async()=>extraction,{
            noPriceEvidence:true,
            generate:(_,active)=>selectSuggestion(shared,publicOptions,active,this.select),
          });
      }
      if(process.env.NODE_ENV==='production')console.info(JSON.stringify({event:'chat_plan_provider_completed',requestId:input.requestId,metrics:response.metrics}));
      signal.throwIfAborted();
      stage='fit_check';
      const checking=mergeNativeSummary(privateSummary,bound.summary),owned=await privateStore.context(snapshot.thread.group.owner.authSubject,snapshot.thread.sessionId,{summary:checking,sessionRevision:snapshot.sessionRevision});
      const checked=assessIdeaOptions(candidates,owned.checkingSummary??checking,{privateSpending:owned.privateSpending,memories:owned.memories,history:owned.visitHistory,participation:owned.participation,travel:owned.travel});
      const suggestions=publicOptions.map(publicOption=>{const privateResult=checked.find(c=>c.candidate.id===publicOption.candidate.id);return privateResult?.status==='does-not-fit'?{...publicOption,status:'does-not-fit' as const,checks:[{kind:'constraint' as const,status:'does-not-fit' as const,detail:'This option cannot be treated as a fit. Ask the organizer to review the current constraints.'}]}:publicOption;});
      const latest=await privateStore.context(snapshot.thread.group.owner.authSubject,snapshot.thread.sessionId,{summary:privateSummary,sessionRevision:snapshot.sessionRevision});if(latest.version!==baseline.version)throw new ExtractionError(409,'chat_private_context_stale','Planning constraints changed during generation. No current proposal was accepted.');
      const plan=chatPlanResultSchema.parse({...(response.proposal?{proposal:{...response.proposal,fit:response.proposal.fit==='does-not-fit'||suggestions.find(c=>c.candidate.name===response.proposal?.activityType)?.status==='does-not-fit'?'does-not-fit':'needs-checking'}}:{}),summary:shared,suggestions,followUp:shared.questions.find(q=>q.resolution===null)?.text??'Choose an idea, then check its venue, cost, timing and travel before agreeing.',usedMessages:context.lines.length});
      signal.throwIfAborted();
      stage='receipt';
      return await finish(actor,id,input.requestId,{plan},{...snapshot.thread.sharedSources as Record<string,string>,...bound.sourceMap});
    }catch(error){
      const failure=error instanceof ExtractionError?error:controller.signal.aborted
        ?new ExtractionError(499,'chat_cancelled','Request cancelled. Your messages and plan were kept.')
        :signal.aborted&&signal.reason instanceof DOMException&&signal.reason.name==='TimeoutError'?new ExtractionError(504,'chat_timeout','Planning exceeded its deadline. The previous plan is safe; start a new request when ready.')
        :new ExtractionError(502,'chat_generation_failed','Fuzl couldn’t verify a response. Your messages and plan were kept.');
      failure.chatStage=stage;outcome=failure.code;
      const upstream=failure.serverFailure?.upstreamStatus;
      const retryable=failure.serverFailure?.action==='provider_service_failure'&&[500,502,503,504].includes(upstream??0)||
        ['timeout','network'].includes(failure.serverFailure?.category??'')&&failure.serverFailure?.action!=='check_tls_trust'||failure.code==='chat_timeout';
      await this.store.fail(actor,id,input.requestId,controller.signal.aborted,{
        failure:{code:failure.code,status:failure.status,reference:failure.reference,stage,retryable,
          ...(upstream&&upstream>=400&&upstream<=599?{upstreamStatus:upstream}:{})},
        ...(failure.serverFailure?.providerOutcome?{providerOutcome:failure.serverFailure.providerOutcome}:{}),
        ...(failure.serverFailure?{serverFailure:failure.serverFailure}:{}),
        ...(input.retryOf?{retriedFrom:input.retryOf}:{}),
        ...(retryable&&reusableExtraction?{extraction:reusableExtraction,extractionReferenceDate}:{}),
      },retryable?(upstream===503?'Gemini is temporarily unavailable. Your chat and plan are safe.':'Fuzl couldn’t get a response just now. Your chat and plan are safe.'):failure.message).catch(()=>{});
      throw failure;
    }
    finally{mark('done');if(input.kind==='plan'&&(process.env.NODE_ENV==='production'||process.env.FUZL_FLOW_MEASURE==='true'))console.info(JSON.stringify({event:'chat_plan_flow',requestId:input.requestId,outcome,totalMs:Math.round(performance.now()-began),timings,aiCalls,areaCalls,venueCalls,geoapifyHttpRequests:geoProvider?.httpRequests===undefined?null:geoProvider.httpRequests-geoAtStart,photoMetadataCalls,detailCalls,extractionReused,discoveryCounts,...(usage?{usage,extractionBytes}:{})}));if(process.env.NODE_ENV==='production')await this.store.db.aiRequestLease.updateMany({where:{id:input.requestId},data:{expiresAt:new Date(this.now())}}).catch(()=>{});outer.removeEventListener('abort',abort);this.running.delete(input.requestId);}
  }
  async cancel(actor:ChatActor,id:string,requestId:string){if(await this.store.fail(actor,id,requestId,true))this.running.get(requestId)?.abort();}
}
