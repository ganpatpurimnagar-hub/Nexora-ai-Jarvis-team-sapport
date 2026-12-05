import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Nexora AI Capacitor config.
 *
 * The Android APK only packages the static web UI (dist/).
 * All /api/* calls must reach a live Nexora backend.
 *
 * Option A (recommended): set VITE_API_BASE_URL at web build time so the
 * frontend calls your public backend directly (see src/services/api.ts).
 *
 * Option B: uncomment `server.url` below to load the whole UI from a remote
 * host (useful for debugging; requires network on device).
 */
const config: CapacitorConfig = {
  appId: 'com.jishantgoswami.nexora',
  appName: 'Nexora AI',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
  },
  // server: {
  //   url: 'https://your-nexora-backend.example.com',
  //   cleartext: false,
  // },
};

export default config;
