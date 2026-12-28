// Phones and screens by name. Only the ones that were needed so far; any other name is an error, as `...undefined` would silently change nothing.
// The entries for devices are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { lacks } from './job.mjs';

const VERSION = '156.0.0.0';
const known = {
  'Desktop Chrome': { userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${VERSION} Safari/537.36`, screen: { width: 1920, height: 1080 }, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, defaultBrowserType: 'chromium' },
  'Pixel 7': { userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${VERSION} Mobile Safari/537.36`, screen: { width: 412, height: 915 }, viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, defaultBrowserType: 'chromium' },
};
export const devices = new Proxy(known, { get(all, name) { if (typeof name === 'symbol' || name in all || name === 'then' || name === 'toJSON') return all[name]; throw lacks(`devices['${name}']`) } });
