import { useRef, useState } from 'react';
import SignIn from './SignIn';

export default function AccountSignIn({ triggerRef }: { triggerRef?: React.RefObject<HTMLButtonElement | null> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  function open() {
    setOpened(true);
    dialog.current?.showModal();
  }

  return <>
    <button className="sign-in-button" onClick={open} ref={triggerRef}>Account</button>
    <dialog className="workspace-account-dialog" ref={dialog} aria-label="Account sign-in">
      <button type="button" className="quiet" onClick={() => dialog.current?.close()}>Close account</button>
      {opened && <SignIn/>}
    </dialog>
  </>;
}
