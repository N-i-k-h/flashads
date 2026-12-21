import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import {
  resolveApiBaseUrl,
  setCsrfToken,
  getCsrfToken,
  extractApiError,
  apiClient,
  UNAUTHORIZED_EVENT,
} from '../services/api';

describe('API configuration and interceptors', () => {
  beforeEach(() => {
    setCsrfToken(null);
    document.cookie = 'flashads_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('validates VITE_API_BASE_URL strictly in production', () => {
    expect(resolveApiBaseUrl('/api/v1', true)).toBe('/api/v1');
    expect(resolveApiBaseUrl('https://api.flashads.example/api/v1/', true)).toBe(
      'https://api.flashads.example/api/v1'
    );
    expect(() => resolveApiBaseUrl('', true)).toThrow();
    expect(() => resolveApiBaseUrl('http://api.flashads.example/api/v1', true)).toThrow();
    expect(() => resolveApiBaseUrl('https://localhost:5000/api/v1', true)).toThrow();
    expect(() => resolveApiBaseUrl('https://api.yourdomain.com/api/v1', true)).toThrow();
    expect(() => resolveApiBaseUrl('//evil.example/api/v1', true)).toThrow();
    expect(resolveApiBaseUrl('', false)).toBe('http://localhost:5000/api/v1');
  });

  it('uses memory CSRF token fallback when cookie is absent', () => {
    expect(getCsrfToken()).toBeNull();
    setCsrfToken('csrf-memory-token');
    expect(getCsrfToken()).toBe('csrf-memory-token');
    setCsrfToken(null);
    expect(getCsrfToken()).toBeNull();
  });

  it('does NOT dispatch unauthorized event when refresh fails with transient 500 error', async () => {
    const unauthorizedListener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedListener);
    setCsrfToken('keep-me');

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        throw new axios.AxiosError(
          'Server unavailable',
          'ERR_BAD_RESPONSE',
          config,
          undefined,
          {
            status: 503,
            statusText: 'Service Unavailable',
            headers: {},
            config,
            data: { error: { code: 'DB_DOWN', message: 'Temporarily down' } },
          }
        );
      }
      throw new axios.AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config,
        data: { error: { code: 'UNAUTHORIZED', message: 'Token expired' } },
      });
    };

    try {
      await expect(apiClient.get('/screens')).rejects.toThrow();
      expect(unauthorizedListener).not.toHaveBeenCalled();
      expect(getCsrfToken()).toBe('keep-me');
    } finally {
      apiClient.defaults.adapter = originalAdapter;
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedListener);
    }
  });

  it('dispatches unauthorized event when refresh explicitly returns 401', async () => {
    const unauthorizedListener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedListener);
    setCsrfToken('clear-me');

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      throw new axios.AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config,
        data: { error: { code: 'UNAUTHORIZED', message: 'Invalid session' } },
      });
    };

    try {
      await expect(apiClient.get('/screens')).rejects.toThrow();
      expect(unauthorizedListener).toHaveBeenCalledTimes(1);
      expect(getCsrfToken()).toBeNull();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedListener);
    }
  });

  it('extracts structured API error messages and network fallbacks', () => {
    const networkErr = new axios.AxiosError('Network Error', 'ERR_NETWORK');
    expect(extractApiError(networkErr).message).toContain('Cannot reach Flash Ads backend API');
  });
});
