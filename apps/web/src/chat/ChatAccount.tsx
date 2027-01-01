import { useEffect, useId, useRef, useState } from 'react';
import { avatarBytes, chatProfileSchema } from '@fuzl/planning';
import { useChatProfile } from '../accounts/ChatProfileProvider';
import PersonalPreferencesDialog from '../accounts/PersonalPreferencesDialog';
import { imageData } from './ChatImages';
import Avatar from '../ui/Avatar';
import Icon from '../ui/Icon';

export default function ChatAccount({ logout, onSave }: { logout: () => void; onSave?: () => void }) {
  const profile = useChatProfile();
  const title = useId();
  const account = useRef<HTMLDetailsElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const [name, setName] = useState('');
  const [replacement, setReplacement] = useState<{ data: string; type: string } | null>();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [preferencesFor, setPreferencesFor] = useState<string>();
  const [error, setError] = useState('');
  useEffect(() => () => lifetime.current?.abort(), []);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (account.current?.open && event.target instanceof Node && !account.current.contains(event.target)) account.current.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  const ready = profile?.saved !== undefined;
  const profileName = profile?.name ?? '';
  const editReady = useRef(false);
  useEffect(() => {
    if (open && ready && !editReady.current) { editReady.current = true; setName(profileName); }
  }, [open, ready, profileName]);
  function closeMenu() {
    if (account.current) { account.current.open = false; account.current.querySelector('summary')?.focus(); }
  }
  function edit() {
    closeMenu();
    lifetime.current?.abort(); lifetime.current = new AbortController();
    locked.current = false; editReady.current = ready;
    setName(profileName); setReplacement(undefined); setError(''); setBusy(false); setOpen(true);
    dialog.current?.showModal();
    if (ready) nameInput.current?.focus();
  }
  async function save() {
    const controller = lifetime.current;
    if (!profile || !ready || locked.current || !controller || !name.trim()) return;
    locked.current = true; setBusy(true); setError('');
    try {
      const value = await profile.client.call('/profile', 'PUT', { name: name.trim(), ...(replacement === undefined ? {} : { image: replacement?.data ?? null }) }, controller.signal);
      if (!controller.signal.aborted) {
        profile.update(chatProfileSchema.parse(value));
        onSave?.(); dialog.current?.close();
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not save your profile.');
    } finally {
      if (!controller.signal.aborted) { locked.current = false; setBusy(false); }
    }
  }
  const picture = profile?.saved?.avatar;
  const protectedPhoto = picture ? '/profile/picture' : undefined;
  return <>
    <details ref={account} className="chat-account profile-menu" onKeyDown={event => {
      if (event.key === 'Escape' && account.current?.open) { event.preventDefault(); closeMenu(); }
    }}>
      <summary aria-label="Account"><Avatar name={profileName} client={profile?.client} path={protectedPhoto} version={picture ?? undefined} image={profile?.googlePhoto}/><Icon name="chevron"/></summary>
      <div>{profileName && <strong>{profileName}</strong>}<button type="button" className="quiet" onClick={edit}>Edit profile</button>
        {profile && <button type="button" className="quiet" onClick={() => { closeMenu(); setPreferencesFor(profile.identity); }}>Saved preferences</button>}
        <button type="button" className="quiet" onClick={() => { closeMenu(); logout(); }}>Sign out</button></div>
    </details>
    <PersonalPreferencesDialog identity={profile?.identity} openFor={preferencesFor} client={profile?.client} onClose={() => { setPreferencesFor(undefined); closeMenu(); }} />
    <dialog ref={dialog} className="fuzl-dialog profile-dialog" aria-labelledby={title}
      onCancel={event => { if (locked.current) event.preventDefault(); }}
      onClose={() => { lifetime.current?.abort(); setOpen(false); closeMenu(); }}>
      <form className="dialog-body" onSubmit={event => { event.preventDefault(); void save(); }}>
        <button type="button" className="quiet dialog-close" aria-label="Close profile" disabled={busy} onClick={() => dialog.current?.close()}><Icon name="close"/></button>
        <h2 id={title}>Edit profile</h2>
        <div className="profile-scenery" aria-hidden="true">
          <svg viewBox="0 0 550 92" preserveAspectRatio="none">
            <path d="M0 45q51-7 81-22 36-16 78 6t74 19q55-10 87-24t78 4q50 11 94-12l58-13v89H0Z" fill="#4c4b2e"/>
            <path d="M0 56q78-20 122 0 36 16 85 10t102-20q57-20 90-10t151-5v61H0Z" fill="#66603a"/>
            <path d="M0 77q125-24 201 1 50 8 117-10 87-21 232-12v36H0Z" fill="#343826"/>
            <path d="M363 44q-89 14-39 21t-13 10q-25 3-52 17h-17q23-16 59-21 62-6 16-11t46-16Z" fill="#d39c53"/>
            <path d="M450 92q31-41 60-30t40-15M0 88q48-4 74-33t37-17" fill="none" stroke="#9c8e4e" strokeWidth="1.5"/>
            <path d="M481 70q-20-5-23-20 22 4 23 20m17-6q11-17 32-14-7 15-32 14M56 68q-16-5-20-16 16 2 20 16m15-9q8-16 27-13-10 12-27 13" fill="#85764b"/>
            <circle cx="498" cy="62" r="2.5" fill="#ffc369"/><circle cx="109" cy="36" r="2.5" fill="#ffc369"/>
          </svg>
        </div>
        {open && <>
          <div className="profile-photo-row">
            <Avatar className="profile-preview" name={name} client={profile?.client} path={replacement === undefined ? protectedPhoto : undefined}
              version={picture ?? undefined} image={replacement ? `data:${replacement.type};base64,${replacement.data}` : replacement === undefined ? profile?.googlePhoto : undefined}/>
            <button type="button" disabled={!ready || busy} onClick={() => fileInput.current?.click()}><Icon name="image"/> Change photo</button>
            {replacement !== null && (picture || profile?.googlePhoto || replacement) && <button type="button" disabled={busy} className="quiet" onClick={() => setReplacement(null)}>Remove photo</button>}
            <input ref={fileInput} className="sr-only" tabIndex={-1} aria-label="Choose a profile photo" type="file" accept="image/png,image/jpeg,image/webp" disabled={!ready || busy} onChange={async event => {
              const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
              const controller = lifetime.current;
              if (!file || !controller || locked.current) return;
              locked.current = true; setBusy(true); setError('');
              try {
                const data = await imageData(file, avatarBytes);
                if (!controller.signal.aborted) setReplacement({ type: file.type, data });
              } catch { if (!controller.signal.aborted) setError('Choose a PNG, JPEG, or WebP image under 512 KiB.'); }
              finally { if (!controller.signal.aborted) { locked.current = false; setBusy(false); } }
            }}/>
          </div>
          <p className="note">Your chat members can see your name and photo.</p>
          <label className="field">Display name<input ref={nameInput} required maxLength={60} value={name} disabled={!ready || busy} onChange={event => setName(event.target.value)}/></label>
          <p className="note">PNG, JPEG, or WebP · up to 512 KiB</p>
          {!ready && !profile?.error && <p role="status">Loading your profile…</p>}
          {profile?.error && !ready && <p role="alert">Could not load your profile. <button type="button" onClick={profile.retry}>Retry</button></p>}
          {error && <p role="alert" className="validation-error">{error}</p>}
          <div className="dialog-actions">
            <button className="quiet" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="primary" disabled={!ready || busy || !name.trim()}>{busy ? 'Working…' : 'Save changes'}</button>
          </div>
        </>}
      </form>
    </dialog>
  </>;
}
