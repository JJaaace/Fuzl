import type { SupabaseClient } from '@supabase/supabase-js';
import { untilAborted } from './deadline';
import { localAppUrl } from './magicLink';
import { chatInvitationSlot } from '../chat/entry';

const returnSlot = 'fuzl-auth-return';
export function authOriginAllowed(origin: string) {
  try { const url = new URL(origin); return url.origin === origin && (origin === localAppUrl || url.protocol === 'https:'); } catch { return false; }
}
export function safeAuthDestination(href: string) {
  const url = new URL(href, localAppUrl);
  if (url.pathname === '/chat') {
    const query = new URLSearchParams();
    for (const key of ['thread', 'group', 'session']) {
      const value = url.searchParams.get(key);
      if (value && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) query.set(key, value);
    }
    return '/chat' + (query.size ? `?${query}` : '');
  }
  return '/chat';
}
export function takeAuthDestination(storage: Pick<Storage, 'getItem' | 'removeItem'>, now = Date.now()) {
  try {
    const raw = storage.getItem(returnSlot); storage.removeItem(returnSlot);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (typeof value.path !== 'string' || typeof value.at !== 'number' || now < value.at || now - value.at > 15 * 60_000 || (safeAuthDestination(value.path) !== value.path && value.path !== '/?view=groups')) return null;
    return safeAuthDestination(value.path);
  } catch { return null; }
}
async function googleUrl(auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>, origin: string) {
  const { data, error } = await untilAborted(auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${origin}/auth/callback`, scopes: 'openid email profile', queryParams: { prompt: 'select_account' }, skipBrowserRedirect: true } }), AbortSignal.timeout(9000));
  if (error || !data.url) throw new Error('OAuth unavailable');
  return data.url;
}

// Invitation sign-in stays in the same tab so mobile Safari can restore its
// sessionStorage without a popup, opener or browser-to-browser handoff.
export async function requestGoogleInvitationSignIn(auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>, origin: string, configuredOrigin: string, invitation: string, storage: Pick<Storage, 'getItem' | 'setItem'>, navigate: (url: string) => void) {
  if (!authOriginAllowed(origin) || origin !== configuredOrigin) return 'Open this invitation at the configured Fuzl address.';
  try {
    storage.setItem(chatInvitationSlot, invitation);
    const destination = JSON.stringify({ path: '/chat', at: Date.now() });
    storage.setItem(returnSlot, destination);
    if (storage.getItem(chatInvitationSlot) !== invitation || storage.getItem(returnSlot) !== destination) throw new Error();
  } catch {
    return 'This browser can’t keep the invitation during sign-in. Open the original invite in a regular browser tab and try again.';
  }
  try { navigate(await googleUrl(auth, origin)); return ''; }
  catch { return 'Google sign-in couldn’t start. Your invitation is still open. Try again.'; }
}
// A new tab preserves the original tab's temporary imports and unsent messages.
// Only destination metadata and the existing invitation credential cross tabs;
// no conversation or draft is written to browser storage.
export async function requestGoogleSignIn(auth: Pick<SupabaseClient['auth'], 'signInWithOAuth'>, origin: string, configuredOrigin: string, href: string, popup: Window | null) {
  if (!popup) return 'Allow a sign-in tab for Fuzl, then try again. Your original draft was kept.';
  try {
    if (!authOriginAllowed(origin) || origin !== configuredOrigin) { popup.close(); return 'Open the configured Fuzl address before signing in. Your draft was kept.'; }
    popup.sessionStorage.setItem(returnSlot, JSON.stringify({ path: safeAuthDestination(href), at: Date.now() }));
    popup.opener = null;
    const url = await googleUrl(auth, origin);
    if (popup.closed) return 'The sign-in tab was closed. Continue with Google when you’re ready.';
    popup.location.replace(url);
    return '';
  } catch { popup.close(); return 'Google sign-in could not start. Check that Google is enabled in Supabase and retry deliberately. Your draft was kept.'; }
}
