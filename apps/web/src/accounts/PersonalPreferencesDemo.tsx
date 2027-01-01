import { useState } from 'react';
import { accountPreferenceChangeSchema, emptyAccountPreferenceValues } from '@fuzl/planning';
import type { AccountPreferences } from '@fuzl/planning';
import PersonalPreferencesDialog from './PersonalPreferencesDialog';
import { ChatFailure } from '../chat/client';
import type { ChatClient } from '../chat/client';

function previewClient(): Pick<ChatClient, 'call'> {
  let saved: AccountPreferences = {
    revision: 1, paused: false, source: 'account-settings', savedAt: '2026-12-31T19:00:00Z',
    preferences: { activities: ['gallery', 'museum'], spending: { minimum: 0, maximum: 25, currency: 'USD' }, travelMode: 'walk', travelLimitMinutes: 30, discovery: 'new' },
  };
  return { async call<T>(path: string, method = 'GET', body?: unknown) {
    if (path !== '/profile/preferences') throw Error('Unknown preference fixture path');
    if (method === 'PUT') {
      const change = accountPreferenceChangeSchema.parse(body);
      if (change.revision !== saved.revision) throw new ChatFailure('Your saved preferences changed. Reload them before saving again.', 409);
      if (change.action === 'pause') saved = { ...saved, paused: change.paused };
      else {
        const preferences = change.action === 'save' ? change.preferences : emptyAccountPreferenceValues;
        const hasValues = Object.values(preferences).some(value => value !== null);
        saved = { ...saved, preferences, source: hasValues ? 'account-settings' : null, savedAt: hasValues ? new Date().toISOString() : null };
      }
      saved = { ...saved, revision: saved.revision + 1 };
    }
    return structuredClone(saved) as T;
  } };
}

export default function PersonalPreferencesDemo() {
  const [open, setOpen] = useState(true);
  const [client] = useState(previewClient);
  return <main className="page">
    <h1>Saved preferences preview</h1>
    <p>Synthetic local fixture. Changes reset on reload.</p>
    <button className="primary" type="button" onClick={() => setOpen(true)}>Open saved preferences</button>
    <PersonalPreferencesDialog identity="fixture-account" openFor={open ? 'fixture-account' : undefined} client={client} onClose={() => setOpen(false)} />
  </main>;
}
