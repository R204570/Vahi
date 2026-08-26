#!/usr/bin/env node
/**
 * Creates (or recreates) the test database and applies every migration.
 *
 * Separate from development on purpose. Sharing one database meant a fixture
 * left behind by an earlier run changed what a later run measured — which
 * caused two false results already: a test that looked up a user by a fixed
 * phone number and found the previous run's, and an audit-chain check counting
 * breaks a previous run had deliberately created.
 *
 *   npm run db:test:setup -w @vahi/api
 */
import { execSync } from 'node:child_process';

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('TEST_DATABASE_URL is not set. Run through dotenv, or copy .env.example.');
  process.exit(1);
}

const parsed = new URL(url);
const database = parsed.pathname.replace(/^\//, '');

/**
 * `?schema=public` is Prisma's, not PostgreSQL's — psql rejects it outright
 * with "invalid URI query parameter". Strip every parameter for the admin
 * connection; none of them mean anything to psql.
 */
const adminUrl = new URL(url);
adminUrl.pathname = '/postgres';
adminUrl.search = '';

const run = (command, env = {}) =>
  execSync(command, { stdio: 'inherit', env: { ...process.env, ...env } });

const psql = (sql) =>
  run(`psql "${adminUrl.toString()}" -v ON_ERROR_STOP=1 -c "${sql}"`);

console.log(`Recreating ${database}…`);
// FORCE so an open connection from a previous run does not block the drop.
psql(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
psql(`CREATE DATABASE ${database}`);

console.log('Applying migrations…');
run('npx prisma migrate deploy', { DATABASE_URL: url });

console.log(`\n${database} is ready.`);
