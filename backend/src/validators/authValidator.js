import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().max(180).email('Valid email address is required'),
  password: z.string().min(1, 'Password is required').max(200),
});

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    email: z.string().trim().max(180).email('Valid email address is required'),
    currentPassword: z.string().max(200).optional(),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200).optional(),
  })
  .refine((data) => !data.newPassword || Boolean(data.currentPassword), {
    message: 'Current password is required to set a new password.',
    path: ['currentPassword'],
  });

export const forgotPasswordSchema = z
  .object({
    email: z.string().trim().max(180).email('Valid email address is required'),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(32, 'Valid reset token is required').max(256),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(200),
  })
  .strict();
