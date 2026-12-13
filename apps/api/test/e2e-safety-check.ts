import * as fs from 'node:fs';
import * as path from 'node:path';

function readDatabaseUrlFromEnvFile(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) {
    return undefined;
  }
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    if (line.startsWith('DATABASE_URL=')) {
      return line.slice('DATABASE_URL='.length).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return undefined;
}

function assertSafeE2eDatabase(): void {
  if ((process.env.NODE_ENV ?? '').trim().toLowerCase() === 'production') {
    throw new Error('Refusing to run E2E tests when NODE_ENV=production.');
  }

  const databaseUrl =
    process.env.DATABASE_URL?.trim() ||
    readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../../../.env')) ||
    readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../.env'));

  if (!databaseUrl) {
    throw new Error(
      'Refusing to run E2E tests: DATABASE_URL is not configured. Set $env:DATABASE_URL to an isolated test database.',
    );
  }

  let protocol = '';
  let hostname = '';
  let dbName = '';
  try {
    const parsed = new URL(databaseUrl);
    protocol = parsed.protocol.toLowerCase();
    hostname = parsed.hostname.trim().toLowerCase();
    dbName = parsed.pathname.replace(/^\//, '').trim().toLowerCase();
  } catch {
    throw new Error('Refusing to run E2E tests: DATABASE_URL is malformed.');
  }

  if ((protocol !== 'postgresql:' && protocol !== 'postgres:') || !hostname || !dbName) {
    throw new Error(
      'Refusing to run E2E tests: DATABASE_URL must be a valid PostgreSQL URL with a host and database name.',
    );
  }

  if (dbName.includes('prod')) {
    throw new Error(
      'Refusing to run E2E tests: target database name indicates a production database.',
    );
  }

  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isLocalHost) {
    return;
  }

  const expectedHost = (process.env.E2E_DATABASE_HOST ?? '').trim().toLowerCase();
  if (!expectedHost) {
    throw new Error(
      'Refusing to run E2E tests against a remote database without E2E_DATABASE_HOST. Set $env:E2E_DATABASE_HOST to your isolated test branch hostname.',
    );
  }

  if (hostname !== expectedHost) {
    throw new Error(
      'Refusing to run E2E tests: DATABASE_URL hostname does not match E2E_DATABASE_HOST.',
    );
  }

  const expectedDbName = (process.env.E2E_DATABASE_NAME ?? '').trim().toLowerCase();
  if (expectedDbName) {
    if (dbName !== expectedDbName) {
      throw new Error(
        'Refusing to run E2E tests: DATABASE_URL database name does not match E2E_DATABASE_NAME.',
      );
    }
  } else if (!dbName.includes('test')) {
    throw new Error(
      'Refusing to run E2E tests against a remote database whose name does not include "test" without E2E_DATABASE_NAME set.',
    );
  }
}

assertSafeE2eDatabase();
