import { demoPlaces, evaluatePlaces, chatVenueResponseSchema, personalRouteInputSchema, ROUTE_TTL_MS, suggestVenueTime, venueActivityIntent, selectRelevantVenues, venueRelevanceFixture } from '@fuzl/planning';
import type { VenueScenario } from '@fuzl/planning';
import { newRecordId,chatOwnFactSchema,participantForFact } from '@fuzl/planning';
import { examples,emptySummary,answerRecordedPlan,assessIdeaOptions,manualPlaces,ideaChoices,supportingSummary } from '@fuzl/planning';
import type { ChatAttachment,ChatMention,ChatThread,ChatMessage,ChatRequest,ChatRequestInput,ChatPlan,PlanningSummary,SavedSession } from '@fuzl/planning';
import type { ChatClient } from './client';
import { ChatFailure } from './client';
import { ballotDemo } from '../ballots/demo';
import { planDemo } from '../plans/demo';
export const demoThreadId='a1111111-1111-4111-8111-111111111111',groupId='b1111111-1111-4111-8111-111111111111',sessionId='c1111111-1111-4111-8111-111111111111';
type FixtureRoute=Omit<ReturnType<typeof chatVenueResponseSchema.parse>['routes'][number],'memberId'>&{shared:boolean};
const ids=['d1111111-1111-4111-8111-111111111111','d2222222-2222-4222-8222-222222222222','d3333333-3333-4333-8333-333333333333'];
export const comparisonViews=['one','two','long','conflict','windows','availability'] as const;
export type ComparisonView=typeof comparisonViews[number];
export function conversationDemo(delay=450, venuesDemo=false, scenario?:VenueScenario,photoDemo=false,presentation?:ComparisonView){
  const scenarioSummary=scenario?venueRelevanceFixture(scenario):null;
  const destination=venuesDemo?{label:'Boston, MA',timeZone:'America/New_York'}:{label:'Nashville, TN',timeZone:'America/Chicago'};
  let version=1,contentVersion=1,sharedVersion=0,title=venuesDemo?'Boston outing':'Friday night',sequence=0,shared=emptySummary(),offline=false,mode:'success'|'fast'|'slow'|'error'='success',voteToken:string|null=null,planToken:string|null=null;
  const ballots=ballotDemo(token=>{voteToken=token;notify();}),plans=planDemo(()=>ballots.owner('','GET'),token=>{planToken=token;notify();});
  const earlier=(venuesDemo?[
    ['s0',scenarioSummary?scenarioSummary.sources[0].text:'Something quiet and low-key around Boston would be nice.'],
    ['s1','I’m open to ideas. Can we find a few real options?'],
  ]:[
    ['s2',`Anyone up for a night out in ${destination.label.split(',')[0]}?`],
    ['s0','Yes! Something we can do together after work.'],
    ['s1','Count me in. Is there anywhere near downtown?'],
    ['s1','I can meet you there.'],
    ['s2','Let’s pick the day first, then check prices.'],
    ['s0','Sounds good. What about this week?'],
  ]).map(([speakerId,text])=>({speakerId,text}));
  const sources=venuesDemo?earlier:[...earlier,...examples[1].summary.sources];
  const messages:ChatMessage[]=sources.map(source=>({id:newRecordId(),submissionId:newRecordId(),memberId:ids[Number(source.speakerId.slice(1))],author:examples[1].summary.participants[Number(source.speakerId.slice(1))].name!,kind:'person',sequence:++sequence,changeVersion:version,text:source.text.replace(/^\w+:\s*/,''),createdAt:new Date(Date.now()-(sources.length+1-sequence)*60000).toISOString(),deleted:false,requestId:null}));
  const pictures=new Map<string,{base64:string;messageId:string}>();
  const venueVotes = new Map<string, Map<string, string>>();
  const venueMinutes = new Map<string, Map<string, FixtureRoute>>();
  const routeStates=new Map<string,{id:string;key:string;state:'pending'|'choose-origin'|'ready'|'unavailable'|'cancelled'}>();
  let routeCalls=0,routeMode:'success'|'error'|'slow'='success';
  const requests:ChatRequest[]=[],watchers=new Set<(version:number)=>void>(),listeners=new Set<()=>void>();
  const members=ids.map((id,i)=>({id,name:['Alex','Sam','Jordan'][i],role:i===0?'organizer' as const:'member' as const,identity:i===0||venuesDemo&&i===1?'account' as const:'guest' as const,active:true,canAI:i===0,planningParticipantId:null}));
  function notify(){for(const callback of watchers)callback(version);for(const listener of listeners)listener();}
  const session=():SavedSession=>({id:sessionId,groupId,title,revision:sharedVersion+1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),payload:{title,summaryVersion:1,origin:'sample',summary:supportingSummary(shared),provenance:[]}});
  function authored():{plan:ChatPlan;sourceMessages:Record<string,string>}{
    const summary=venuesDemo?emptySummary():structuredClone(examples[1].summary),sourceMessages:Record<string,string>={};
    if(venuesDemo&&scenarioSummary)Object.assign(summary,structuredClone(scenarioSummary));
    summary.participants=members.map(m=>({id:m.id,name:m.name}));summary.speakers=members.map((m,i)=>({id:`s${i}`,label:m.name,participantId:m.id}));
    if(presentation==='availability'){
      const date=new Date(Date.now()+86400000).toISOString().slice(0,10),later=new Date(Date.now()+8*86400000).toISOString().slice(0,10);
      summary.facts=summary.facts.filter(f=>f.kind!=='schedule');
      members.forEach((member,index)=>{
        const chosen=index===2?date:later,id='cs-availability-'+index;
        summary.sources.push({id,speakerId:'s'+index,text:`${member.name}: Available ${chosen} from 12:30 to 13:30.`});
        summary.facts.push({id:'cf-availability-'+index,kind:'schedule',subject:{kind:'participant',participantId:member.id},sourceIds:[id],status:'tentative',strength:'firm',description:null,exactDate:chosen,startTime:'12:30',endTime:'13:30'});
      });
    }
    for(const source of summary.sources){const found=messages.find(m=>m.memberId===summary.speakers.find(s=>s.id===source.speakerId)?.participantId&&m.text===source.text.replace(/^\w+:\s*/,''));if(found)sourceMessages[source.id]=found.id;}
    // Keep the original import fixture untouched. Native chat uses its own source IDs and USD rule.
    const nativeId=(id:string)=>'cs-'+id;
    for(const source of summary.sources){
      sourceMessages[nativeId(source.id)]=sourceMessages[source.id];
      delete sourceMessages[source.id];
      source.id=nativeId(source.id);
    }
    for(const fact of summary.facts)fact.sourceIds=fact.sourceIds.map(nativeId);
    summary.questions=summary.questions.map((q,i)=>({...q,text:[
      'Which Friday works, and can Sam confirm the time?',
      'What are Alex’s and Jordan’s limits?',
      'Can Jordan make it? How far can Alex and Sam travel?',
    ][i]??q.text}));
    const change=messages.find(m=>m.text==='I may only be free after 8 PM; the exact Friday is still unknown.');
    if(change){const timing=summary.facts.find(f=>f.id==='b-time');if(timing?.kind==='schedule'){timing.description='Maybe after 8 PM; exact Friday unknown';timing.sourceIds=['demo-later-time'];}summary.sources.push({id:'demo-later-time',speakerId:'s1',text:`Sam: ${change.text}`});sourceMessages['demo-later-time']=change.id;}
    summary.facts=summary.facts.filter(f=>f.sourceIds.length>0).map(f=>({...f,status:f.status==='confirmed'?'proposed':f.status,extraction:{reviewed:false,reportedStatus:f.status,scope:'current',uncertainty:'Manually authored demo claim; no AI analysis ran.',supersedes:[]}}));summary.questions=summary.questions.map(q=>({...q,relatedFactIds:q.relatedFactIds.filter(id=>summary.facts.some(f=>f.id===id))}));
    return{plan:{summary,proposal:{
      activity:'Bowling',activityType:'Bowling',date:null,dateLabel:'Friday',startTime:null,endTime:null,
      costPerPerson:null,currency:null,travelNote:'Check travel time.',timingNote:'Friday is tentative.',
      why:'Bowling came up for Friday evening. Check the date and cost before choosing a lane.',
      backup:'Choose another evening.',message:'How about bowling on Friday?',questions:[],
      assumptions:['Manually authored demonstration.'],origin:'sample',fit:'needs-checking',checks:['Check date and cost.'],
    },suggestions:assessIdeaOptions(manualPlaces(ideaChoices(summary,undefined,0).map(i=>i.candidate),new Date().toISOString()),summary),followUp:'Which Friday works, and can Sam confirm the time?',usedMessages:messages.filter(m=>m.kind==='person'&&!m.deleted).length},sourceMessages};
  }
  const thread=(actor:number):ChatThread=>({destination,id:demoThreadId,groupId,groupName:'Alex, Sam & Jordan · fixture',sessionId,title,version,contentVersion,sharedVersion,sharedSummary:shared,me:members[actor],members,requests:[...requests].reverse().map(r=>r.state==='ready'&&(r.contentVersion!==contentVersion||r.sharedVersion!==sharedVersion)?{...r,state:'stale',message:'The fixture discussion changed. Review a new proposal.'}:r)});
  const client=(actor:number):ChatClient=>({
    image:async(path,signal)=>{
      const item=pictures.get(path.split('/').at(-1)??'');
      if(!item||!members[actor].active||signal.aborted)throw new ChatFailure('Simulated image unavailable',404);
      const bytes=Uint8Array.from(atob(item.base64),c=>c.charCodeAt(0));
      return new Blob([bytes]);
    },groups:async()=>actor===0?[{id:groupId,name:'Alex, Sam & Jordan · fixture',aliases:[],revision:1,sessionCount:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}]:[],session:async()=>{if(actor!==0)throw new ChatFailure('Only the fixture organizer can open its session.',403);return session();},
    async call<T>(path:string,method='GET',raw?:unknown,signal?:AbortSignal){
      if(offline)throw new ChatFailure('Simulated connection interruption. Your draft is kept.',503);if(!members[actor].active)throw new ChatFailure('Simulated chat access revoked.',403);
      const url=new URL(path,'https://fixture.invalid'),parts=url.pathname.split('/').filter(Boolean),body=raw as Record<string,unknown>;
      if(parts[0]==='demo-ballots')return await ballots.owner(parts.length>1?'/'+parts.slice(1).join('/'):'',method,raw) as T;
      if(path==='/threads'&&method==='GET')return [{id:demoThreadId,title,groupId,groupName:'Alex, Sam & Jordan · fixture',sessionId}] as T;
      if(path==='/threads'&&method==='POST'){if(actor!==0)throw new ChatFailure('Organizer only',403);title=String(body.title);version++;notify();return thread(actor) as T;}
      if(parts[2]==='me'&&parts[3]==='facts'&&method==='PUT'){
        const input=chatOwnFactSchema.parse(raw),old=shared.facts.find(f=>f.id===input.fact.id),me=members[actor],person=me.planningParticipantId??me.id;
        if(input.contentVersion!==contentVersion)throw new ChatFailure('The fixture changed. Refresh before applying this edit.',409);
        if(old&&participantForFact(old,shared)!==person)throw new ChatFailure('Only your own shared detail can be edited.',403);
        const sourceId='cs-self-'+input.submissionId,speakerId='csp-'+me.id;
        if(!shared.participants.some(p=>p.id===person))shared.participants.push({id:person,name:me.name});
        if(!shared.speakers.some(s=>s.id===speakerId))shared.speakers.push({id:speakerId,label:me.name,participantId:person});
        shared.sources.push({id:sourceId,speakerId,text:'Simulated member-applied detail. No AI request.'});
        const fact={...input.fact,subject:{kind:'participant' as const,participantId:person},sourceIds:[...(old?.sourceIds??[]),sourceId]};
        shared.facts=old?shared.facts.map(f=>f.id===old.id?fact:f):[...shared.facts,fact];contentVersion++;version++;notify();return {ok:true,factId:fact.id} as T;
      }
      if(parts[2]==='review'){if(actor!==0)throw new ChatFailure('Organizer only',403);const result:ChatRequest={id:newRecordId(),memberId:ids[actor],kind:'plan',state:'ready',contentVersion,sharedVersion,plan:{summary:structuredClone(shared),suggestions:[],followUp:'Review shared corrections; no AI request.',usedMessages:0},answer:null,sourceMessages:authored().sourceMessages,message:'Organizer correction preview · no AI request.',createdAt:new Date().toISOString()};requests.push(result);version++;notify();return structuredClone(result) as T;}
      if(parts[2]==='requests'){
        const request=requests.find(r=>r.id===parts[3]);
        const venues = request?.plan?.venues;
        if (request && venues?.kind === 'venues' && ['venues', 'vote', 'routes'].includes(parts[4] ?? '')) {
          const votes = venueVotes.get(request.id) ?? new Map<string, string>();
          const routes = venueMinutes.get(request.id) ?? new Map<string,FixtureRoute>();
          const routeKey=request.id+':'+ids[actor];
          if (parts[4] === 'vote') {
            votes.set(ids[actor], String(body.optionId)); venueVotes.set(request.id, votes); version++; notify();
          }
          if (parts[4] === 'routes') {
            const previous=routeStates.get(routeKey);
            if(method==='DELETE'){
              if(!previous||previous.id!==body.id)throw new ChatFailure('Stale fixture route',409);
              routes.delete(ids[actor]);routeStates.set(routeKey,{...previous,state:'cancelled'});
            }else if(parts[5]==='sharing'){
              const own=routes.get(ids[actor]);if(!own||own.id!==body.id)throw new ChatFailure('Stale fixture route',409);
              routes.set(ids[actor],{...own,shared:body.shared===true});
            }else if(body.origin){
              const input=personalRouteInputSchema.parse(body),key=JSON.stringify([input.origin,input.mode]);
              const own=routes.get(ids[actor]);
              if(!(previous?.key===key&&own&&Date.parse(own.expiresAt??'')>Date.now())){
                if(previous?.id!==input.submissionId||previous.state==='choose-origin'&&input.resolutionId){
                  routeCalls++;routes.delete(ids[actor]);venueMinutes.set(request.id,routes);
                  routeStates.set(routeKey,{id:input.submissionId,key,state:'pending'});
                  await new Promise(resolve=>setTimeout(resolve,routeMode==='slow'?400:delay));
                  if(routeMode==='error'){
                    routeStates.set(routeKey,{id:input.submissionId,key,state:'unavailable'});
                    throw new ChatFailure('Synthetic routing is unavailable. No provider was called.',502,undefined,'places_http');
                  }
                  if(input.origin.kind==='area'||input.origin.kind==='address'){
                    if(!input.resolutionId){routeStates.set(routeKey,{id:input.submissionId,key,state:'choose-origin'});return {kind:'choose-origin',id:input.submissionId,choices:[{id:'1'.repeat(64),label:'Synthetic Back Bay, Boston, MA'},{id:'2'.repeat(64),label:'Synthetic Downtown, Brookline, MA'}]} as T;}
                  }
                  const base=input.origin.kind==='zip'?(input.origin.text==='02108'?10:15):input.origin.kind==='location'?12:11;
                  const factor=input.mode==='drive'?1:input.mode==='walk'?3:2;
                  routes.set(ids[actor],{id:input.submissionId,shared:false,mode:input.mode,originKind:input.origin.kind,approximate:input.origin.kind==='location'?input.origin.accuracy>250:input.origin.kind!=='address',
                    ...(input.origin.kind==='location'?{accuracy:input.origin.accuracy}:{}),checkedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+ROUTE_TTL_MS).toISOString(),
                    minutes:Object.fromEntries(venues.options.map((option,index)=>[option.candidate.id,(base+index*4)*factor])),
                    meters:Object.fromEntries(venues.options.map((option,index)=>[option.candidate.id,(base+index*4)*350])),
                  });
                  routeStates.set(routeKey,{id:input.submissionId,key,state:'ready'});
                }
              }
            }else{
              routes.set(ids[actor], {shared: body.shareMinutes === true, mode: body.mode==='walk'||body.mode==='bicycle'?body.mode:'drive', minutes: Object.fromEntries(
                venues.options.map((option,index)=>[option.candidate.id,[12,16,9][index] + actor]),
              )});
            }
            venueMinutes.set(request.id,routes);version++;notify();
          }
          const state=routeStates.get(routeKey);
          const own=routes.get(ids[actor]);
          const currentOptions=venues.selected?venues.options.filter(option=>option.candidate.id===venues.selected):venues.options;
          return chatVenueResponseSchema.parse({
            vote:votes.get(ids[actor])??null, canVote:request.state==='ready',canRoute:members[actor].identity==='account'&&['ready','applied'].includes(request.state),
            routeState:state?{id:state.id,state:state.state}:null,
            counts:Object.fromEntries(venues.options.map(option=>[option.candidate.id,[...votes.values()].filter(value=>value===option.candidate.id).length])),
            routes:[...routes].filter(([memberId,route])=>(memberId===ids[actor]||route.shared)&&(!route.expiresAt||Date.parse(route.expiresAt)>Date.now())).map(([memberId,route])=>memberId===ids[actor]?{memberId,...route}:{memberId,minutes:route.minutes,mode:route.mode}),
            ...(members[actor].identity==='account'?{personalFit:currentOptions.map(option=>{
              const id=option.candidate.id;
              const matches=option.candidate.category===(actor===0?'museum':'park');
              const minutes=own&&Date.parse(own.expiresAt??'')>Date.now()?own.minutes[id]:null;
              return {optionId:id,rows:[
                {kind:'activity',status:matches?'match':'conflict',detail:matches?'The listed activity matches one of your saved choices.':'The listed activity is outside your saved choices.'},
                {kind:'spending',status:'unknown',detail:'A comparable all-in price is needed to check your usual range.'},
                {kind:'travel',status:minutes==null?'unknown':minutes<=20?'match':'conflict',detail:minutes==null?'A current private route estimate is needed to check travel.':minutes<=20?'Your estimate is within your usual travel limit.':'Your estimate exceeds your usual travel limit.'},
                {kind:'discovery',status:'unknown',detail:'There is too little matched group history to check this choice.'},
              ]};
            })}:{}),
          }) as T;
        }
        if(parts[4]==='cancel'){if(request&&request.memberId===ids[actor])request.state='cancelled';version++;notify();return{ok:true} as T;}
        if(method==='GET'&&parts.length===4){
          if(!request||request.memberId!==ids[actor])throw new ChatFailure('No previous request was found.',404,undefined,'chat_receipt_missing');
          return structuredClone(request) as T;
        }
        if(parts[4]==='apply'){if(actor!==0||!request||request.state!=='ready'||request.contentVersion!==contentVersion||request.sharedVersion!==sharedVersion)throw new ChatFailure('The proposal is stale or this identity cannot apply it.',409);shared=structuredClone(body.summary) as PlanningSummary;sharedVersion++;contentVersion++;version++;request.state='applied';if(request.plan?.venues?.kind==='venues')request.plan.venues.selected=String(body.venueId);notify();return{sessionId,revision:sharedVersion+1} as T;}
        const input=body as unknown as ChatRequestInput,old=requests.find(r=>r.id===input.requestId);if(old)return structuredClone(old) as T;if(input.contentVersion!==contentVersion||input.sharedVersion!==sharedVersion)throw new ChatFailure('The conversation changed. Refresh and ask again.',409);if(input.kind==='plan'&&actor!==0)throw new ChatFailure('The fixture organizer controls planning.',403);
        const result:ChatRequest={id:input.requestId,memberId:ids[actor],kind:input.kind,state:'pending',contentVersion,sharedVersion,plan:null,answer:null,sourceMessages:{},message:'Simulated request in progress.',createdAt:new Date().toISOString()};requests.push(result);version++;notify();
        if(input.kind==='plan'){await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,mode==='fast'?0:mode==='slow'?13400:delay);signal?.addEventListener('abort',()=>{clearTimeout(timer);result.state='cancelled';version++;notify();reject(new DOMException('Cancelled','AbortError'));},{once:true});});if(mode==='error'){
          result.state='failed';
          result.message='Simulated temporary provider error. Your plan was kept.';
          result.failure={code:'provider_http_error',stage:'extraction',status:502,upstreamStatus:503,reference:newRecordId(),retryable:true};
          version++;notify();
          throw new ChatFailure(result.message,502,result.failure.reference,result.failure.code);
        }
        const fixture=authored();
        if (input.venueSearch || input.venueIntent) {
          const intent=input.venueIntent?.area?{...input.venueIntent,area:input.venueIntent.area}:null;
          const proposed=intent?suggestVenueTime(intent,fixture.plan.summary,intent.timeZone??'America/New_York',Date.now()):null;
          if(proposed&&'message' in proposed){
            result.plan={...fixture.plan,proposal:undefined,suggestions:[],venues:{kind:'choose-time',...proposed}};
            result.state='ready';version++;notify();return structuredClone(result) as T;
          }
          const search=input.venueSearch??(proposed&&'query' in proposed?proposed.query:null);
          if(!search){result.plan={...fixture.plan,proposal:undefined,suggestions:[],venues:{kind:'choose-area',choices:[],message:'Choose the outing area.'}};result.state='ready';version++;notify();return structuredClone(result) as T;}
          const found = demoPlaces(search, new Date().toISOString());
          if('candidates' in found&&scenario){
            const museum=found.candidates.find(item=>item.category==='museum');
            if(museum){museum.name='Demo Boston history museum';museum.price={amount:18,currency:'USD',basis:'per-person',coverage:'admission-only'};}
            const base=found.candidates[0];
            if(base&&scenario==='non-food'){
              found.candidates.push({...base,id:'demo-gallery',sourceUrl:'https://example.invalid/fixture-gallery',name:'Demo neighbourhood art gallery',category:'gallery',price:{amount:0,currency:'USD',basis:'per-person',coverage:'admission-only'},listing:{indoor:true,reservation:'no'},hours:{...base.hours,kind:'regular',text:'Mo-Su 10:00-18:00',date:null,start:null,end:null,closed:false}});
              found.candidates.push({...base,id:'demo-arts',sourceUrl:'https://example.invalid/fixture-arts',name:'Demo community arts centre',category:'arts-centre',price:{amount:15,currency:'USD',basis:'per-person',coverage:'admission-only'},listing:{indoor:true},hours:{...base.hours,kind:'unknown',date:null,start:null,end:null,text:null,closed:false}});
            }
            if(base)found.candidates.push({...base,id:'demo-cafe',sourceUrl:'https://example.invalid/fixture-cafe',name:'Demo riverside café',category:'cafe',price:{amount:null,currency:null,basis:'unknown',coverage:'unknown'}});
            found.candidates=found.candidates.filter(item=>scenario!=='no-match'||item.category!=='museum');
          }
          const relevance=venueActivityIntent(fixture.plan.summary);
          result.plan = {...fixture.plan, proposal:undefined, suggestions:[], venues:'choices' in found ?
            {kind:'choose-area',choices:found.choices.map(({id,label})=>({id,label}))} :
            {kind:'venues',area:found.area,query:{...search,timeZone:found.area.timeZone},timeZone:found.area.timeZone??'America/New_York',
              timing:proposed&&'timing' in proposed?proposed.timing:undefined,found:found.candidates.length,
              ...(scenario?{message:scenario==='no-match'?'No listed history museum matched this search. Try a wider radius in Refine; your requirements stay in place.':undefined,searchNote:'Fixture data only. Quietness and novelty are not verified.',evidenceLimited:true}:{}),
              options:selectRelevantVenues((evaluatePlaces(found.candidates,found.area,search,fixture.plan.summary).ranked??[])
                .filter(option=>option.status!=='does-not-fit'&&(!scenario||relevance.categories.includes(option.candidate.category as typeof relevance.categories[number])))
                .map(option=>({...option,priceSource:scenario==='non-food'&&['gallery','arts-centre'].includes(option.candidate.category)?option.candidate.sourceUrl??undefined:undefined,regularHoursSupported:scenario==='non-food'&&option.candidate.category==='gallery'})),relevance)
                .map(({regularHoursSupported,...option})=>({...option,reason:option.alternativeTo?`Optional alternative to ${option.alternativeTo}; it is a different activity.`:regularHoursSupported?'Regular fixture hours support the proposed window; confirm the date.':'A listed fixture activity; remaining checks are unresolved.'}))},
          };
          if(scenario==='non-food'&&result.plan?.venues?.kind==='venues'){
            const options=result.plan.venues.options;
            result.plan.venues.options=options.map(option=>({...option,reason:option.candidate.category==='gallery'?'Browse art exhibitions — a creative option beyond food.':option.candidate.category==='arts-centre'?'Explore an arts centre; check workshop availability.':option.reason}));
            const gallery=options.find(option=>option.candidate.category==='gallery');if(gallery)result.plan.venues.recommendedId=gallery.candidate.id;
          }
          if(photoDemo&&result.plan?.venues?.kind==='venues'){
            result.plan.venues.searchNote='Photo layout fixtures only · diagnostic images are not venue photographs or evidence.';
            result.plan.venues.options=result.plan.venues.options.map((option,index)=>index>1?option:{...option,photo:{
              image:`https://upload.wikimedia.org/wikipedia/commons/a/ab/Fuzl_layout_${index}.jpg`,
              source:`https://commons.wikimedia.org/wiki/File:Fuzl_layout_${index}.jpg`,
              credit:'Synthetic layout fixture',license:'CC0 1.0',width:index===0?640:267,height:400,
            }});
          }
          if(presentation&&result.plan?.venues?.kind==='venues'){
            const options=result.plan.venues.options;
            if(presentation==='one'||presentation==='two')result.plan.venues.options=options.slice(0,presentation==='one'?1:2);
            if(presentation==='long'&&options[0])options[0].candidate.name='Demo Boston riverside community gardens and neighborhood nature conservancy';
            if(presentation==='conflict'&&options[0]){options[0].status='does-not-fit';options[0].checks.push({kind:'budget',status:'does-not-fit',blocking:true,detail:'Synthetic firm-budget conflict. No private limit is disclosed.'});}
            if(presentation==='windows'&&options[1]){options[1].candidate.timeZone='America/Chicago';options[1].effectiveAddress=options[1].candidate.address;}
          }
        } else result.plan=fixture.plan;
        result.sourceMessages=fixture.sourceMessages;}
        else if(input.imageId){
          const item=pictures.get(input.imageId);
          if(!item||actor!==0){result.state='failed';throw new ChatFailure('Simulated image reading is unavailable.',403);}
          result.image={attachmentId:input.imageId,messageId:item.messageId,observations:[],followUp:'Demo only. Inspect the image yourself.'};
        }
        else{result.answer=answerRecordedPlan(shared,input.question??'',input.participantId);result.sourceMessages=authored().sourceMessages;}
        result.state=input.contentVersion===contentVersion&&input.sharedVersion===sharedVersion?'ready':'stale';result.message='Simulated Fuzl response · hand-authored fixture, not live analysis.';version++;messages.push({id:newRecordId(),submissionId:newRecordId(),memberId:null,author:'Fuzl',kind:'fuzl',sequence:++sequence,changeVersion:version,text:result.message,createdAt:new Date().toISOString(),deleted:false,requestId:result.id});notify();return structuredClone(result) as T;
      }
      if(parts[2]==='messages'){
        if(method==='POST'){
          const old=messages.find(m=>m.memberId===ids[actor]&&m.submissionId===body.submissionId);
          if(old)return structuredClone(old) as T;
          const messageId=newRecordId();
          const attachments:ChatAttachment[]=(Array.isArray(body.images)?body.images:[]).map(base64=>{
            const id=newRecordId();pictures.set(id,{base64:String(base64),messageId});
            return{id,width:160,height:120};
          });
          version++;contentVersion++;
          const message:ChatMessage={id:messageId,submissionId:String(body.submissionId),memberId:ids[actor],
            author:members[actor].name,kind:'person',sequence:++sequence,changeVersion:version,text:String(body.text),
            createdAt:new Date().toISOString(),deleted:false,requestId:null,...(attachments.length?{attachments}:{}),
            ...(Array.isArray(body.mentions)?{mentions:body.mentions as ChatMention[]}:{}),
          };
          messages.push(message);notify();return structuredClone(message) as T;
        }
        const message=messages.find(m=>m.id===parts[3]);if(method==='DELETE'){if(!message||message.memberId!==ids[actor]&&actor!==0)throw new ChatFailure('Cannot remove another participant’s message.',403);version++;contentVersion++;message.text=null;message.deleted=true;for(const attachment of message.attachments??[])pictures.delete(attachment.id);delete message.attachments;delete message.mentions;message.changeVersion=version;for(const r of requests){r.state='stale';r.plan=null;r.answer=null;delete r.image;}notify();return{ok:true} as T;}
        if(parts[3]){if(!message)throw new ChatFailure('Source unavailable',404);return structuredClone(message) as T;}
        const changes=url.searchParams.get('changesAfter'),before=url.searchParams.get('before'),all=messages.filter(m=>changes!==null?m.changeVersion>Number(changes):before?m.sequence<Number(before):true),page=changes!==null?all:all.slice(-50);return{messages:structuredClone(page),version,hasOlder:changes===null&&all.length>50,reset:false} as T;
      }
      if(parts[2]==='invites'&&method==='GET')return [] as T;
      if(parts[2]==='members'&&method==='PUT'){if(actor!==0)throw new ChatFailure('Organizer only',403);const member=members.find(m=>m.id===parts[3]);if(member)member.planningParticipantId=body.planningParticipantId as null;contentVersion++;version++;notify();return{ok:true} as T;}
      if(parts[2]==='invites'){if(actor!==0)throw new ChatFailure('Organizer only',403);return{id:String(body?.id??parts[3]),expiresAt:new Date(Date.now()+7*86400000).toISOString()} as T;}
      if(parts[2]==='members'&&method==='DELETE'){if(actor!==0&&parts[3]!==ids[actor])throw new ChatFailure('Organizer only',403);const member=members.find(m=>m.id===parts[3]);if(member)member.active=false;version++;contentVersion++;notify();return{ok:true} as T;}
      if(method==='PUT'){if(actor!==0)throw new ChatFailure('Organizer only',403);title=String(body.title);version++;notify();return{ok:true} as T;}
      return structuredClone(thread(actor)) as T;
    },
    async watch(_id,onVersion,onStatus,signal){const update=(v:number)=>{onStatus(members[actor].active?(offline?'reconnecting':'live'):'revoked');if(!offline)onVersion(v);};watchers.add(update);update(version);await new Promise<void>(resolve=>signal.addEventListener('abort',()=>{watchers.delete(update);resolve();},{once:true}));}
  });
  return{client,session,ballots,plans,get routeCalls(){return routeCalls;},setRouteMode:(value:typeof routeMode)=>{routeMode=value;},get voteToken(){return voteToken;},get planToken(){return planToken;},setMode:(value:typeof mode)=>{mode=value;},offline:()=>{offline=!offline;notify();return offline;},availabilityChange:async()=>{await client(1).call(`/threads/${demoThreadId}/messages`,'POST',{submissionId:newRecordId(),text:'I may only be free after 8 PM; the exact Friday is still unknown.'});},subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};}};
}
