import React, { useState, useEffect, useCallback } from 'react';
import { User } from '../types';
import { UNAUTHORIZED_EVENT, extractApiError } from '../services/api';
import {
  getCurrentAdmin,
  loginAdmin,
  logoutAdmin,
  updateAdminProfile,
} from '../services/authService';
import { AuthContext, UpdateProfilePayload } from './authContextInstance';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);

  useEffect(() => {
    // Ensure no legacy auth tokens remain in localStorage
    localStorage.removeItem('flashads_admin_token_v1');
    localStorage.removeItem('flashads_client_admin_session_v1');

    let cancelled = false;
    getCurrentAdmin()
      .then((user) => {
        if (!cancelled) setCurrentUser(user);
      })
      .catch(() => {
        if (!cancelled) setCurrentUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsAuthLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setCurrentUser(null);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<void> => {
    try {
      const { user } = await loginAdmin(email, password);
      setCurrentUser(user);
    } catch (error) {
      throw new Error(extractApiError(error, 'Unable to sign in.').message);
    }
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await logoutAdmin();
    } finally {
      setCurrentUser(null);
    }
  }, []);

  const updateProfile = useCallback(async (payload: UpdateProfilePayload): Promise<User> => {
    try {
      const updated = await updateAdminProfile(payload);
      setCurrentUser(updated);
      return updated;
    } catch (error) {
      throw new Error(extractApiError(error, 'Failed to update profile.').message);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        isAuthLoading,
        login,
        logout,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
