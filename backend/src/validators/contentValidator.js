import { z } from 'zod';

export const updateContentSchema = z
  .object({
    fileName: z.string().trim().min(1, 'Filename cannot be empty').max(200).optional(),
    title: z.string().trim().min(1, 'Title cannot be empty').max(200).optional(),
    duration: z.coerce.number().int().min(1).max(3600).optional(),
    orientation: z.enum(['landscape', 'portrait']).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update.',
  });

export const listContentQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  fileType: z.enum(['all', 'image', 'video']).optional().default('all'),
  sort: z
    .enum(['newest', 'oldest', 'name-asc', 'name-desc', 'size-desc'])
    .optional()
    .default('newest'),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});
