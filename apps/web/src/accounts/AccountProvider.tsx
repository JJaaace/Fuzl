import {clearRenderFailures} from '../ui/RenderBoundary';
import { clearChatCredentials } from '../chat/client';
import { untilAborted } from './deadline';
import { AccountIdentity } from './api';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import type { LinkResult, MagicLinkCallback } from './magicLink';
interface Account { appOrigin: string; session: Session | null; client: SupabaseClient | null; loading: boolean; privacyEpoch: number; emailAvailable?: boolean; error: string; reload: () => void; logout: () => Promise<void> }
const Context = createContext<Account>({ appOrigin: '', session: null, client: null, loading: true, privacyEpoch: 0, error: '', reload: () => {}, logout: async () => {} });
const storageKey = 'fuzl-organizer-auth';
export function AccountProvider({ children, magicLink = null, invitationReturn = false }: { children: ReactNode; magicLink?: MagicLinkCallback | null; invitationReturn?: boolean }) {
  const [linkMessage, setLinkMessage] = useState(magicLink ? 'Completing sign-in…' : '');
  const [privacyEpoch, setPrivacyEpoch] = useState(0);
  const identity = useRef(new AccountIdentity()), lastIdentityEpoch=useRef(0);
  const [session, setSession] = useState<Session | null>(null);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [appOrigin, setAppOrigin] = useState('');
  const [emailAvailable, setEmailAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const loggingOut = useRef(false);
  const linkHandled = useRef(false);
  function acceptSession(next: Session | null) {
    const nextId = next?.user.id ?? null;
    const previous=lastIdentityEpoch.current;
    const epoch=identity.current.accept(nextId);
    if(epoch!==previous){clearRenderFailures();try{clearChatCredentials();}catch{/* Private browser storage may be unavailable. */}}
    lastIdentityEpoch.current=epoch;setPrivacyEpoch(epoch); setSession(next);
  }
  useEffect(() => {
    const controller = new AbortController(); let subscription: { unsubscribe: () => void } | undefined; let auth: SupabaseClient | undefined;
    const initialization = new AbortController();
    const initializationSignal = AbortSignal.any([controller.signal, initialization.signal]);
    const timer = window.setTimeout(() => initialization.abort(new DOMException('Sign-in timed out', 'TimeoutError')), 12000);
    let stage = 'configuration';
    let generation = 0; let completingLink = Boolean(magicLink && !linkHandled.current);
    void (async () => {
      try {
        const response = await untilAborted(fetch('/api/account-config', { signal: initializationSignal, cache: 'no-store' }), initializationSignal);
        if (!response.ok) throw new Error();
        const configuration = await untilAborted(response.json(), initializationSignal);
        if (controller.signal.aborted) return;
        if (!configuration.configured) {
          setError('Saving is not configured yet. See docs/ACCOUNTS.md; the temporary workspace still works.');
          if (magicLink && !linkHandled.current) setLinkMessage('Sign-in could not complete because account configuration is missing. Configure the API, then request a fresh link.');
          return;
        }
        if (typeof configuration.url !== 'string' || typeof configuration.publishableKey !== 'string') throw new Error('Invalid account configuration');
        setEmailAvailable(configuration.emailAvailable === true || import.meta.env?.DEV === true);
        setAppOrigin(configuration.appOrigin ?? 'http://127.0.0.1:5173');
        const { createClient } = await untilAborted(import('@supabase/supabase-js'), initializationSignal);
        if (controller.signal.aborted) return;
        stage = 'session';
        auth = createClient(configuration.url, configuration.publishableKey, { auth: { storageKey, persistSession: true, autoRefreshToken: true, flowType: 'implicit', detectSessionInUrl: false, debug: false }, global: {
          fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000), ...(init?.signal ? [init.signal] : [])]) }),
        } });
        if (controller.signal.aborted) return;
        subscription = auth.auth.onAuthStateChange((event, next) => {
          generation += 1;
          if (!initializationSignal.aborted && !loggingOut.current && !completingLink) {
            if (event === 'SIGNED_OUT') setLinkMessage('');
            acceptSession(next);
          }
        }).data.subscription;
        loggingOut.current = false;
        let linkResult: LinkResult | null = null;
        if (magicLink && !linkHandled.current) {
          linkResult = await untilAborted(magicLink.complete(auth.auth), initializationSignal);
          if (controller.signal.aborted) return;
          linkHandled.current = true;
        }
        completingLink = false;
        const initial = generation;
        const { data, error: failure } = await untilAborted(auth.auth.getSession(), initializationSignal);
        if (controller.signal.aborted) return;
        setClient(auth);
        if (linkResult) setLinkMessage(linkResult.success && (failure || !data.session)
          ? 'The sign-in session is no longer available. Request a fresh link deliberately; keep your original workspace open.'
          : linkResult.success && invitationReturn ? 'Signed in. Review the invitation to join or open your chat.' : linkResult.message);
        if (failure) { setError('Sign-in could not be restored. Sign in again; temporary work remains available.'); return; }
        if (generation === initial && !loggingOut.current) acceptSession(data.session);
      } catch { if (!controller.signal.aborted) {
        subscription?.unsubscribe();
        void auth?.auth.dispose();
        setError(stage === 'configuration'
          ? 'Sign-in setup could not load. Check your connection and retry. Your draft is still here.'
          : 'Sign-in could not be restored. Retry the connection. Your draft is still here.');
        if (magicLink && !linkHandled.current) setLinkMessage('Sign-in could not complete. Check the API configuration and connectivity; no planning work was uploaded.');
      } }
      finally { window.clearTimeout(timer); if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => { window.clearTimeout(timer); controller.abort(); subscription?.unsubscribe(); void auth?.auth.dispose(); };
  }, [version, magicLink, invitationReturn]);
  function reload() { setLoading(true); setError(''); setClient(null); setVersion((value) => value + 1); }
  async function logout() {
    loggingOut.current = true; acceptSession(null); setError(''); setLinkMessage('');
    const departing = client; setClient(null);
    // Let the SDK perform local cleanup and refresh-session revocation.
    try {
      const result = await untilAborted(Promise.resolve(departing?.auth.signOut({ scope: 'local' })), AbortSignal.timeout(11000));
      if (result?.error) setError('Local sign-out completed, but provider revocation could not be confirmed.');
    } catch { setError('Local sign-out completed, but provider revocation could not be confirmed.'); }
    finally {
      try { for (const key of [storageKey, `${storageKey}-user`, `${storageKey}-code-verifier`]) localStorage.removeItem(key); } catch { /* No planning cache; storage may be blocked. */ }
      void departing?.auth.dispose(); setVersion((value) => value + 1);
    }
  }
  return <Context.Provider value={{ session, client, appOrigin, loading, privacyEpoch, emailAvailable, error, reload, logout }}>{linkMessage && <section className="account-card" role="status" aria-live="polite"><p>{linkMessage}</p></section>}{children}</Context.Provider>;
}
export const useAccount = () => useContext(Context);
