#!/usr/bin/env node
/**
 * Runs one of the SQL verification suites against the development database.
 *
 * Exists because `psql -U postgres` prompts for a password, and a prompt in a
 * script with no terminal does not fail — it *hangs*, which reads like a slow
 * query rather than a missing credential. The password already lives in
 * `DATABASE_URL`; this hands psql the whole URI so it decodes its own
 * percent-escapes, and fails loudly when the variable is absent.
 *
 *   npm run verify:invariants -w @vahi/api
 *   npm run verify:rls        -w @vahi/api
 */
import { spawnSync } from 'node:child_process';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/verify.mjs <path-to-sql-file>');
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Run through dotenv, or copy .env.example to .env.');
  process.exit(1);
}

/**
 * These suites connect as the owner, not as `vahi_app`. That is the point of
 * the RLS one: it sets the unprivileged role itself and then *attempts* the
 * forbidden operations, so it has to start from a role that could otherwise
 * succeed. Running it as the application role would prove nothing.
 *
 * `?schema=public` is Prisma's parameter, not PostgreSQL's, and psql rejects it.
 */
const parsed = new URL(url);
parsed.search = '';

const result = spawnSync('psql', [parsed.toString(), '-v', 'ON_ERROR_STOP=0', '-f', file], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(`Could not run psql: ${result.error.message}`);
  console.error('psql must be on PATH — it ships with the PostgreSQL client tools.');
  process.exit(1);
}

process.exit(result.status ?? 1);
