import { accountPreferencesSchema, emptyAccountPreferenceValues } from '@fuzl/planning';
import type { AccountPreferenceChange, AccountPreferences } from '@fuzl/planning';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ExtractionError } from '../extraction/errors.js';

const fields = { revision: true, paused: true, preferences: true, savedAt: true } as const;
type Row = { revision: number; paused: boolean; preferences: unknown; savedAt: Date | null };

function snapshot(row: Row | null): AccountPreferences {
  return accountPreferencesSchema.parse({
    revision: row?.revision ?? 0,
    paused: row?.paused ?? false,
    preferences: row?.preferences ?? emptyAccountPreferenceValues,
    source: row?.savedAt ? 'account-settings' : null,
    savedAt: row?.savedAt?.toISOString() ?? null,
  });
}

export async function readAccountPreferences(db: PrismaClient, subject: string) {
  return snapshot(await db.accountPreferences.findUnique({ where: { authSubject: subject }, select: fields }));
}

export async function changeAccountPreferences(db: PrismaClient, subject: string, change: AccountPreferenceChange, now: number) {
  const saved = change.action === 'save' && Object.values(change.preferences).some(value => value !== null)
    ? { preferences: change.preferences, savedAt: new Date(now) } : null;
  const data = change.action === 'pause' ? { paused: change.paused } : saved ?? { preferences: Prisma.DbNull, savedAt: null };
  if (change.revision === 0) {
    const created = await db.accountPreferences.createMany({ data: { authSubject: subject, revision: 1, ...data }, skipDuplicates: true });
    if (created.count) return snapshot({ revision: 1, paused: change.action === 'pause' && change.paused, preferences: saved?.preferences, savedAt: saved?.savedAt ?? null });
  } else {
    // Forget drops the payload but keeps the revision, fencing in-flight saves.
    const [row] = await db.accountPreferences.updateManyAndReturn({
      where: { authSubject: subject, revision: change.revision },
      data: { ...data, revision: { increment: 1 } },
      select: fields,
    });
    if (row) return snapshot(row);
  }
  throw new ExtractionError(409, 'account_preferences_stale', 'Your saved preferences changed. Reload them before saving again.');
}
