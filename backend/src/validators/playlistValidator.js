import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

const playlistItemInputSchema = z
  .object({
    id: z.string().trim().regex(objectIdRegex, 'Invalid item id format').optional(),
    contentId: z.string().trim().regex(objectIdRegex, 'Invalid contentId format'),
    order: z.coerce.number().int().min(1).max(500).optional(),
    duration: z.coerce.number().int().min(1).max(3600).nullable().optional(),
  })
  .strict();

export const createPlaylistSchema = z
  .object({
    name: z.string().trim().min(1, 'Playlist name is required').max(140),
    description: z.string().trim().max(500).optional().default(''),
    items: z.array(playlistItemInputSchema).max(200).optional().default([]),
    assignedScreens: z
      .array(z.string().trim().regex(objectIdRegex, 'Invalid screenId format'))
      .max(200)
      .optional()
      .default([]),
  })
  .strict();

export const updatePlaylistSchema = z
  .object({
    name: z.string().trim().min(1).max(140).optional(),
    description: z.string().trim().max(500).optional(),
    items: z.array(playlistItemInputSchema).max(200).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update.',
  });

export const addPlaylistItemSchema = z
  .object({
    contentId: z.string().trim().regex(objectIdRegex, 'Invalid contentId format'),
    duration: z.coerce.number().int().min(1).max(3600).optional(),
  })
  .strict();

export const reorderPlaylistSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            id: z.string().trim().regex(objectIdRegex, 'Invalid item id format').optional(),
            contentId: z.string().trim().regex(objectIdRegex, 'Invalid contentId format'),
            order: z.coerce.number().int().min(1).max(500),
            duration: z.coerce.number().int().min(1).max(3600).optional(),
          })
          .strict()
      )
      .min(1, 'items array is required')
      .max(200),
  })
  .strict();

export const assignPlaylistSchema = z
  .object({
    screenIds: z
      .array(z.string().trim().regex(objectIdRegex, 'Invalid screenId format'))
      .max(200),
  })
  .strict();
