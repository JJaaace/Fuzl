import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { chatProfileSchema } from '@fuzl/planning';
import type { ChatProfile } from '@fuzl/planning';
import { useAccount } from './AccountProvider';
import { makeChatClient } from '../chat/client';
import type { ChatClient } from '../chat/client';

interface ProfileState {
  identity: string;
  name: string;
  googlePhoto?: string;
  saved: ChatProfile | null | undefined;
  client: ChatClient;
  error: boolean;
  retry: () => void;
  update: (value: ChatProfile) => void;
}

const ProfileContext = createContext<ProfileState | null>(null);
export const useChatProfile = () => useContext(ProfileContext);

// Keep the provider scoped to the verified identity. Session refreshes can
// change the token without clearing a profile saved by that same identity.
export default function ChatProfileProvider({ children }: { children: ReactNode }) {
  const { session } = useAccount();
  const metadata = session?.user.user_metadata;
  const name = [metadata?.full_name, metadata?.name].find(value => typeof value === 'string' && value.trim()) ?? '';
  let googlePhoto: string | undefined;
  if (session?.user.app_metadata?.provider === 'google') {
    try {
      const url = new URL(metadata?.avatar_url ?? metadata?.picture);
      if (url.protocol === 'https:' && url.hostname.endsWith('.googleusercontent.com') && !url.username && !url.password) googlePhoto = url.href;
    } catch { /* Missing or invalid metadata falls back to initials. */ }
  }
  return <Profile identity={session?.user.id} token={session?.access_token} name={name} googlePhoto={googlePhoto}>{children}</Profile>;
}

function Profile({ identity, token, name, googlePhoto, children }: {
  identity?: string; token?: string; name: string; googlePhoto?: string; children: ReactNode;
}) {
  const client = useMemo(() => makeChatClient(token), [token]);
  const [result, setResult] = useState<{ identity: string; saved?: ChatProfile | null; error?: boolean }>();
  const updateCount = useRef(0);
  const [revision, setRevision] = useState(0);
  const current = result?.identity === identity ? result : undefined;
  useEffect(() => {
    if (!identity || !token) return;
    const controller = new AbortController();
    const before = updateCount.current;
    void client.call<unknown>('/profile', 'GET', undefined, controller.signal).then(raw => {
      if (!controller.signal.aborted && before === updateCount.current) setResult({ identity, saved: raw === null ? null : chatProfileSchema.parse(raw) });
    }).catch(() => { if (!controller.signal.aborted && before === updateCount.current) setResult(previous => ({ ...(previous?.identity === identity ? previous : {}), identity, error: true })); });
    return () => controller.abort();
  }, [client, identity, token, revision]);
  return <ProfileContext.Provider value={identity ? {
    identity, client, name: current?.saved?.name ?? name, googlePhoto: current?.saved === null ? googlePhoto : undefined, saved: current?.saved, error: !!current?.error,
    update: saved => { updateCount.current++; setResult({ identity, saved }); },
    retry: () => { setResult({identity}); setRevision(value => value + 1); },
  } : null}>{children}</ProfileContext.Provider>;
}
