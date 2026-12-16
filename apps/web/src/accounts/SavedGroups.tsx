import GroupHistory from '../outings/GroupHistory';
import { useEffect, useRef, useState } from 'react';
import type { SavedGroup, SavedSession, SessionListItem } from '@fuzl/planning';
import { privateRequest, RequestLifetime, validateLoadedSession } from './api';
import { Field } from '../planning/FactEditor';

export default function SavedGroups({ token, active, groupId, onOpen, onConversation, onChange }: {
  token: string; active: boolean; groupId?: string; onOpen: (session: SavedSession, focusOuting?: boolean) => void;
  onConversation: (group: string, session?: string) => void; onChange: () => void;
}) {
  const [groups, setGroups] = useState<SavedGroup[]>([]); const [selection, setSelected] = useState<SavedGroup | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[]>([]); const [name, setName] = useState(''); const [aliases, setAliases] = useState('');
  const [editing, setEditing] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [version, setVersion] = useState(0);
  const library = useRef<HTMLElement>(null);
  const lifetime = useRef(new RequestLifetime());
  useEffect(() => { const active = new RequestLifetime(); lifetime.current = active; return () => active.dispose(); }, []);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void privateRequest<SavedGroup[]>(token, '/groups', controller.signal).then((data) => { if (!controller.signal.aborted) setGroups(data); }).catch((error) => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Could not load groups.'); });
    return () => controller.abort();
  }, [token, version, active]);
  async function act(work: (active: RequestLifetime) => Promise<void>) {
    if (busy) return; const active = lifetime.current; setBusy(true); setMessage('');
    try { await work(active); } catch (error) { if (!active.signal.aborted) setMessage(error instanceof Error ? error.message : 'Saved work failed. Retry deliberately.'); }
    finally { if (!active.signal.aborted) setBusy(false); }
  }
  const selected = selection ?? groups.find(group => group.id === groupId);
  const selectedId = selected?.id;
  useEffect(() => {
    if (!active || !selectedId) return;
    const controller = new AbortController();
    void privateRequest<SessionListItem[]>(token, `/groups/${selectedId}/sessions`, controller.signal).then((data) => {
      if (!controller.signal.aborted) { setSessions(data); setMessage(''); }
    }).catch((error) => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Could not open this group.'); });
    return () => controller.abort();
  }, [token, selectedId, version, active]);
  function select(group: SavedGroup) {
    if ((editing || library.current?.querySelector('.saved-ideas[data-plan-dirty="true"]')) && !window.confirm('Discard these unsaved group edits and open another group?')) return;
    setSelected(group); setSessions([]); setEditing(false); setVersion((value) => value + 1);
  }
  return <section ref={library} className="saved-library"><details className="library-details"><summary>How private groups work</summary><p>Groups belong only to your organizer account. Participant aliases are names, not authenticated members. Budgets and availability remain session-specific.</p></details>
    <div className={groupId?undefined:"library-layout"}>{!groupId&&<aside><button className="primary" disabled={busy} onClick={() => { if ((editing || library.current?.querySelector('.saved-ideas[data-plan-dirty="true"]')) && !window.confirm('Discard these unsaved group edits and create another group?')) return; setSelected(null); setEditing(true); setName(''); setAliases(''); }}>Create group</button>
      <ul>{groups.map((group) => <li key={group.id}><button disabled={busy} onClick={() => void select(group)} aria-pressed={selected?.id === group.id}>{group.name} ({group.sessionCount})</button></li>)}</ul></aside>}
      <div>{editing ? <form onSubmit={(event) => { event.preventDefault(); void act(async (active) => {
        const input = { name, aliases: aliases.split('\n').map((item) => item.trim()).filter(Boolean) };
        const group = await privateRequest<SavedGroup>(token, selected ? `/groups/${selected.id}` : '/groups', active.signal, selected ? 'PUT' : 'POST', selected ? { ...input, revision: selected.revision } : input);
        if (active.signal.aborted) return; setSelected(group); setSessions([]); setEditing(false); setVersion((value) => value + 1); onChange();
      }); }}><Field label="Group name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        <label className="field"><span>Participant aliases (one per line, up to 20)</span><textarea value={aliases} onChange={(event) => setAliases(event.target.value)} /></label>
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving group…' : 'Save group'}</button><button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div></form> : selected ? <>
        <h2>{selected.name}</h2><p className="note">Updated {new Date(selected.updatedAt).toLocaleString()} · Aliases: {selected.aliases.map((alias) => alias.name).join(', ') || 'None yet'}</p>
        <div className="actions"><button disabled={busy} onClick={() => { if (library.current?.querySelector('.saved-ideas[data-plan-dirty="true"]') && !window.confirm('Discard unsaved idea fields before editing the group?')) return; setName(selected.name); setAliases(selected.aliases.map((alias) => alias.name).join('\n')); setEditing(true); }}>Rename or edit saved members</button>
          <button className="danger quiet" disabled={busy} onClick={() => { if (!window.confirm(`Delete “${selected.name}” and ALL its saved sessions, conversations, messages, ideas, outings, aliases and source excerpts? This cannot be undone in Fuzl.`)) return; void act(async (active) => {
            await privateRequest(token, `/groups/${selected.id}`, active.signal, 'DELETE'); if (active.signal.aborted) return; setSelected(null); setGroups(rows=>rows.filter(row=>row.id!==selected.id)); setSessions([]); setVersion((value) => value + 1); onChange();
          }); }}>Delete group</button></div>
        <button onClick={()=>onConversation(selected.id)}>Start a new chat for this group</button><GroupHistory key={selected.id} token={token} groupId={selected.id} active={active} refreshKey={version} disabled={busy} onOpen={sessionId => act(async current => {
          const result = validateLoadedSession(await privateRequest<SavedSession>(token, `/sessions/${sessionId}`, current.signal)); if (!current.signal.aborted) onOpen(result, true);
        })}/>
        <h3>Saved planning sessions</h3>
        <ul className="session-list">{sessions.map((item) => <li key={item.id}><strong>{item.title}</strong><p className="note">Updated {new Date(item.updatedAt).toLocaleString()}</p>
          <div className="actions"><button disabled={busy} onClick={() => void act(async (active) => {
            const result = validateLoadedSession(await privateRequest<SavedSession>(token, `/sessions/${item.id}`, active.signal)); if (!active.signal.aborted) onOpen(result);
          })}>Open session</button><button type="button" onClick={()=>onConversation(item.groupId,item.id)}>Open or start its chat</button><button className="danger quiet" disabled={busy} onClick={() => { if (!window.confirm(`Delete “${item.title}”, including its saved summary and source excerpts?`)) return;
            void act(async (active) => { await privateRequest(token, `/sessions/${item.id}`, active.signal, 'DELETE'); if (!active.signal.aborted) { setSessions((current) => current.filter((entry) => entry.id !== item.id)); setVersion((value) => value + 1); onChange(); } });
          }}>Delete session</button></div></li>)}</ul>
      </> : <p>{groupId?'This saved group is unavailable.':'Create a group or choose one to see its saved sessions.'}</p>}</div></div><p role="status" aria-live="polite">{message}</p><button onClick={() => setVersion((value) => value + 1)}>Refresh groups</button>
  </section>;
}
