import { useState } from 'react';

export function useLayoutPreference(panel: 'conversations' | 'plan') {
  const key = 'fuzl-layout-' + panel;
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) !== 'collapsed'; }
    catch { return true; }
  });
  function toggle() {
    try { localStorage.setItem(key, open ? 'collapsed' : 'open'); }
    catch { /* The current tab can still change its layout. */ }
    setOpen(!open);
  }
  return [open, toggle] as const;
}
