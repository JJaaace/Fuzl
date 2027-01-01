import { z } from 'zod';
import { chatTravelModeSchema } from './chat-venues.js';
import { discoveryPreferenceSchema } from './discovery.js';
import { placeCategorySchema, placePriceSchema } from './places.js';

export const preferredActivitySchema = placeCategorySchema.exclude(['any']);
const explicitUnknown = z.literal('unknown');
const amount = placePriceSchema.shape.amount.unwrap();
const spendingRange = z.strictObject({
  minimum: amount,
  maximum: amount,
  currency: placePriceSchema.shape.currency.unwrap(),
}).refine(range => range.minimum <= range.maximum, { path: ['maximum'], message: 'Maximum spending must be at least the minimum.' });

// Null represents an unset preference. "unknown" is a deliberate saved choice.
export const accountPreferenceValuesSchema = z.strictObject({
  activities: z.array(preferredActivitySchema).min(1).max(preferredActivitySchema.options.length)
    .refine(activities => new Set(activities).size === activities.length).or(explicitUnknown).nullable(),
  spending: spendingRange.or(explicitUnknown).nullable(),
  travelMode: chatTravelModeSchema.or(explicitUnknown).nullable(),
  travelLimitMinutes: z.number().int().min(0).max(1440).or(explicitUnknown).nullable(),
  discovery: discoveryPreferenceSchema.or(explicitUnknown).nullable(),
});

export const emptyAccountPreferenceValues = Object.freeze({
  activities: null, spending: null, travelMode: null, travelLimitMinutes: null, discovery: null,
});

const revision = z.number().int().min(0).max(2147483647);
export const accountPreferencesSchema = z.strictObject({
  revision,
  paused: z.boolean(),
  preferences: accountPreferenceValuesSchema,
  source: z.literal('account-settings').nullable(),
  savedAt: z.iso.datetime().nullable(),
});

export const accountPreferenceChangeSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), revision, preferences: accountPreferenceValuesSchema }),
  z.strictObject({ action: z.literal('pause'), revision, paused: z.boolean() }),
  z.strictObject({ action: z.literal('forget'), revision }),
]);

export type PreferredActivity = z.infer<typeof preferredActivitySchema>;
export type AccountPreferenceValues = z.infer<typeof accountPreferenceValuesSchema>;
export type AccountPreferences = z.infer<typeof accountPreferencesSchema>;
export type AccountPreferenceChange = z.infer<typeof accountPreferenceChangeSchema>;
