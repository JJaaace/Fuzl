import { useId, useLayoutEffect, useRef } from 'react';
import Icon from './Icon';

export default function ReplaceDraftDialog({ example, onKeep, onReplace }: {
  example: string; onKeep: () => void; onReplace: () => void;
}) {
  const title = useId(), description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement;
    node.showModal();
    keep.current?.focus();
    return () => {
      if (node.open) node.close();
      if (previous instanceof HTMLElement && previous.isConnected && previous.getClientRects().length) previous.focus();
    };
  }, []);
  function finish(replace: boolean) {
    if (settled.current) return;
    settled.current = true;
    if (replace) onReplace(); else onKeep();
  }
  return <dialog ref={dialog} className="fuzl-dialog replace-draft" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); finish(false); }}
    onClick={event => { if (event.target === event.currentTarget) finish(false); }}>
    <div className="dialog-body">
      <button type="button" className="quiet dialog-close" aria-label="Keep my draft and close" onClick={() => finish(false)}><Icon name="close"/></button>
      <span className="replacement-symbol"><Icon name="refresh"/></span>
      <h2 id={title}>Replace this draft?</h2>
      <p id={description}>The example will replace your draft, attachments, and any unsaved plan.</p>
      <div className="replacement-preview"><span>Your current draft</span><Icon name="arrow"/><strong>{example}</strong></div>
      <div className="dialog-actions">
        <button type="button" ref={keep} onClick={() => finish(false)}>Keep my draft</button>
        <button type="button" className="primary fuse-action" onClick={() => finish(true)}>Use example</button>
      </div>
    </div>
  </dialog>;
}
