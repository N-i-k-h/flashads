import { apiClient } from './api';
import { User } from '../types';

interface BackendAdmin {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt?: string;
}

function mapAdminToUser(admin: BackendAdmin): User {
  return {
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role === 'superadmin' ? 'Super Admin' : 'Administrator',
    status: 'Active',
  };
}

export async function loginAdmin(email: string, password: string): Promise<{ user: User }> {
  const response = await apiClient.post('/auth/login', { email, password });
  const { admin } = response.data.data as { admin: BackendAdmin };
  return { user: mapAdminToUser(admin) };
}

export async function logoutAdmin(): Promise<void> {
  await apiClient.post('/auth/logout');
}

let currentAdminInFlight: Promise<User> | null = null;

/**
 * Deduplicates simultaneous initial session checks (e.g. React StrictMode double-mount)
 * into a single GET /api/v1/auth/me request.
 */
export async function getCurrentAdmin(): Promise<User> {
  if (currentAdminInFlight) {
    return currentAdminInFlight;
  }
  currentAdminInFlight = apiClient
    .get('/auth/me')
    .then((response) => {
      const { admin } = response.data.data as { admin: BackendAdmin };
      return mapAdminToUser(admin);
    })
    .finally(() => {
      currentAdminInFlight = null;
    });
  return currentAdminInFlight;
}

export async function updateAdminProfile(payload: {
  name: string;
  email: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<User> {
  const response = await apiClient.patch('/auth/me', payload);
  const { admin } = response.data.data as { admin: BackendAdmin };
  return mapAdminToUser(admin);
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const response = await apiClient.post('/auth/forgot-password', { email });
  return {
    message:
      response.data?.message ||
      'If an account with that email exists, a password reset link has been sent.',
  };
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string
): Promise<{ message: string }> {
  const response = await apiClient.post('/auth/reset-password', { token, newPassword });
  return {
    message:
      response.data?.message ||
      'Password reset successfully. Please sign in with your new password.',
  };
}
