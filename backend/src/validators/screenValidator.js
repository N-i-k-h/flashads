import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

const operatingHoursSchema = z
  .object({
    start: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:MM'),
    end: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:MM'),
    days: z.array(z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])).min(1).max(7),
  })
  .strict();

export const createScreenSchema = z
  .object({
    screenName: z.string().trim().min(1, 'Screen name is required').max(120),
    description: z.string().trim().max(500).optional().default(''),
    orientation: z.enum(['landscape', 'portrait']).optional().default('landscape'),
    resolution: z.string().trim().max(40).optional(),
    defaultImageDuration: z.coerce.number().int().min(1).max(300).optional().default(10),
    operatingHours: operatingHoursSchema.optional(),
  })
  .strict();

export const updateScreenSchema = z
  .object({
    screenName: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    orientation: z.enum(['landscape', 'portrait']).optional(),
    resolution: z.string().trim().max(40).optional(),
    defaultImageDuration: z.coerce.number().int().min(1).max(300).optional(),
    operatingHours: operatingHoursSchema.optional(),
    assignedPlaylist: z
      .string()
      .regex(objectIdRegex, 'Invalid playlist ID format')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update.',
  });

export const listScreensQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  deviceStatus: z.enum(['all', 'online', 'offline']).optional().default('all'),
  pairingStatus: z.enum(['all', 'pending', 'verified', 'revoked']).optional().default('all'),
  sort: z.enum(['name-asc', 'name-desc', 'last-seen', 'status']).optional().default('name-asc'),
});

export const verifyPairingCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Verification code must be exactly 6 numeric digits'),
    deviceId: z.string().trim().min(1).max(100).optional(),
  })
  .strict();
