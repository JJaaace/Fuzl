import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export default function ChatRail({ id, side, open, toggle, label, children }: {
  id: string; side: 'left' | 'right'; open: boolean; toggle?: () => void; label: string; children: ReactNode;
}) {
  const [state, setState] = useState({open, settled: !open});
  if (state.open !== open) setState({open, settled: false});
  const content = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const collapsed = !open && state.open === open && state.settled;

  function finishClosing() {
    if (content.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
    setState({open: false, settled: true});
  }

  useLayoutEffect(() => {
    if (open) return;
    // A breakpoint change or a quick reversal can cancel the transition event.
    const timer = window.setTimeout(finishClosing,
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 115 : 290);
    return () => window.clearTimeout(timer);
  }, [open]);

  return <aside className={`chat-rail chat-rail-${side}`} data-open={open} aria-label={label}
    onTransitionEnd={event => { if (!open && event.target === event.currentTarget && event.propertyName === 'width') finishClosing(); }}>
    {toggle && <button ref={button} type="button" className="quiet chat-rail-toggle" aria-expanded={open}
      aria-controls={id} aria-label={(open ? 'Hide ' : 'Show ') + label.toLowerCase()} onClick={toggle}>
      <span aria-hidden="true">{open === (side === 'left') ? '‹' : '›'}</span>
    </button>}
    <span className="chat-rail-caption" aria-hidden="true">{side === 'left' ? 'Chats' : 'Plan'}</span>
    <div id={id} ref={content} className="chat-rail-content" data-collapsed={collapsed} inert={collapsed}>{children}</div>
  </aside>;
}
