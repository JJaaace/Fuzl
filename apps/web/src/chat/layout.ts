import { useEffect, useState, useSyncExternalStore } from 'react';

export function useLayoutPreference(panel: 'conversations' | 'plan') {
  const key = 'fuzl-layout-' + panel;
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) !== 'collapsed'; }
    catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, open ? 'open' : 'collapsed'); }
    catch { /* The current tab can still change its layout. */ }
  }, [key, open]);
  return [open, () => setOpen(value => !value)] as const;
}

export function useDesktopRail(minWidth: number) {
  const query = `(min-width: ${minWidth}px)`;
  return useSyncExternalStore(
    notify => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}
