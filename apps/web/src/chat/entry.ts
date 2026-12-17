import { captureGuestEntry } from '../guests/api';
export const chatInvitationSlot = 'fuzl-chat-invite';
export function hasChatInvitation(href: string) {
  const url = new URL(href);
  return url.pathname === '/chat' && new URLSearchParams(url.hash.slice(1)).has('invite');
}
export function captureChatEntry(href: string, replace: (path: string) => void, storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const url = new URL(href);
  // A thread/group/session URL is navigation, not an invitation credential.
  // Scrubbing it would lose the selected thread on refresh or OAuth return.
  if (url.pathname !== '/chat' || url.search && !url.hash) return null;
  const fragment=new URLSearchParams(url.hash.slice(1));
  const explicit=fragment.has('invite');
  if (explicit) url.search='';
  // A fragment can be added to an already open thread. The invitation takes
  // precedence over ordinary thread navigation, and its entire fragment is removed.
  let token:null|string=null;
  if (fragment.getAll('invite').length>1) replace('/chat');
  else token=captureGuestEntry(url.href, replace, storage, '/chat', chatInvitationSlot);
  if (!token && explicit) {
    try { storage.setItem(chatInvitationSlot, ''); } catch { /* May be blocked. */ }
  }
  return token;
}
