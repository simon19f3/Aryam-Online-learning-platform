import { defineConfig } from '@playwright/test';
export default defineConfig({
  use: {
    baseURL: 'http://localhost:3000',
    // Media tests must never capture audio or video from physical devices.
    channel: process.env.BROWSER_CHANNEL,
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    trace: 'off',
  },
  timeout: 45000,
  workers: 1,
});
