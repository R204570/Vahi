/**
 * @vahi/contracts — the single source of truth shared by the API and the browser.
 *
 * TR-3.3.2: the web app imports domain types from here and never hand-writes
 * them. TR-5.2: the same Zod schemas validate the request at the API boundary
 * and the form in the browser, so validation cannot drift between the two.
 */

export * from './money.js';
export * from './identifiers.js';
export * from './fiscal.js';
export * from './permissions.js';
export * from './http.js';
export * from './ledger.js';
export * from './gst.js';
export * from './words.js';
export * from './auth.js';
