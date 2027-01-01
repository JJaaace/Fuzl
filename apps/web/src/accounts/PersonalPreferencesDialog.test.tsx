import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { accountPreferenceChangeSchema, emptyAccountPreferenceValues } from '@fuzl/planning';
import type { AccountPreferences } from '@fuzl/planning';
import { ChatFailure } from '../chat/client';
import type { ChatClient } from '../chat/client';
import PersonalPreferencesDialog from './PersonalPreferencesDialog';

GlobalRegistrator.register({ url: 'http://127.0.0.1:5173/' });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
after(() => GlobalRegistrator.unregister());

const blank: AccountPreferences = { revision: 0, paused: false, preferences: emptyAccountPreferenceValues, savedAt: null, source: null };
const nextTick = () => new Promise<void>(resolve => setImmediate(resolve));
const getSelect = (label: string) => {
  const field = [...document.querySelectorAll('label')].find(item => item.firstChild?.textContent === label)?.querySelector('select');
  assert.ok(field, label);
  return field;
};
const button = (name: string) => {
  const field = [...document.querySelectorAll('button')].find(item => item.textContent === name);
  assert.ok(field, name);
  return field;
};
const click = (name: string) => act(async () => { button(name).click(); await nextTick(); });
const select = (name: string, value: string) => act(async () => {
  const field = getSelect(name);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
});

function setup(t: TestContext) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(async () => root.unmount()); host.remove(); });
  return (identity: string | undefined, openFor: string, client: Pick<ChatClient, 'call'>) => act(async () => {
    root.render(<PersonalPreferencesDialog identity={identity} openFor={openFor} client={client} onClose={() => {}} />);
    await nextTick();
  });
}

test('switching or signing out closes settings and late reads cannot populate another account', async t => {
  const render = setup(t);
  let complete!: (value: AccountPreferences) => void;
  let departedSignal: AbortSignal | undefined;
  const oldRead = new Promise<AccountPreferences>(resolve => { complete = resolve; });
  const departing = { async call<T>(_path: string, _method?: string, _body?: unknown, signal?: AbortSignal) {
    departedSignal = signal;
    return await oldRead as T;
  } };
  const arriving = { async call<T>() { return blank as T; } };
  await render('first', 'first', departing);
  assert.match(document.body.textContent!, /Loading saved preferences/);
  await render('second', 'first', arriving);
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(departedSignal?.aborted, true);
  await render('second', 'second', arriving);
  assert.equal(getSelect('Discovery preference').value, '');
  await act(async () => { complete({ ...blank, revision: 1, preferences: { ...blank.preferences, discovery: 'new' } }); await nextTick(); });
  assert.equal(getSelect('Discovery preference').value, '');
  await render(undefined, 'second', arriving);
  assert.equal(document.querySelector('dialog'), null);
});

test('an explicit save is revision-bound and a delayed save response is dropped on account switch', async t => {
  const render = setup(t);
  let savedInput: unknown;
  let saveSignal: AbortSignal | undefined;
  let complete!: (value: AccountPreferences) => void;
  const oldSave = new Promise<AccountPreferences>(resolve => { complete = resolve; });
  const departing = { async call<T>(_path: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
    if (method === 'GET') return blank as T;
    savedInput = accountPreferenceChangeSchema.parse(body);
    saveSignal = signal;
    return await oldSave as T;
  } };
  const arriving = { async call<T>() { return blank as T; } };
  await render('first', 'first', departing);
  await select('Discovery preference', 'familiar');
  await select('Preferred mode', 'unknown');
  assert.equal(savedInput, undefined);
  await click('Save preferences');
  assert.deepEqual(savedInput, { action: 'save', revision: 0, preferences: { ...blank.preferences, discovery: 'familiar', travelMode: 'unknown' } });
  await render('second', 'second', arriving);
  assert.equal(saveSignal?.aborted, true);
  await act(async () => { complete({ ...blank, revision: 1, preferences: { ...blank.preferences, discovery: 'familiar' } }); await nextTick(); });
  assert.equal(getSelect('Discovery preference').value, '');
  assert.doesNotMatch(document.body.textContent!, /Preferences saved\./);
});

test('a stale save keeps the draft until reload, and a confirmed forget resets displayed values', async t => {
  const render = setup(t);
  let revision = 1;
  const snapshot = () => ({ ...blank, revision, preferences: { ...blank.preferences, discovery: 'new' }, savedAt: '2026-12-31T20:00:00Z', source: 'account-settings' });
  const client = { async call<T>(_path: string, method = 'GET', body?: unknown) {
    if (method === 'GET') return snapshot() as T;
    const change = accountPreferenceChangeSchema.parse(body);
    if (change.action === 'forget') {
      assert.equal(change.revision, 2);
      return { ...blank, revision: 3 } as T;
    }
    revision = 2;
    throw new ChatFailure('Your saved preferences changed. Reload them before saving again.', 409);
  } };
  await render('owner', 'owner', client);
  await select('Discovery preference', 'familiar');
  await click('Save preferences');
  assert.equal(getSelect('Discovery preference').value, 'familiar');
  assert.equal(button('Save preferences').disabled, true);
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /changed/);
  await click('Reload saved preferences');
  assert.equal(getSelect('Discovery preference').value, 'new');
  await click('Forget all');
  await click('Keep preferences');
  assert.equal(getSelect('Discovery preference').value, 'new');
  await click('Forget all');
  await click('Forget saved preferences');
  assert.equal(getSelect('Discovery preference').value, '');
  assert.match(document.body.textContent!, /No preferences saved/);
});
