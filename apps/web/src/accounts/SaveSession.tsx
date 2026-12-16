import type { ApplyAdjustment } from '../adjustments/MakeThisWork';
import SessionDiscovery from '../ballots/SessionDiscovery';
import OrganizerGuests from '../guests/OrganizerGuests';
import type { ApplyReply } from '../guests/OrganizerGuests';
import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import Icon from '../ui/Icon';
import { sessionInputSchema } from '@fuzl/planning';
import type { SavedGroup, SavedSession, SessionInput } from '@fuzl/planning';
import { useAccount } from './AccountProvider';
import { privateRequest, RequestLifetime, SavedWorkError, validateLoadedSession } from './api';
import { Field } from '../planning/FactEditor';
export default function SaveSession({ dialogRef, input, loaded, onSaved, onOpen, onSignIn, getEditRevision = () => 0, onApplyGuest, onApplyAdjustment, focusOuting }: {
  dialogRef: RefObject<HTMLDialogElement | null>; focusOuting?: boolean; onApplyAdjustment?: ApplyAdjustment; onApplyGuest: (value: ApplyReply) => void; getEditRevision?: () => number; input: SessionInput; loaded: SavedSession | null; onSaved: (session: SavedSession, unchanged: boolean) => void;
  onOpen: (session: SavedSession) => void; onSignIn: () => void;
}) {
  const { session } = useAccount();
  const title = useId();
  return session ? <SignedInSave key={session.user.id} dialogRef={dialogRef} token={session.access_token} focusOuting={focusOuting} onApplyGuest={onApplyGuest} onApplyAdjustment={onApplyAdjustment} getEditRevision={getEditRevision} input={input} loaded={loaded} onSaved={onSaved} onOpen={onOpen}/>
    : <dialog ref={dialogRef} className="fuzl-dialog save-session" aria-labelledby={title}><div className="dialog-body">
      <button type="button" className="quiet dialog-close" aria-label="Close save options" onClick={() => dialogRef.current?.close()}><Icon name="close"/></button>
      <h2 id={title}>Save plan</h2><p>Save the summary and supporting excerpts to a group. The full chat and screenshots stay temporary.</p>
      <div className="dialog-actions"><button type="button" className="quiet" onClick={() => dialogRef.current?.close()}>Cancel</button>
        <button className="primary" onClick={() => { dialogRef.current?.close(); onSignIn(); }}>Sign in to save plan</button></div>
    </div></dialog>;
}
function SignedInSave({ dialogRef, token, input, loaded, onSaved, onOpen, getEditRevision, onApplyGuest, onApplyAdjustment, focusOuting }: {
  dialogRef: RefObject<HTMLDialogElement | null>; focusOuting?: boolean; onApplyAdjustment?: ApplyAdjustment;
  onApplyGuest: (value: ApplyReply) => void; token: string; getEditRevision: () => number; input: SessionInput; loaded: SavedSession | null; onSaved: (session: SavedSession, unchanged: boolean) => void; onOpen: (session: SavedSession) => void;
}) {
  const [title, setTitle] = useState(loaded?.title ?? input.title); const [groupId, setGroupId] = useState(loaded?.groupId ?? '');
  const [groups, setGroups] = useState<SavedGroup[]>([]); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [version, setVersion] = useState(0);
  const [groupState, setGroupState] = useState<'loading'|'ready'|'failed'>('loading');
  const [savedNote, setSavedNote] = useState('');
  const saving = useRef(false);
  const heading = useId();
  const lifetime = useRef(new RequestLifetime()); const latest = useRef(input);
  useEffect(() => { latest.current = input; }, [input]);
  useEffect(() => { const active = new RequestLifetime(); lifetime.current = active; return () => active.dispose(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    void privateRequest<SavedGroup[]>(token, '/groups', controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setGroups(data); setGroupState('ready');
      setGroupId(current => data.some(group => group.id === current) ? current : data.length === 1 ? data[0].id : '');
    }).catch(() => { if (!controller.signal.aborted) setGroupState('failed'); });
    return () => controller.abort();
  }, [token, version]);
  function loadGroups() { setGroupState('loading'); setVersion(value => value + 1); }
  async function save(copy = false) {
    if (saving.current || !groupId || groupState !== 'ready') return;
    if (document.querySelector('.summary-panel .fact-form')) { setMessage('Apply or cancel open fact/question edits before saving. Your edits were kept.'); return; }
    const payload = { ...input, title }; const parsed = sessionInputSchema.safeParse(payload);
    if (!parsed.success) { setMessage('Check the session title, applied fields and source references before saving.'); return; }
    const active = lifetime.current; const snapshot = JSON.stringify(input); const editRevision = getEditRevision(); saving.current = true; setBusy(true); setMessage('Saving…');
    try {
      const updating = loaded && !copy;
      const result = validateLoadedSession(await privateRequest<SavedSession>(token, updating ? `/sessions/${loaded.id}` : `/groups/${groupId}/sessions`, active.signal,
        updating ? 'PUT' : 'POST', updating ? { payload: parsed.data, groupId, revision: loaded.revision } : parsed.data));
      if (active.signal.aborted) return;
      const unchanged = getEditRevision() === editRevision && JSON.stringify(latest.current) === snapshot && !document.querySelector('.summary-panel .fact-form');
      onSaved(result, unchanged); setConflict(false);
      setSavedNote(unchanged ? 'Plan saved.' : 'Plan saved. Newer edits are still unsaved.');
      setMessage(''); dialogRef.current?.close();
    } catch (error) {
      if (active.signal.aborted) return;
      setConflict(error instanceof SavedWorkError && error.status === 409);
      setMessage(error instanceof Error ? error.message : 'Save failed. Your edits were kept. Retry deliberately.');
    } finally { if (!active.signal.aborted) { saving.current = false; setBusy(false); } }
  }
  return <>
    <dialog ref={dialogRef} className="fuzl-dialog save-session" aria-labelledby={heading}
      onToggle={event => { if (event.currentTarget.open) loadGroups(); }}
      onCancel={event => { if (saving.current) event.preventDefault(); }}
      onClose={() => setMessage('')}>
      <form className="dialog-body" onSubmit={event => { event.preventDefault(); void save(); }}>
        <button type="button" className="quiet dialog-close" disabled={busy} aria-label="Close save options" onClick={() => dialogRef.current?.close()}><Icon name="close"/></button>
        <h2 id={heading}>Save plan</h2>
        <p className="note">Saves the applied summary and supporting excerpts. The full chat and screenshots stay temporary.</p>
        <Field label="Session title" value={title} maxLength={100} disabled={busy} onChange={event => setTitle(event.target.value)}/>
        <label className="field">Save under group<select value={groupId} disabled={busy || groupState !== 'ready'} onChange={event => setGroupId(event.target.value)}>
          <option value="">Choose a group</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>
        {groupState === 'loading' && <p role="status">Loading your groups…</p>}
        {groupState === 'failed' && <p role="alert">Couldn’t load your groups. <button type="button" onClick={loadGroups}>Retry</button></p>}
        {groupState === 'ready' && !groups.length && <p>Create a group under <a href="/chat" onClick={() => dialogRef.current?.close()}>Conversations</a> → Manage groups.</p>}
        {groupState === 'ready' && groups.length > 0 && !groupId && <p className="note">Choose a group to save this plan.</p>}
        {loaded && <button type="button" className="quiet" disabled={busy || !groupId || !title.trim() || groupState !== 'ready'} onClick={() => void save(true)}>Save as new session</button>}
        {conflict && loaded && <button type="button" disabled={busy} onClick={() => {
          const active = lifetime.current;
          void privateRequest<SavedSession>(token, `/sessions/${loaded.id}`, active.signal).then(result => {
            if (!active.signal.aborted) onOpen(validateLoadedSession(result));
          }).catch(() => { if (!active.signal.aborted) setMessage('Could not reopen the latest version. Your edits were kept.'); });
        }}>Open latest version</button>}
        {message && <p role="status">{message}</p>}
        <div className="dialog-actions"><button type="button" className="quiet" disabled={busy} onClick={() => dialogRef.current?.close()}>Cancel</button>
          <button className="primary" disabled={busy || groupState !== 'ready' || !groupId || !title.trim()}>{busy ? 'Saving…' : 'Save plan'}</button></div>
      </form>
    </dialog>
    <p role="status" className="save-status">{savedNote}</p>
    <section className="saved-plan-tools" hidden={!loaded}>
    {loaded ? <OrganizerGuests key={loaded.id} token={token} loaded={loaded} summary={input.summary} getEditRevision={getEditRevision} onApply={onApplyGuest} /> : null}
    {loaded && <details className="session-discovery"><summary>Explore places, events &amp; sharing</summary><SessionDiscovery key={loaded.id + "-" + loaded.groupId + "-places"} token={token} loaded={loaded} summary={input.summary} getEditRevision={getEditRevision} focusOuting={focusOuting} onApplyAdjustment={onApplyAdjustment} /></details>}
    {loaded && <p className="note">Saved revision {loaded.revision} · Last saved {new Date(loaded.updatedAt).toLocaleString()}</p>}
  </section></>;
}
