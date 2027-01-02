import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { accountPreferencesSchema, accountPreferenceValuesSchema, chatTravelModeSchema, discoveryPreferenceSchema, emptyAccountPreferenceValues, preferredActivitySchema } from '@fuzl/planning';
import type { AccountPreferenceChange, AccountPreferences, AccountPreferenceValues, ChatTravelMode, DiscoveryPreference, PreferredActivity } from '@fuzl/planning';
import { ChatFailure } from '../chat/client';
import type { ChatClient } from '../chat/client';
import { activityLabels } from '../chat/venue-presentation';
import Icon from '../ui/Icon';

type Choice = 'unset' | 'unknown' | 'set';
type Draft = {
  activitiesState: Choice;
  activities: PreferredActivity[];
  spendingState: Choice;
  minimum: string;
  maximum: string;
  currency: string;
  travelMode: ChatTravelMode | 'unknown' | '';
  travelLimitState: Choice;
  minutes: string;
  discovery: DiscoveryPreference | 'unknown' | '';
};

const travelLabels: Record<ChatTravelMode, string> = { drive: 'Driving', walk: 'Walking', bicycle: 'Cycling' };
const discoveryLabels: Record<DiscoveryPreference, string> = { familiar: 'Familiar', balanced: 'Balanced', new: 'New' };
const choice = (value: unknown): Choice => value === null ? 'unset' : value === 'unknown' ? 'unknown' : 'set';

function toDraft(values: AccountPreferenceValues): Draft {
  const range = values.spending === 'unknown' ? null : values.spending;
  return {
    activitiesState: choice(values.activities), activities: Array.isArray(values.activities) ? values.activities : [],
    spendingState: choice(values.spending), minimum: range?.minimum.toString() ?? '', maximum: range?.maximum.toString() ?? '', currency: range?.currency ?? '',
    travelMode: values.travelMode ?? '', travelLimitState: choice(values.travelLimitMinutes),
    minutes: typeof values.travelLimitMinutes === 'number' ? values.travelLimitMinutes.toString() : '',
    discovery: values.discovery ?? '',
  };
}

function selected<T>(state: Choice, value: T) {
  return state === 'unset' ? null : state === 'unknown' ? 'unknown' as const : value;
}

function toValues(draft: Draft) {
  const number = (value: string) => value.trim() === '' ? NaN : Number(value);
  return accountPreferenceValuesSchema.safeParse({
    activities: selected(draft.activitiesState, draft.activities),
    spending: selected(draft.spendingState, { minimum: number(draft.minimum), maximum: number(draft.maximum), currency: draft.currency.trim().toUpperCase() }),
    travelMode: draft.travelMode || null,
    travelLimitMinutes: selected(draft.travelLimitState, number(draft.minutes)),
    discovery: draft.discovery || null,
  });
}

export default function PersonalPreferencesDialog({ identity, openFor, client, onClose }: {
  identity?: string; openFor?: string; client?: Pick<ChatClient, 'call'>; onClose: () => void;
}) {
  // A settings dialog opened by one account cannot carry over to another one.
  if (!identity || openFor !== identity || !client) return null;
  return <PreferencesEditor key={identity} client={client} onClose={onClose} />;
}

function PreferencesEditor({ client, onClose }: { client: Pick<ChatClient, 'call'>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const titleId = useId();
  const [saved, setSaved] = useState<AccountPreferences>();
  const [draft, setDraft] = useState(() => toDraft(emptyAccountPreferenceValues));
  const [working, setWorking] = useState(true);
  const [needsReload, setNeedsReload] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function request(api: Pick<ChatClient, 'call'>, signal: AbortSignal, change?: AccountPreferenceChange) {
    if (signal.aborted || pending.current) return;
    pending.current = true;
    // A dialog discarded during mounting does not need a request.
    void Promise.resolve().then(() => {
      if (!signal.aborted) return api.call<unknown>('/profile/preferences', change ? 'PUT' : 'GET', change, signal);
    }).then(raw => {
      if (signal.aborted) return;
      const updated = accountPreferencesSchema.parse(raw);
      setSaved(updated);
      if (change?.action !== 'pause') setDraft(toDraft(updated.preferences));
      setNeedsReload(false);
      setConfirmForget(false);
      if (change) window.dispatchEvent(new Event('fuzl:preferences-changed'));
      if (change) setMessage(change.action === 'forget' ? 'Saved preferences forgotten.' : change.action === 'pause'
        ? updated.paused ? 'Saved preferences paused.' : 'Saved preferences resumed.' : updated.savedAt ? 'Preferences saved.' : 'All preferences are unset.');
    }).catch(failure => {
      if (signal.aborted) return;
      if (change) window.dispatchEvent(new Event('fuzl:preferences-changed'));
      if (change && (!(failure instanceof ChatFailure) || failure.status === 409 || failure.status >= 500)) setNeedsReload(true);
      setError(failure instanceof ChatFailure ? failure.message : change ? 'Could not confirm the change. Reload saved preferences to check.' : 'Could not load saved preferences.');
    }).finally(() => {
      if (!signal.aborted) { pending.current = false; setWorking(false); }
    });
  }

  const firstLoad = useEffectEvent((signal: AbortSignal) => { void request(client, signal); });
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    if (!dialog.current?.open) dialog.current?.showModal();
    firstLoad(controller.signal);
    return () => { controller.abort(); pending.current = false; };
  }, []);

  function run(change?: AccountPreferenceChange) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || pending.current) return;
    setWorking(true);
    setError('');
    setMessage('');
    void request(client, signal, change);
  }

  function edit(values: Partial<Draft>) {
    setDraft(current => ({ ...current, ...values }));
    if (!needsReload) setError('');
    setMessage('');
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || working || needsReload || confirmForget) return;
    const result = toValues(draft);
    if (!result.success) {
      const field = result.error.issues[0]?.path[0];
      setError(field === 'activities' ? 'Choose at least one activity or mark activities as unknown or unset.' : field === 'spending'
        ? 'Enter a minimum, a maximum at least as high, and a three-letter currency code.' : 'Enter a whole number of minutes between 0 and 1440.');
      return;
    }
    run({ action: 'save', revision: saved.revision, preferences: result.data });
  }

  const controlsDisabled = working || needsReload || confirmForget;
  const saving = working && !!saved;
  return <dialog ref={dialog} className="fuzl-dialog preferences-dialog" aria-labelledby={titleId}
    onCancel={event => { if (saving) event.preventDefault(); }} onClose={onClose}>
    <form className="dialog-body" onSubmit={save}>
      <button className="quiet dialog-close" type="button" aria-label="Close saved preferences" disabled={saving} onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      <header className="preferences-heading">
        <h2 id={titleId}>What Fuzl remembers about me</h2>
        <p className="note">Only you can see your saved preferences. Fuzl can use them to rank relevant options for outings you join. Instructions for that outing come first.</p>
      </header>
      {working && !saved && <p role="status">Loading saved preferences…</p>}
      {saved && <>
        <div className="preferences-source">
          <div>
            <strong>{saved.paused ? 'Preferences paused' : saved.savedAt ? 'Saved preferences' : 'No preferences saved'}</strong>
            {saved.savedAt && <p className="note">{saved.source === 'account-settings' && 'Saved by you in account settings · '}<time dateTime={saved.savedAt}>{new Date(saved.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></p>}
            {saved.paused && <p className="note">Your selections stay saved. Fuzl leaves them out of ranking while paused.</p>}
          </div>
          <button className="quiet" type="button" disabled={controlsDisabled} onClick={() => run({ action: 'pause', revision: saved.revision, paused: !saved.paused })}>{saved.paused ? 'Resume preferences' : 'Pause preferences'}</button>
        </div>
        <div className="preferences-fields">
          <fieldset disabled={controlsDisabled}>
            <legend>Activities</legend>
            <label className="field">Activity preference<select value={draft.activitiesState} onChange={event => edit({ activitiesState: event.target.value as Choice })}>
              <option value="unset">Unset</option><option value="unknown">Unknown</option><option value="set">Choose activities</option>
            </select></label>
            {draft.activitiesState === 'set' && <div className="preferences-activities">
              {preferredActivitySchema.options.map(activity => <label key={activity}>
                <input type="checkbox" checked={draft.activities.includes(activity)} onChange={event => edit({ activities: event.target.checked ? [...draft.activities, activity] : draft.activities.filter(value => value !== activity) })} />
                {activityLabels[activity]}
              </label>)}
            </div>}
          </fieldset>
          <fieldset disabled={controlsDisabled}>
            <legend>Usual spending per person</legend>
            <label className="field">Spending range<select value={draft.spendingState} onChange={event => edit({ spendingState: event.target.value as Choice })}>
              <option value="unset">Unset</option><option value="unknown">Unknown</option><option value="set">Enter a range</option>
            </select></label>
            {draft.spendingState === 'set' && <div className="preferences-range">
              <label className="field">Minimum<input type="number" min="0" max="1000000" step="any" inputMode="decimal" required value={draft.minimum} onChange={event => edit({ minimum: event.target.value })} /></label>
              <label className="field">Maximum<input type="number" min="0" max="1000000" step="any" inputMode="decimal" required value={draft.maximum} onChange={event => edit({ maximum: event.target.value })} /></label>
              <label className="field">Currency<input maxLength={3} pattern="[A-Za-z]{3}" placeholder="USD" required value={draft.currency} onChange={event => edit({ currency: event.target.value.toUpperCase() })} /></label>
            </div>}
          </fieldset>
          <fieldset disabled={controlsDisabled}>
            <legend>Travel</legend>
            <label className="field">Preferred mode<select value={draft.travelMode} onChange={event => edit({ travelMode: event.target.value as Draft['travelMode'] })}>
              <option value="">Unset</option><option value="unknown">Unknown</option>
              {chatTravelModeSchema.options.map(mode => <option key={mode} value={mode}>{travelLabels[mode]}</option>)}
            </select></label>
            <label className="field">Usual travel limit<select value={draft.travelLimitState} onChange={event => edit({ travelLimitState: event.target.value as Choice })}>
              <option value="unset">Unset</option><option value="unknown">Unknown</option><option value="set">Enter a limit</option>
            </select></label>
            {draft.travelLimitState === 'set' && <label className="field">One-way minutes<input required type="number" min="0" max="1440" step="1" inputMode="numeric" value={draft.minutes} onChange={event => edit({ minutes: event.target.value })} /></label>}
          </fieldset>
          <fieldset disabled={controlsDisabled}>
            <legend>Discovery</legend>
            <label className="field">Discovery preference<select value={draft.discovery} onChange={event => edit({ discovery: event.target.value as Draft['discovery'] })}>
              <option value="">Unset</option><option value="unknown">Unknown</option>
              {discoveryPreferenceSchema.options.map(preference => <option key={preference} value={preference}>{discoveryLabels[preference]}</option>)}
            </select></label>
          </fieldset>
        </div>
        <p className="note">Choose Unknown to save uncertainty. Choose Unset and save to forget a preference.</p>
      </>}
      {error && <p role="alert" className="validation-error">{error}</p>}
      {message && <p role="status">{message}</p>}
      {confirmForget && saved && <div className="preferences-forget" aria-label="Confirm forgetting preferences" role="group">
        <p>Remove all saved preferences from this account?</p>
        <div className="dialog-actions">
          <button className="quiet" disabled={working} type="button" onClick={() => setConfirmForget(false)}>Keep preferences</button>
          <button disabled={working || needsReload} type="button" onClick={() => run({ action: 'forget', revision: saved.revision })}>Forget saved preferences</button>
        </div>
      </div>}
      <div className="dialog-actions preferences-footer">
        {saved?.savedAt && !confirmForget && <button type="button" className="quiet preferences-forget-trigger" disabled={controlsDisabled} onClick={() => setConfirmForget(true)}>Forget all</button>}
        {(needsReload || error && !saved) && <button type="button" disabled={working} onClick={() => run()}>Reload saved preferences</button>}
        <button type="button" className="quiet" disabled={saving} onClick={() => dialog.current?.close()}>Close</button>
        {saved && <button className="primary" disabled={controlsDisabled}>Save preferences</button>}
      </div>
    </form>
  </dialog>;
}
