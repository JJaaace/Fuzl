import { z } from 'zod';

// Restrict browser image requests to the provider's public image CDN.
export const ticketmasterPhotoUrl = z.string().max(500).refine(value => {
  try {
    const url = new URL(value);
    return url.origin === 'https://s1.ticketm.net' && !url.username && !url.password &&
      !url.search && !url.hash && /^\/dam\/[a-z0-9/_-]+\.(jpg|jpeg|png|webp)$/i.test(url.pathname);
  } catch { return false; }
});

export const listingPhotoSchema = z.strictObject({
  url: ticketmasterPhotoUrl,
  kind: z.enum(['venue', 'event']),
  entityId: z.string().min(1).max(300),
  source: z.literal('ticketmaster'),
  attribution: z.string().trim().min(1).max(300).optional(),
  expiresAt: z.string().datetime(),
});
export type ListingPhoto = z.infer<typeof listingPhotoSchema>;
