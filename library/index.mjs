// Owl Headless as a library, with the names of Playwright. docs/LIBRARY.md says what is there, what is missing and what differs.
import { BrowserType } from './browser.mjs';
import { devices } from './devices.mjs';
import { errors, lacks } from './job.mjs';
import { setTestId } from './element.mjs';

export const chromium = new BrowserType();
/** Anything asked of these says that only Chrome is there. */
const absent = name => new Proxy({}, { get(_, k) { if (typeof k === 'symbol' || k === 'then' || k === 'toJSON') return undefined; if (k === 'name') return () => name; throw lacks(`the browser ${name} (${name}.${k})`) } });
export const firefox = absent('firefox');
export const webkit = absent('webkit');
export const selectors = { setTestIdAttribute: setTestId, register() { throw lacks('selectors.register()') } };
export const request = { newContext() { throw lacks('request.newContext()') } };
export { devices, errors };
export default { chromium, firefox, webkit, selectors, devices, errors, request };
