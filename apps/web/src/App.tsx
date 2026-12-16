import DevelopmentPreview, { workspacePreviewNames } from './ui/DevelopmentPreview';
import {PrimaryNavigation,useSiteNavigation} from './ui/SiteNavigation';
import RenderBoundary from './ui/RenderBoundary';
import HeroTrail from './planning/HeroTrail';
import { homepageCopy } from './planning/homepageCopy';
import { samplePlanFor } from './planning/samplePlans';
import { newRecordId, proposalKey } from '@fuzl/planning';
import { privateRequest } from './accounts/api';
import { WorkspaceEdits } from './accounts/api';
import { applyGuestAnswer, excerptProvenance, MAX_CONVERSATION_LENGTH, supportingSummary, proposalFactUsable } from '@fuzl/planning';
import type { SavedSession } from '@fuzl/planning';
import { useAccount } from './accounts/AccountProvider';
import AccountSignIn from './accounts/AccountSignIn';
import SaveSession from './accounts/SaveSession';
import { transcriptInputError } from '@fuzl/planning';
import type { TranscriptSnapshot } from '@fuzl/planning';
import ScreenshotPanel from './screenshots/ScreenshotPanel';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { examples } from './planning/examples';
import { blankFact, loadExample, sourceChanged, startManualReview, updateDraft } from './planning/model';
import type { ReviewState } from './planning/model';
import { activityHeading } from './planning/planPresentation';
import SummaryReview from './planning/SummaryReview';
import { ShortlistProvider } from './ballots/context';
import { DiscoveryProvider } from './planning/DiscoveryContext';
import SampleGallery, { sampleCards } from './planning/SampleGallery';
import AnalysisPanel from './planning/AnalysisPanel';
import Icon from './ui/Icon';
import Logo from './ui/Logo';
import ReplaceDraftDialog from './ui/ReplaceDraftDialog';
import ChatAccount from './chat/ChatAccount';
import DotField from './ui/DotField';
import { focusAndReveal, sectionEntrances } from './ui/presentation';
import type { WorkspaceStage } from './planning/navigation';
import { initialNavigation, navigateWorkspace } from './planning/navigation';
import type { NavigationAction } from './planning/navigation';

type OpenSession = React.RefObject<((saved: SavedSession, focusOuting?: boolean) => void) | null>;

export default function App({openSessionRef}: {openSessionRef?: OpenSession} = {}) {
  const preview = import.meta.env?.DEV ? new URLSearchParams(window.location.search).get('design') : null;
  return preview && workspacePreviewNames.has(preview) ? <DevelopmentPreview name={preview} /> : <Workspace openSessionRef={openSessionRef} />;
}

function Workspace({openSessionRef}: {openSessionRef?: OpenSession}) {
  const { session, logout, error: accountError } = useAccount();
  const [navigation, setNavigation] = useState(initialNavigation);
  function transition(action:NavigationAction){setNavigation(current=>navigateWorkspace({...current,stage:stageRef.current},action));}
  const { stage:storedStage, mode, transcriptReady, previewReady } = navigation;
  const site=useSiteNavigation();
  const openAccount=useRef<HTMLButtonElement|null>(null);
  const [loadedSession, setLoadedSession] = useState<SavedSession | null>(null);
  const workspaceEdits = useRef(new WorkspaceEdits());
  const [dirty, setDirty] = useState(false);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [planning, setPlanning] = useState<ReviewState>({ draft: '', review: null });
  const [sourceVersion, setSourceVersion] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptSnapshot | null>(null);
  const [summaryTranscript, setSummaryTranscript] = useState<TranscriptSnapshot | null>(null);
  const [screenshotIds, setScreenshotIds] = useState<string[]>([]);
  const [exampleId, setExampleId] = useState('straightforward');
  const [exampleDraft, setExampleDraft] = useState<string | null>(null);
  const [replaceExample, setReplaceExample] = useState<{id: string; entry: 'input' | 'gallery' | 'route'} | null>(null);
  const saveDialog = useRef<HTMLDialogElement>(null);
  const [reviewVersion, setReviewVersion] = useState(0);
  const [localHome,setLocalHome]=useState(true);
  const [initialArea,setInitialArea]=useState('');
  const loadedSample=useRef<string|null>(null);
  const home=site?site.destination==='home':localHome;
  const requestedStage=home?'conversation':site?.destination==='workspace'?site.stage:storedStage;
  const stage:WorkspaceStage=requestedStage==='understanding'&&!planning.review&&!previewReady||requestedStage==='transcript'&&!transcriptReady?'conversation':requestedStage;
  const stageRef=useRef(stage);useEffect(()=>{stageRef.current=stage;},[stage]);
  const scratchInput=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{if(stage==='scratch')scratchInput.current?.focus({preventScroll:true});},[stage]);
  const page = useRef<HTMLDivElement>(null);
  const revealFrame = useRef<number | null>(null);
  useEffect(() => () => { if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current); }, []);
  function afterStageRender(task: () => void) {
    if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current);
    revealFrame.current = requestAnimationFrame(() => { revealFrame.current = null; task(); });
  }
  const stageScroll = useRef<Partial<Record<WorkspaceStage, number>>>({});
  useEffect(() => page.current ? sectionEntrances(page.current) : undefined, []);
  function goStage(next: WorkspaceStage) {
    if (next === stage) return;
    stageScroll.current[stage] = window.scrollY;
    const order = ['conversation', 'transcript', 'understanding'];
    const back = order.indexOf(next) < order.indexOf(stage);
    setLocalHome(false);transition({ type: 'stage', stage: next });site?.navigate('workspace',next,false,loadedSample.current,loadedSession?.id);
    afterStageRender(() => {
      const heading = document.getElementById('intro-title');
      if (back) { heading?.focus({ preventScroll: true }); window.scrollTo({ top: stageScroll.current[next] ?? 0, behavior: 'instant' }); }
      else focusAndReveal(next === 'understanding' ? document.querySelector<HTMLElement>('.analysis-result:not([hidden]) h2') ?? document.getElementById('summary-title') ?? heading : heading);
    });
  }


  useEffect(() => {
    const pauseMotion = () => document.documentElement.toggleAttribute('data-motion-paused', document.hidden);
    pauseMotion(); document.addEventListener('visibilitychange', pauseMotion);
    return () => { document.removeEventListener('visibilitychange', pauseMotion); document.documentElement.removeAttribute('data-motion-paused'); };
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || planning.draft.trim() || screenshotIds.length || document.querySelector('.saved-library form:not(.idea-form), .ballot-organizer[data-ballot-dirty="true"], [data-plan-dirty="true"]')) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, planning.draft, screenshotIds.length]);
  const [outingTarget,setOutingTarget]=useState<string|null>(null);
  function openSaved(saved: SavedSession, focusOuting = false) {
    if ((workspaceEdits.current.hasWork() || planning.review || planning.draft.trim() || screenshotIds.length || dirty) && !window.confirm('Replace this workspace, including unapplied edits and temporary screenshots, with the saved session? Unsaved changes will be lost.')) return;
    workspaceEdits.current.change();
    setPlanning({ draft: '', review: { origin: saved.payload.origin, title: saved.title, sourceDraft: '', summary: saved.payload.summary } });
    setExampleDraft(null);setOutingTarget(focusOuting ? saved.id : null);setInitialArea('');loadedSample.current=null;
    setLoadedSession(saved); setTranscript(null); setSummaryTranscript(null); setScreenshotIds([]);
    setWorkspaceVersion((value) => value + 1); setReviewVersion((value) => value + 1); setSourceVersion((value) => value + 1);
    setDirty(false); setNavigation({ ...initialNavigation, stage: 'understanding' }); focusSummary(null,saved.id);
  }


  const compact = !home;
  const screenshotJourney = mode === 'screenshots' || !!transcript;
  const canNavigateStages = transcriptReady && screenshotJourney || !!planning.review || previewReady || stage !== 'conversation';
  const stages = screenshotJourney ? [['conversation', 'Conversation'], ['transcript', 'Transcript'], ['understanding', 'Plan']] as const : [['conversation', 'Conversation'], ['understanding', 'Plan']] as const;
  function focusSummary(sampleId:string|null=loadedSample.current,sessionId:string|null=loadedSession?.id??null) {
    setLocalHome(false);site?.navigate('workspace','understanding',false,sampleId,sessionId);
    stageScroll.current[stage] = window.scrollY;
    afterStageRender(() => {
      const heading = document.getElementById('summary-title');
      heading?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }
  const routeSession=useRef(false),openRouteSession=useRef(openSaved);
  useEffect(()=>{
    openRouteSession.current=openSaved;
    if(openSessionRef)openSessionRef.current=openSaved;
    return ()=>{if(openSessionRef)openSessionRef.current=null;};
  });
  useEffect(()=>{
    const selected=new URLSearchParams(window.location.search).get('session');if(!selected||!session?.access_token||routeSession.current||!/^[\da-f-]{36}$/i.test(selected))return;
    routeSession.current=true;let completed=false;const controller=new AbortController(),at=workspaceEdits.current.revision;
    void privateRequest<SavedSession>(session.access_token,`/sessions/${selected}`,controller.signal).then(saved=>{if(!controller.signal.aborted&&workspaceEdits.current.revision===at){openRouteSession.current(saved);completed=true;}}).catch(()=>{if(!controller.signal.aborted){routeSession.current=false;window.alert('This session could not be opened. Sign in with its organizer account and reopen it from Conversations → Manage groups. Your current work was kept.');}});
    return()=>{controller.abort();if(!completed)routeSession.current=false;};
  },[session?.access_token]);
  function applyExample(id: string, entry: 'input' | 'gallery' | 'route') {
    const example = examples.find(item => item.id === id);
    if (!example) return;
    const loaded = loadExample({ ...example, title: sampleCards.find(card => card.id === id)?.name ?? example.title });
    if (loaded.review) {
      loaded.review.proposal = samplePlanFor(id, loaded.review.summary);
      loaded.review.proposalSummaryKey = proposalKey(loaded.review.summary);
    }
    workspaceEdits.current.change();
    setDirty(false); setInitialArea(''); setLoadedSession(null); setTranscript(null); setSummaryTranscript(null); setScreenshotIds([]);
    setWorkspaceVersion(value => value + 1); setSourceVersion(value => value + 1); setReviewVersion(value => value + 1);
    document.querySelector<HTMLDetailsElement>('.composer-examples')?.removeAttribute('open');
    setLocalHome(false);
    if (entry === 'input') {
      loadedSample.current = null;
      setExampleDraft(id); setPlanning({ draft: loaded.draft, review: null }); setNavigation(initialNavigation);
      site?.navigate('workspace', 'conversation');
      afterStageRender(() => focusAndReveal(document.querySelector<HTMLElement>('.example-plan-action')));
    } else {
      loadedSample.current = id;
      setExampleDraft(id); setPlanning(loaded); setNavigation({ ...initialNavigation, stage: 'understanding' });
      if (entry === 'gallery') focusSummary(id, null);
    }
  }
  function openExample(id: string, entry: 'input' | 'gallery' | 'route' = 'gallery') {
    if (!examples.some(example => example.id === id)) return false;
    if (planning.review || planning.draft.trim() || screenshotIds.length || dirty) setReplaceExample({id, entry});
    else applyExample(id, entry);
    return true;
  }
  function showExamplePlan() {
    const example = examples.find(item => item.id === exampleDraft);
    if (!example || planning.draft !== example.conversation) return;
    if (loadedSample.current === example.id && planning.review) { transition({ type: 'stage', stage: 'understanding' }); focusSummary(); }
    else applyExample(example.id, 'gallery');
  }
  const openExampleRef = useRef(openExample), navigationRef = useRef(site);
  useEffect(() => { openExampleRef.current = openExample; navigationRef.current = site; });
  const routeSample = site?.sampleId;
  useEffect(() => {
    if (routeSample && routeSample !== loadedSample.current && !openExampleRef.current(routeSample, 'route')) {
      navigationRef.current?.navigate('workspace', 'conversation', true);
    }
  }, [routeSample]);
  function beginManual(form:HTMLFormElement){
    const fields=new FormData(form);
    const idea=String(fields.get('idea')??'').trim(),area=String(fields.get('area')??'').trim();
    if(!idea||!area)return;
    if(planning.review&&!window.confirm('Replace this summary and its unapplied edits? Your conversation draft will stay.'))return;
    const id=newRecordId();
    setPlanning(current=>{
      const next=startManualReview(current);
      return {...next,review:{...next.review!,title:idea,summary:{...next.review!.summary,
        facts:[{...blankFact('activity',id),kind:'activity',subject:{kind:'group'},description:idea}]}}};
    });
    loadedSample.current=null;setInitialArea(area);setLoadedSession(null);setSummaryTranscript(null);
    setReviewVersion(current=>current+1);transition({type:'summary-opened'});focusSummary(null,null);
  }
  function localHomeLink(event:React.MouseEvent<HTMLAnchorElement>){
    if(!site){event.preventDefault();setLocalHome(true);}
  }
  const currentSaved = planning.review && loadedSession;
  const preparedExample = exampleDraft !== null && examples.some(example => example.id === exampleDraft && example.conversation === planning.draft) && screenshotIds.length === 0;
  return (
    <div ref={page} className={`page ${compact ? 'is-working' : 'is-empty'}`}>
      <DotField active={site?.destination!=='conversations'} dimmed={stage !== 'conversation'} />
      <a className="skip-link" href="#workspace-main">Skip to main content</a>
      <header className="app-header">
        <a className="brand" href="/" aria-label="Fuzl Home" onClick={localHomeLink}><Logo playOnMount hoverReplay /><span className="wordmark">Fuzl</span></a>
        <PrimaryNavigation current={home?'home':'workspace'}/>
        {session ? <ChatAccount logout={() => {
          if ((planning.review || planning.draft || screenshotIds.length || dirty || document.querySelector('.saved-library form:not(.idea-form), .ballot-organizer[data-ballot-dirty="true"], [data-plan-dirty="true"]')) && !window.confirm('Sign out and clear this workspace, including unsaved private edits and temporary screenshots? Saved sessions remain on the server.')) return;
          void logout();
        }}/> : <AccountSignIn triggerRef={openAccount}/>}
      </header>
      {accountError && <p className="notice" role="status">{accountError}</p>}
      <main id="workspace-main" tabIndex={-1} onInput={event => {
        if ((event.target as HTMLElement).closest('.make-work, .discovery-preference')) return;
        workspaceEdits.current.change();
        // Track edits in the bubbling phase so a render cannot reset a
        // controlled field before React processes the native input event.
        setDirty(true);
      }} onClickCapture={(event) => {
        const target = event.target as HTMLElement;
        if (!target.closest('.make-work, .discovery-preference, [data-workspace-navigation]') && target.closest('.summary-panel, .draft-panel, .screenshot-panel, .analysis-panel')) { workspaceEdits.current.change(); setDirty(true); }
        const source = target.closest<HTMLAnchorElement>('a[href^="#screenshot-"]');
        if (source) {
          event.preventDefault(); transition({ type: 'mode', mode: 'screenshots' });
          const id = source.hash.slice(1);
          requestAnimationFrame(() => { const item = document.getElementById(id); item?.scrollIntoView({ block: 'center', behavior: 'instant' }); item?.focus({ preventScroll: true }); });
        }
      }}>
        {!home&&<a href="/" className="back-home" onClick={localHomeLink}>← Back to home</a>}
        <section className="scratch-intake surface" hidden={stage!=='scratch'} aria-labelledby="scratch-title">
          <h1 id="scratch-title" tabIndex={-1}>Start a plan from scratch</h1>
          <form onSubmit={event=>{event.preventDefault();beginManual(event.currentTarget);}}>
            <label className="field">Outing idea<input ref={scratchInput} name="idea" maxLength={100} required placeholder="Bowling with friends"/></label>
            <label className="field">Location<input name="area" maxLength={100} required placeholder="City, state or ZIP"/></label>
            <button className="primary">Continue to plan</button>
          </form>
        </section>
        <div className={`workspace-layout ${compact && stage === 'conversation' ? 'planner-input-layout' : ''}`} hidden={stage==='scratch'}>
        <section data-section-entry className="intro" aria-labelledby="intro-title">
          <h1 id="intro-title" className={!compact ? "hero-headline" : stage === 'understanding' ? 'sr-only' : undefined} tabIndex={-1}>{compact ? stage === 'understanding' ? 'Plan' : stage === 'transcript' ? 'Review transcript' : <>Bring the chat.<br/>{' '}Get a plan.</> : <><span className="headline-line">{homepageCopy.headline[0]}</span><span className="headline-line"><span className="hero-brand-gradient">{homepageCopy.brand}</span>{homepageCopy.ending}</span></>}</h1>
          {compact && stage === 'conversation' && <>
            <p className="planner-intro-note">Paste what everyone said, or upload screenshots.</p>
            <svg className="planner-chat-illustration" width="355" height="166" viewBox="0 0 355 166" aria-hidden="true">
              <path d="M2 155Q37 112 86 126t72-19q24-41 73-34t101-66" fill="none" stroke="#938047" strokeWidth="2"/>
              <path d="M76 125q-26 0-37-12 28-7 37 12m71-9q-21 9-37 0 17-12 37 0m93-43q-10-30 3-38 10 18-3 38m8-2q19-21 39-11-17 15-39 11" fill="#71663c"/>
              <g fill="#f1d6b1"><path d="M48 79a18 18 0 0 1 18-18h34a18 18 0 0 1 0 36H72l-18 9 3-12Q48 90 48 79Z"/><path fill="#f3a45d" d="M135 53a18 18 0 0 1 18-18h34a18 18 0 0 1 0 36h-28l-18 9 3-12q-9-4-9-15Z"/><path fill="#ffcb61" d="M228 26a18 18 0 0 1 18-18h34a18 18 0 0 1 0 36h-28l-18 9 3-12q-9-4-9-15Z"/></g>
              <g fill="#3c2818">{[71,83,95,158,170,182,251,263,275].map((x,i)=><circle key={x} cx={x} cy={79-26.5*Math.floor(i/3)} r="2.6"/>)}</g>
              <g fill="#ffc66a"><circle cx="49" cy="128" r="3"/><circle cx="162" cy="103" r="2.5"/><circle cx="332" cy="8" r="3.2"/></g>
            </svg>
          </>}
          {!compact && <><p className="hero-tagline">{homepageCopy.tagline}</p><HeroTrail onOpen={()=>openExample('straightforward')}/></>}
        </section>
        <div className="workspace-content">
        <div className="workspace-toolbar" hidden={home&&!previewReady||!canNavigateStages}><nav className="stage-nav" aria-label="Planning stages"><ol>
          {stages.map(([id, label], index) => <li key={id}><button aria-current={stage === id ? 'step' : undefined} disabled={id === 'transcript' ? !transcriptReady : id === 'understanding' ? !planning.review && !previewReady : false} onClick={() => goStage(id)}><span className="step-number">{index + 1}</span>{label}{id === 'understanding' && previewReady && <span className="new-dot" aria-label="New AI preview" />}</button></li>)}
        </ol></nav><span hidden={stage === 'conversation'} className={`work-state ${currentSaved && !dirty ? 'is-saved' : ''}`}><span className="state-dot" />{currentSaved ? dirty ? 'Unsaved summary changes' : `Saved summary · revision ${loadedSession.revision}` : 'Summary not saved'}</span></div>
        {planning.review && sourceChanged(planning) && <p className="source-warning" role="status">Source draft changed. This summary may no longer match. Review it or analyze again; original supporting quotes stay unchanged.</p>}
        <div className={`conversation-composer ${stage === 'conversation' ? 'is-input' : ''} ${!planning.draft.trim() && !screenshotIds.length ? 'is-pristine' : ''}`}>
        <div className="composer-topbar draft-heading" hidden={stage !== 'conversation'}>
        <div className="input-modes" role="group" aria-label="Conversation input mode">
          <button aria-pressed={mode === 'paste'} onClick={() => transition({ type: 'mode', mode: 'paste' })}><Icon name="chat" />Paste conversation</button>
          <button aria-pressed={mode === 'screenshots'} onClick={() => transition({ type: 'mode', mode: 'screenshots' })}><Icon name="image" />Upload screenshots</button>
        </div>
        <details className="sample-tools composer-examples" onKeyDown={(event) => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary><Icon name="spark" />Try an example<span className="muted"> · no AI request</span></summary><div className="sample-popover"><div className="sample-loader">
          <label className="field"><span>Sample example</span><select value={exampleId} onChange={(event) => setExampleId(event.target.value)}>{examples.map((example) => <option key={example.id} value={example.id}>{sampleCards.find(card => card.id === example.id)?.name ?? example.title}</option>)}</select></label>
          <button onClick={() => openExample(exampleId, 'input')}>Load sample</button></div></div></details>
        </div>
        <ScreenshotPanel key={`screenshots-${workspaceVersion}`} inputVisible={stage === 'conversation' && mode === 'screenshots'} reviewVisible={stage === 'transcript'} onReady={() => {transition({ type: 'transcript-ready' });setLocalHome(false);site?.navigate('workspace','transcript');}} onShowInput={() => {transition({ type: 'mode', mode: 'screenshots' });site?.navigate('workspace','conversation');}} onFilesChange={setScreenshotIds} onClear={() => { setTranscript(null); setSummaryTranscript(null); setSourceVersion((value) => value + 1); transition({ type: 'transcript-cleared' }); }} onTranscriptChange={(next) => {
          if (transcript?.id !== next.id || planning.draft !== transcript.draft) return;
          setSourceVersion((value) => value + 1); setTranscript(next); setPlanning((current) => updateDraft(current, next.draft));
        }} onUse={(next) => {
          if (planning.draft.trim() && planning.draft !== next.draft && !window.confirm('Replace your current conversation draft with this reviewed transcript? Your accepted summary stays and may no longer match.')) return false;
          setSourceVersion((value) => value + 1); setTranscript(next); setPlanning((current) => updateDraft(current, next.draft)); transition({ type: 'transcript-used' }); site?.navigate('workspace','conversation'); requestAnimationFrame(() => document.getElementById('draft')?.focus()); return true;
        }} />
        <section className="draft-panel" hidden={stage !== 'conversation' || mode !== 'paste'} aria-labelledby="draft-label">
          <div className="draft-heading"><label className="sr-only" id="draft-label" htmlFor="draft">Your conversation</label></div>
          {preparedExample&&<span className="badge example-input-label">Example chat</span>}
          <textarea id="draft" value={planning.draft} onChange={(event) => { setExampleDraft(null); setSourceVersion((value) => value + 1); setTranscript(null); setPlanning((current) => updateDraft(current, event.target.value)); }} aria-describedby="draft-note draft-count" aria-invalid={planning.draft.length > MAX_CONVERSATION_LENGTH || undefined} placeholder={homepageCopy.placeholder} />
          <div className="composer-foot"><p id="draft-note" className="composer-note"><span className="state-dot" />Draft not saved</p><p id="draft-count" className={`character-count ${planning.draft.length > MAX_CONVERSATION_LENGTH ? 'validation-error' : ''}`}>{planning.draft.length} / {MAX_CONVERSATION_LENGTH} characters</p><button className="quiet" disabled={!planning.draft} onClick={() => { setExampleDraft(null); setSourceVersion((value) => value + 1); setTranscript(null); setPlanning((current) => updateDraft(current, '')); }}>Clear draft</button></div>
          {transcript && <p className="note">Linked to your reviewed screenshot transcript. Message edits update this draft; typing here detaches screenshot traceability.</p>}
        </section>
        <AnalysisPanel standalone={compact} onSeeExample={preparedExample ? showExamplePlan : undefined} onExampleContextChange={() => setExampleDraft(null)} viewKey={(site?.destination??(home?'home':'workspace'))+':'+stage+':'+mode} makePlan key={`analysis-${workspaceVersion}`} onReviewSummary={!home&&planning.review ? () => { transition({ type: 'stage', stage: 'understanding' }); focusSummary(); } : undefined} showCharacterCount={false} controlsVisible={stage === 'conversation' && mode === 'paste'} previewVisible={stage === 'understanding' && previewReady} onPreview={(activation) => {transition(activation === 'open' ? { type: 'preview-opened' } : { type: 'preview-ready', activate: activation === 'auto' });if(activation==='open'||activation==='auto'&&stage==='conversation'&&mode==='paste'){setLocalHome(false);site?.navigate('workspace','understanding');}}} onPreviewCleared={() => transition({ type: 'preview-cleared' })} onDismiss={() => { transition({ type: 'preview-cleared' }); if (!planning.review) transition({ type: 'stage', stage: 'conversation' }); }} draft={planning.draft} sourceVersion={sourceVersion} draftIssue={transcript?.draft === planning.draft ? transcriptInputError(transcript.messages) : null} onAccept={(result, request) => {
          if (planning.draft !== request.conversation) return false;
          if (planning.review && !window.confirm('Replace the current summary, including unapplied edits, with unreviewed AI claims?')) return false;
          loadedSample.current=null;setInitialArea('');setLoadedSession(null); setSummaryTranscript(transcript?.draft === request.conversation ? structuredClone(transcript) : null);
          setPlanning((current) => current.draft === request.conversation ? { ...current, review: { origin: 'ai', title: (result.summary.facts.some(f=>f.kind==='activity'&&f.description?.trim()&&proposalFactUsable(f,result.summary))?activityHeading(result.summary.facts.find(f=>f.kind==='activity'&&f.description?.trim()&&proposalFactUsable(f,result.summary))):'Working plan').slice(0,100), sourceDraft: request.conversation, summary: result.summary, ...(result.proposal?{proposal:result.proposal,proposalSummaryKey:proposalKey(result.summary)}:{}) } } : current);
          setReviewVersion((current) => current + 1); transition({ type: 'summary-opened' }); focusSummary(null,null); return true;
        }} />
        </div>
        {home&&planning.review&&<button type="button" className="quiet" onClick={()=>focusSummary()}>Resume plan</button>}
        <div className="secondary-start" hidden={stage !== 'conversation'}>
          <button type="button" className="quiet" onClick={()=>{
            setLocalHome(false);transition({type:'stage',stage:'scratch'});site?.navigate('workspace','scratch');
          }}>{homepageCopy.scratch} <Icon name="arrow" /></button>
        </div>
        {planning.review && <section className="summary-panel" hidden={stage !== 'understanding' || previewReady} aria-labelledby="summary-title" key={`summary-${reviewVersion}`}>
          <div className="draft-heading"><div><div className="result-title-line"><h2 id="summary-title" tabIndex={-1}>{planning.review.title}</h2>{planning.review.origin === 'sample' && <span className="badge example-plan-badge">Example plan</span>}</div>{planning.review.origin === 'ai' && <p className="note">AI-extracted claims · review required</p>}{initialArea&&<p className="note">Search area · {initialArea}</p>}</div><details className="summary-options"><summary>Summary options</summary><button className="danger quiet" onClick={() => { if (window.confirm('Remove this summary, including unapplied edits? Your draft will stay.')) { setPlanning((current) => ({ ...current, review: null })); setLoadedSession(null); transition({ type: 'stage', stage: 'conversation' }); } }}>Remove summary</button></details></div>

          <ShortlistProvider><DiscoveryProvider initialArea={initialArea} summary={planning.review.summary} sessionId={loadedSession?.id}><RenderBoundary resetKey={reviewVersion} onBack={()=>goStage('conversation')}><SummaryReview planned={planning.review.proposal} proposalStale={planning.review.proposalSummaryKey!==undefined&&planning.review.proposalSummaryKey!==proposalKey(planning.review.summary)} active={stage === 'understanding' && !previewReady} sampleId={planning.review.origin==='sample'?examples.find(example=>example.conversation===planning.review!.summary.sources.map(source=>source.text).join('\n'))?.id:undefined} summary={planning.review.summary} sourceKind={planning.review.origin} transcript={summaryTranscript} provenance={loadedSession?.payload.provenance} availableScreenshots={screenshotIds} onChange={(summary) => setPlanning((current) => current.review ? { ...current, review: { ...current.review, summary } } : current)} proposal={{ saved: loadedSession ? { id: loadedSession.id, revision: loadedSession.revision } : undefined, token: session?.access_token, getEditRevision: () => workspaceEdits.current.revision }} saveAction={{ label: 'Save plan', onClick: () => saveDialog.current?.showModal() }} />
          <SaveSession dialogRef={saveDialog} onApplyAdjustment={(reply, revision, expected) => {
            if (!planning.review || revision !== workspaceEdits.current.revision || JSON.stringify(supportingSummary(planning.review.summary)) !== expected || document.querySelector('.summary-panel .fact-form')) return false;
            setPlanning(current => current.review ? { ...current, review: { ...current.review, summary: { ...reply.summary, sources: current.review.summary.sources } } } : current); workspaceEdits.current.change(); setDirty(true); return true;
          }} onApplyGuest={(value) => {
            if (value.editRevision !== workspaceEdits.current.revision || !planning.review) throw new Error('The workspace changed. Review it before applying this answer.');
            const summary = applyGuestAnswer(planning.review.summary,value.reply,value.questionId,value.participantId,value.resolveId,value.supersedes,value.mode);
            setPlanning(current => current.review ? { ...current, review: { ...current.review, summary } } : current); workspaceEdits.current.change(); setDirty(true);
          }} key={reviewVersion} focusOuting={site?.destination!=='conversations' && loadedSession?.id === outingTarget} getEditRevision={() => workspaceEdits.current.revision} loaded={loadedSession} input={{ title: planning.review.title.slice(0, 100), summaryVersion: 1, summary: supportingSummary(planning.review.summary), origin: planning.review.origin, provenance: loadedSession ? loadedSession.payload.provenance.filter((source) => planning.review!.summary.facts.some((fact) => fact.sourceIds.includes(source.sourceId))) : excerptProvenance(supportingSummary(planning.review.summary), summaryTranscript) }} onSignIn={()=>openAccount.current?.click()} onOpen={openSaved} onSaved={(saved, unchanged) => { setLoadedSession(saved); if (unchanged) {setDirty(false);setPlanning(current=>current.review?{...current,review:{...current.review,title:saved.title}}:current);} }} />

          </RenderBoundary></DiscoveryProvider></ShortlistProvider>
        </section>}
        </div></div>
        <div hidden={!home}><SampleGallery onOpen={openExample}/></div>

      </main>
      {replaceExample && <ReplaceDraftDialog example={sampleCards.find(card => card.id === replaceExample.id)?.name ?? 'Example chat'}
        onKeep={() => {
          if (replaceExample.entry === 'route') site?.navigate('workspace', planning.review ? 'understanding' : 'conversation', true, loadedSample.current, loadedSession?.id);
          setReplaceExample(null);
        }}
        onReplace={() => { applyExample(replaceExample.id, replaceExample.entry); setReplaceExample(null); }}/>}
    </div>
  );
}
