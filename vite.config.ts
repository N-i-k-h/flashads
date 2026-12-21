import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const PLACEHOLDER_HOST_PATTERN = /(^|\.)(yourdomain\.com|example\.com|example\.org|example\.net)$/i;
const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)$/i;

function validateProductionApiUrl(mode: string, command: string) {
  return {
    name: 'flashads-validate-prod-api-url',
    configResolved() {
      if (command !== 'build' || mode !== 'production') {
        return;
      }
      const env = loadEnv(mode, process.cwd(), 'VITE_');
      const raw = (process.env.VITE_API_BASE_URL || env.VITE_API_BASE_URL || '').trim();
      if (!raw) {
        throw new Error(
          '[FlashAds Build] Missing VITE_API_BASE_URL for production build. Set VITE_API_BASE_URL=/api/v1 (same-origin Nginx proxy) or an explicit HTTPS API URL.'
        );
      }
      if (raw.startsWith('/')) {
        if (raw.startsWith('//')) {
          throw new Error('[FlashAds Build] VITE_API_BASE_URL cannot be protocol-relative.');
        }
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(raw);
      } catch {
        throw new Error(`[FlashAds Build] Invalid VITE_API_BASE_URL: "${raw}".`);
      }
      if (parsed.protocol !== 'https:') {
        throw new Error(
          `[FlashAds Build] Production VITE_API_BASE_URL must use HTTPS (or relative /api/v1): "${raw}".`
        );
      }
      if (LOCAL_HOST_PATTERN.test(parsed.hostname)) {
        throw new Error(
          `[FlashAds Build] Production VITE_API_BASE_URL cannot target localhost/loopback: "${parsed.hostname}".`
        );
      }
      if (PLACEHOLDER_HOST_PATTERN.test(parsed.hostname)) {
        throw new Error(
          `[FlashAds Build] Production VITE_API_BASE_URL cannot use a placeholder domain: "${parsed.hostname}".`
        );
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => ({
  plugins: [react(), validateProductionApiUrl(mode, command)],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'charts-vendor',
              test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor)[\\/]/,
            },
            {
              name: 'dnd-vendor',
              test: /node_modules[\\/]@dnd-kit[\\/]/,
            },
          ],
        },
      },
    },
  },
}));
