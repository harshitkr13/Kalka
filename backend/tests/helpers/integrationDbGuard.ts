import crypto from 'node:crypto';
import type mongoose from 'mongoose';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const FORBIDDEN_DB_NAMES = new Set([
  'admin',
  'local',
  'config',
  'test',
  'kalka',
  'kalka_co',
  'kalka_prod',
  'kalka_production',
  'kalka_dev',
  'kalka_staging',
  'production',
  'staging',
]);

const FORBIDDEN_URI_PARAMS = new Set([
  'replicaset',
  'srvservicename',
  'srvmaxhosts',
  'loadbalanced',
]);

export interface SafeLocalTestTarget {
  uri: string;
  dbName: string;
  host: string;
  runId: string;
}

/**
 * Resolves and strictly validates a local loopback MongoDB test target.
 * Generates an ephemeral, per-run isolated database name so destructive
 * setup/cleanup can never target ordinary development or production databases.
 */
export function resolveSafeLocalTestTarget(
  envSource: NodeJS.ProcessEnv = process.env
): SafeLocalTestTarget {
  if (envSource.NODE_ENV !== 'test') {
    throw new Error(
      `Refusing to run DB integration suite: NODE_ENV must be 'test' (got '${envSource.NODE_ENV || 'unset'}').`
    );
  }

  const rawUri = (envSource.MONGODB_TEST_URI || '').trim();
  if (!rawUri) {
    throw new Error(
      'MONGODB_TEST_URI is required to run real database integration tests (e.g. mongodb://127.0.0.1:27017). Never falls back to MONGODB_URI.'
    );
  }

  if (!rawUri.startsWith('mongodb://')) {
    throw new Error(
      'MONGODB_TEST_URI must use the local mongodb:// scheme (mongodb+srv:// and remote hosts are blocked).'
    );
  }

  const withoutScheme = rawUri.slice('mongodb://'.length);
  const queryIdx = withoutScheme.indexOf('?');
  const pathAndAuthority = queryIdx === -1 ? withoutScheme : withoutScheme.slice(0, queryIdx);
  const queryString = queryIdx === -1 ? '' : withoutScheme.slice(queryIdx + 1);

  if (queryString) {
    const params = new URLSearchParams(queryString);
    for (const [key, val] of params.entries()) {
      const lowerKey = key.toLowerCase();
      if (FORBIDDEN_URI_PARAMS.has(lowerKey)) {
        throw new Error(
          `Refusing unsafe MongoDB URI option '${key}' in MONGODB_TEST_URI; integration suite requires an isolated single loopback instance.`
        );
      }
      if ((lowerKey === 'tls' || lowerKey === 'ssl') && val.toLowerCase() === 'true') {
        throw new Error(
          `Refusing TLS/SSL remote connection option '${key}=true' in MONGODB_TEST_URI.`
        );
      }
    }
  }

  const slashIdx = pathAndAuthority.indexOf('/');
  const authoritySection = slashIdx === -1 ? pathAndAuthority : pathAndAuthority.slice(0, slashIdx);
  const rawDbName = (slashIdx === -1 ? '' : pathAndAuthority.slice(slashIdx + 1)).trim();
  const authorityPart = authoritySection.split('@').pop() || '';
  const hosts = authorityPart
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);

  if (hosts.length === 0) {
    throw new Error('MONGODB_TEST_URI does not specify any host.');
  }
  if (hosts.length > 1) {
    throw new Error(
      'MONGODB_TEST_URI must target a single standalone loopback host (multi-host seed lists are blocked).'
    );
  }

  const hostEntry = hosts[0];
  const hostOnly = hostEntry.startsWith('[')
    ? hostEntry.slice(0, hostEntry.indexOf(']') + 1)
    : hostEntry.split(':')[0];

  if (!LOOPBACK_HOSTS.has(hostOnly.toLowerCase())) {
    throw new Error(
      `Refusing non-loopback host '${hostOnly}' in MONGODB_TEST_URI. Only localhost / 127.0.0.1 / ::1 are permitted.`
    );
  }

  if (rawDbName) {
    const normalizedDb = rawDbName.toLowerCase();
    if (
      FORBIDDEN_DB_NAMES.has(normalizedDb) ||
      normalizedDb.includes('prod') ||
      normalizedDb.includes('live')
    ) {
      throw new Error(
        `Refusing unsafe target database name '${rawDbName}' in MONGODB_TEST_URI.`
      );
    }
  }

  const runId = `${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const dbName = `kalka_int_test_${process.pid}_${runId}`;
  const uri = `mongodb://${authoritySection}/${dbName}`;

  return {
    uri,
    dbName,
    host: hostOnly.toLowerCase(),
    runId,
  };
}

/**
 * Verifies live Mongoose connection identity before executing any destructive database drop.
 * Fails closed if the actual connected host or database name deviates from expectations.
 */
export function assertSafeConnectedTestDb(
  connection: Pick<mongoose.Connection, 'readyState' | 'name' | 'host'>,
  expected: SafeLocalTestTarget
): void {
  if (connection.readyState !== 1) {
    throw new Error('Cannot drop database: Mongoose connection is not active.');
  }
  const actualHost = (connection.host || '').trim().toLowerCase();
  if (!LOOPBACK_HOSTS.has(actualHost) || actualHost !== expected.host) {
    throw new Error(
      `Refusing destructive cleanup: connected host '${actualHost || 'unknown'}' does not match verified loopback host '${expected.host}'.`
    );
  }
  if (!connection.name || connection.name !== expected.dbName || !connection.name.endsWith(expected.runId)) {
    throw new Error(
      `Refusing destructive cleanup: connected database '${connection.name || 'unknown'}' does not match generated ephemeral test database '${expected.dbName}'.`
    );
  }
}
