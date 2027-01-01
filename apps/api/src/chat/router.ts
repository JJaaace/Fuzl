import { Router, json } from 'express';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { accountPreferenceChangeSchema } from '@fuzl/planning';
import { ROUTE_TTL_MS, personalRouteInputSchema, routeSharingSchema, routeClearSchema, encodedImage,chatRouteInputSchema,chatVenueIdSchema,chatCreateSchema,chatRenameSchema,chatInviteInput,chatJoinSchema,chatSendSchema,chatRequestInput,chatApplySchema,chatMappingSchema,chatOwnFactSchema,chatRemovePlanSchema,guestTokenSchema,recordId } from '@fuzl/planning';
import type { ChatActor } from '@fuzl/planning';
import { verifyOrganizer } from '../accounts/auth.js';
import type { VerifyOrganizer } from '../accounts/auth.js';
import { database } from '../accounts/database.js';
import { changeAccountPreferences, readAccountPreferences } from '../accounts/preferences.js';
import { ExtractionError } from '../extraction/errors.js';
import { ensureAIConfigured } from '../extraction/configuration.js';
import { ChatStore } from './store.js';
import { ChatPlanner } from './planning.js';
import { chatVenueProvider } from './venues.js';
import type { ChatVenueProvider } from './venues.js';
import type { ChatExtractor } from './planning.js';
export interface ChatOptions {store?:()=>ChatStore;verify?:VerifyOrganizer;extract?:ChatExtractor;checkAI?:typeof ensureAIConfigured;venues?:ChatVenueProvider;now?:()=>number;streamIntervalMs?:number;streamDurationMs?:number}
export function chatRouter(options:ChatOptions={}){
  const router=Router();let stored:ChatStore|undefined,planner:ChatPlanner|undefined,streams=0;
  const store=()=>stored??=(options.store?.()??new ChatStore(database(),options.now));
  const planning=()=>planner??=new ChatPlanner(store(),options.extract,options.checkAI,options.now,undefined,options.venues);
  const buckets=new Map<string,{at:number;reads:number;writes:number}>();
  const parse=<T>(schema:{parse(v:unknown):T},value:unknown):T=>{try{return schema.parse(value);}catch{throw new ExtractionError(400,'chat_input','Check the conversation fields and version. Your draft was kept.');}};
  router.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',Vary:'Authorization, X-Chat-Credential, X-Chat-Invite'});
    const origin=req.get('origin'),allowed=process.env.APP_ORIGIN?[process.env.APP_ORIGIN]:['http://127.0.0.1:5173','http://localhost:5173'];
    if(origin&&!allowed.includes(origin))throw new ExtractionError(403,'origin_rejected','Open the configured Fuzl website for real conversations. This preview cannot access private groups.');
    const now=Date.now();for(const [key,value] of buckets)if(now-value.at>=60000)buckets.delete(key);
    const key=req.ip??'local',bucket=buckets.get(key)??{at:now,reads:0,writes:0};if(!buckets.has(key)&&buckets.size>=1000)throw new ExtractionError(429,'chat_busy','Conversation service is busy. Retry deliberately later.');buckets.set(key,bucket);
    if(req.method==='GET'){if(++bucket.reads>240)throw new ExtractionError(429,'chat_rate_limit','Pause before refreshing the conversation again.');}else if(++bucket.writes>40)throw new ExtractionError(429,'chat_rate_limit','Too many conversation changes. Wait a minute before retrying.');
    if(['POST','PUT','PATCH'].includes(req.method)&&!req.is('application/json'))throw new ExtractionError(415,'json_required','Send conversation changes as JSON.');next();
  },(req,res,next)=>{
    const mediaWrite=req.method==='POST'&&/^\/threads\/[^/]+\/messages$/.test(req.path)||
      req.method==='PUT'&&req.path==='/profile';
    json({limit:mediaWrite?'3mb':'128kb',inflate:false})(req,res,next);
  });
  async function actor(req:Request):Promise<ChatActor>{
    const guest=req.get('x-chat-credential'),authorization=req.get('authorization');
    if(guest){if(authorization)throw new ExtractionError(400,'chat_identity','Choose one conversation identity.');return{credential:parse(guestTokenSchema,guest)};}
    const token=/^Bearer ([A-Za-z0-9._~-]{20,8192})$/.exec(authorization??'')?.[1];if(!token)throw new ExtractionError(401,'chat_identity','Sign in or join this conversation with its dedicated browser credential.');return{subject:await(options.verify??verifyOrganizer)(token)};
  }
  const id=(req:Request)=>parse(recordId,req.params.id);
  const invite=(req:Request)=>parse(guestTokenSchema,req.get('x-chat-invite'));
  async function profileSubject(req:Request){
    const identity=await actor(req);
    if(!identity.subject)throw new ExtractionError(401,'chat_account_required','Sign in to edit your profile.');
    return identity.subject;
  }
  function picture(res:Response,data:Uint8Array){
    res.type('image/webp').send(Buffer.from(data));
  }
  router.get('/profile',async(req,res)=>res.json(await store().profile(await profileSubject(req))));
  router.get('/profile/preferences', async (req, res) => {
    const subject = await profileSubject(req);
    res.json(await readAccountPreferences(store().db, subject));
  });
  router.put('/profile/preferences', async (req, res) => {
    const subject = await profileSubject(req);
    const change = accountPreferenceChangeSchema.safeParse(req.body);
    if (!change.success) throw new ExtractionError(400, 'account_preferences_input', 'Check your preference values before saving.');
    const account = store();
    res.json(await changeAccountPreferences(account.db, subject, change.data, account.now()));
  });
  router.put('/profile',async(req,res)=>{
    const subject=await profileSubject(req);
    const input=parse(z.strictObject({name:z.string().trim().min(1).max(60),image:encodedImage.nullable().optional()}),req.body);
    res.json(await store().saveProfile(subject,input.name,input.image));
  });
  router.get('/profile/picture',async(req,res)=>{
    const subject=await profileSubject(req);
    const profile=await store().db.chatProfile.findUnique({where:{authSubject:subject},select:{picture:true}});
    if(!profile?.picture)throw new ExtractionError(404,'chat_avatar_missing','No profile picture.');
    picture(res,profile.picture);
  });
  router.get('/threads/:id/attachments/:attachmentId',async(req,res)=>{
    const item=await store().attachment(await actor(req),id(req),parse(recordId,req.params.attachmentId));
    picture(res,item.data);
  });
  router.get('/threads/:id/members/:memberId/avatar/:avatarId',async(req,res)=>{
    picture(res,await store().avatar(await actor(req),id(req),parse(recordId,req.params.memberId),parse(recordId,req.params.avatarId)));
  });
  router.get('/threads',async(req,res)=>{const a=await actor(req);if(!a.subject)throw new ExtractionError(401,'chat_account','Sign in to list account conversations.');res.json(await store().list(a.subject));});
  router.post('/threads',async(req,res)=>{const a=await actor(req);if(!a.subject)throw new ExtractionError(401,'chat_account','Only a signed-in organizer can create an outing thread.');const threadId=await store().create(a.subject,parse(chatCreateSchema,req.body));res.status(201).json(await store().thread(a,threadId));});
  router.get('/invite',async(req,res)=>{
    const identity=req.get('authorization')?await actor(req):null;
    res.json(await store().invitePreview(invite(req),identity?.subject));
  });
  router.post('/join',async(req,res)=>{const a=req.get('authorization')?await actor(req):null;res.json(await store().join(invite(req),a?.subject??null,parse(chatJoinSchema,req.body)));});
  router.get('/threads/:id',async(req,res)=>res.json(await store().thread(await actor(req),id(req))));
  router.put('/threads/:id',async(req,res)=>{const input=parse(chatRenameSchema,req.body);await store().rename(await actor(req),id(req),input.title,input.version);res.json({ok:true});});
  router.get('/threads/:id/invites',async(req,res)=>res.json(await store().invitations(await actor(req),id(req))));
  router.post('/threads/:id/invites',async(req,res)=>res.json(await store().invite(await actor(req),id(req),parse(chatInviteInput,req.body))));
  router.delete('/threads/:id/invites/:inviteId',async(req,res)=>{await store().revoke(await actor(req),id(req),parse(recordId,req.params.inviteId));res.json({ok:true});});
  router.delete('/threads/:id/members/:memberId',async(req,res)=>{await store().remove(await actor(req),id(req),parse(recordId,req.params.memberId));res.json({ok:true});});
  router.put('/threads/:id/members/:memberId',async(req,res)=>{const input=parse(chatMappingSchema,req.body);await store().mapMember(await actor(req),id(req),parse(recordId,req.params.memberId),input.planningParticipantId,input.contentVersion);res.json({ok:true});});
  router.get('/threads/:id/messages',async(req,res)=>{const before=req.query.before===undefined?undefined:parse(z.coerce.number().int().positive(),req.query.before),changesAfter=req.query.changesAfter===undefined?undefined:parse(z.coerce.number().int().nonnegative(),req.query.changesAfter);res.json(await store().page(await actor(req),id(req),{before,changesAfter}));});
  router.get('/threads/:id/messages/:messageId',async(req,res)=>res.json(await store().message(await actor(req),id(req),parse(recordId,req.params.messageId))));
  router.post('/threads/:id/messages',async(req,res)=>res.status(201).json(await store().send(await actor(req),id(req),parse(chatSendSchema,req.body))));
  router.delete('/threads/:id/messages/:messageId',async(req,res)=>{await store().deleteMessage(await actor(req),id(req),parse(recordId,req.params.messageId));res.json({ok:true});});
  router.put('/threads/:id/me/facts',async(req,res)=>res.json(await store().saveOwnFact(await actor(req),id(req),parse(chatOwnFactSchema,req.body))));
  router.post('/threads/:id/review',async(req,res)=>res.json(await store().prepareReview(await actor(req),id(req),parse(z.strictObject({contentVersion:z.number().int().nonnegative(),sharedVersion:z.number().int().nonnegative()}),req.body))));
  router.post('/threads/:id/requests',async(req,res)=>{
    const a=await actor(req),threadId=id(req),input=parse(chatRequestInput,req.body);if(process.env.NODE_ENV==='production'&&(input.kind==='plan'||input.imageId)&&!a.subject)throw new ExtractionError(401,'chat_account_required','Sign in to request AI planning.');const controller=new AbortController();const close=()=>{if(!res.writableEnded)controller.abort();};res.once('close',close);
    try{res.json(await planning().run(a,threadId,input,controller.signal));}finally{res.off('close',close);}
  });
  router.get('/threads/:id/requests/:requestId/venues', async (req, res) => {
    res.json(await store().venueVotes(await actor(req), id(req), parse(recordId, req.params.requestId)));
  });
  router.put('/threads/:id/requests/:requestId/vote', async (req, res) => {
    const input = parse(z.strictObject({ optionId: chatVenueIdSchema }), req.body);
    res.json(await store().voteVenue(await actor(req), id(req), parse(recordId, req.params.requestId), input.optionId));
  });
  router.post('/threads/:id/requests/:requestId/routes', async (req, res) => {
    const who = await actor(req), threadId = id(req), requestId = parse(recordId, req.params.requestId);
    if(req.body&&typeof req.body==='object'&&'origin' in req.body){
      const input=parse(personalRouteInputSchema,req.body);req.body=undefined;
      const work=await store().preparePersonalRoutes(who,threadId,requestId,input);
      if(!work){res.json(await store().venueVotes(who,threadId,requestId));return;}
      const controller=new AbortController(),close=()=>{if(!res.writableEnded)controller.abort();};
      res.once('close',close);
      try{
        const provider=options.venues??chatVenueProvider();
        if(!provider.personalRoutes)throw new ExtractionError(503,'route_unconfigured','Personal routing is unavailable. Your plan is unchanged.');
        const calculated=await provider.personalRoutes(input.origin,work.targets,AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),input.mode,input.resolutionId);
        if(calculated.kind==='choose-origin'){
          await store().finishPersonalRoutes(who,threadId,requestId,work.id,undefined,true);
          res.json({kind:'choose-origin',id:work.id,choices:calculated.choices});return;
        }
        const now=(options.now??Date.now)();
        res.json(await store().finishPersonalRoutes(who,threadId,requestId,work.id,{
          id:work.id,mode:input.mode,originKind:input.origin.kind,approximate:calculated.approximate,
          ...(input.origin.kind==='location'?{accuracy:input.origin.accuracy}:{}),
          checkedAt:new Date(now).toISOString(),expiresAt:new Date(now+ROUTE_TTL_MS).toISOString(),
          minutes:Object.fromEntries(work.targets.map(({id},i)=>[id,calculated.values[i]?.minutes??null])),
          meters:Object.fromEntries(work.targets.map(({id},i)=>[id,calculated.values[i]?.meters??null])),
        }));
      }catch(error){
        try{await store().finishPersonalRoutes(who,threadId,requestId,work.id);}catch{/* A newer attempt or revoked membership wins. */}
        throw error;
      }finally{res.off('close',close);}
      return;
    }
    const input = parse(chatRouteInputSchema, req.body);
    req.body = undefined;
    const {time, targets} = await store().prepareVenueRoutes(who, threadId, requestId);
    const controller = new AbortController();
    const close = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', close);
    try {
      const values = await (options.venues ?? chatVenueProvider()).driveTimes(input.zip, targets, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), input.mode);
      if (controller.signal.aborted) return;
      res.json(await store().saveVenueRoutes(who, threadId, requestId, time, Object.fromEntries(targets.map(({id}, i) => [id, values[i] ?? null])), input.shareMinutes, input.mode));
    } finally { res.off('close', close); }
  });
  router.put('/threads/:id/requests/:requestId/routes/sharing',async(req,res)=>{
    const input=parse(routeSharingSchema,req.body);req.body=undefined;
    res.json(await store().changePersonalRoute(await actor(req),id(req),parse(recordId,req.params.requestId),input.id,input.shared));
  });
  router.delete('/threads/:id/requests/:requestId/routes',async(req,res)=>{
    const input=parse(routeClearSchema,req.body);req.body=undefined;
    res.json(await store().changePersonalRoute(await actor(req),id(req),parse(recordId,req.params.requestId),input.id));
  });
  router.get('/threads/:id/requests/:requestId',async(req,res)=>res.json(await store().receipt(await actor(req),id(req),parse(recordId,req.params.requestId))));
  router.post('/threads/:id/requests/:requestId/cancel',async(req,res)=>{await planning().cancel(await actor(req),id(req),parse(recordId,req.params.requestId));res.json({ok:true});});
  router.post('/threads/:id/requests/:requestId/apply',async(req,res)=>res.json(await store().apply(await actor(req),id(req),parse(recordId,req.params.requestId),parse(chatApplySchema,req.body))));
  router.post('/threads/:id/plan/remove',async(req,res)=>res.json(await store().removePlan(await actor(req),id(req),parse(chatRemovePlanSchema,req.body))));
  router.get('/threads/:id/version',async(req,res)=>res.json({version:await store().version(await actor(req),id(req))}));
  router.get('/threads/:id/events',async(req,res)=>{
    const a=await actor(req),threadId=id(req);let version=await store().version(a,threadId),closed=false,checking=false;
    if(streams>=40)throw new ExtractionError(429,'chat_stream_limit','Too many live views. Close an extra tab and reconnect deliberately.');streams++;
    res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});res.flushHeaders();res.write(`event: sync\nid: ${version}\ndata: ${JSON.stringify({version})}\n\n`);
    const tick=async()=>{if(checking||closed)return;checking=true;try{const next=await store().version(a,threadId);if(closed)return;if(next!==version){version=next;if(!res.write(`event: sync\nid: ${version}\ndata: ${JSON.stringify({version})}\n\n`))cleanup();}else res.write(': keepalive\n\n');}catch{if(!closed)res.write('event: revoked\ndata: {"code":"chat_access_unavailable"}\n\n');cleanup();}finally{checking=false;}};
    const interval=setInterval(()=>void tick(),options.streamIntervalMs??1000),end=setTimeout(()=>cleanup(),options.streamDurationMs??15000);
    function cleanup(){if(closed)return;closed=true;streams--;clearInterval(interval);clearTimeout(end);res.end();}
    res.once('close',cleanup);
  });
  router.use((error:unknown,req:Request,_res:unknown,next:(e:unknown)=>void)=>{req.body=undefined;if(error instanceof ExtractionError)return next(error);next(new ExtractionError(503,'chat_unavailable','Conversation storage or response verification is unavailable. Your draft was kept; check migrations and reconnect deliberately.'));});
  return router;
}
