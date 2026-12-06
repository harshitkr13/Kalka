import { describe, expect, it } from 'vitest';
import {
  assertSafeConnectedTestDb,
  resolveSafeLocalTestTarget,
} from './helpers/integrationDbGuard';

describe('Phase 2H — Native MongoDB Integration Safety Guard', () => {
  it('rejects non-test NODE_ENV, missing URI, SRV/remote/mixed hosts, unsafe URI options, and protected DB names', () => {
    expect(() =>
      resolveSafeLocalTestTarget({ NODE_ENV: 'production', MONGODB_TEST_URI: 'mongodb://127.0.0.1:27017' })
    ).toThrow(/NODE_ENV must be 'test'/i);

    expect(() =>
      resolveSafeLocalTestTarget({ NODE_ENV: 'test', MONGODB_URI: 'mongodb+srv://prod:pass@cluster.mongodb.net/kalka' })
    ).toThrow(/MONGODB_TEST_URI is required/i);

    expect(() =>
      resolveSafeLocalTestTarget({
        NODE_ENV: 'test',
        MONGODB_TEST_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/kalka_test',
      })
    ).toThrow(/mongodb:\/\/ scheme/i);

    expect(() =>
      resolveSafeLocalTestTarget({
        NODE_ENV: 'test',
        MONGODB_TEST_URI: 'mongodb://127.0.0.1:27017,db.prod.internal:27017/kalka_test',
      })
    ).toThrow(/single standalone loopback host/i);

    expect(() =>
      resolveSafeLocalTestTarget({
        NODE_ENV: 'test',
        MONGODB_TEST_URI: 'mongodb://evil.remote.host:27017/kalka_test',
      })
    ).toThrow(/non-loopback host/i);

    expect(() =>
      resolveSafeLocalTestTarget({
        NODE_ENV: 'test',
        MONGODB_TEST_URI: 'mongodb://127.0.0.1:27017/kalka_int?replicaSet=rs0',
      })
    ).toThrow(/unsafe MongoDB URI option/i);

    for (const badDb of ['kalka', 'kalka_co', 'kalka_prod', 'admin', 'test', 'production']) {
      expect(() =>
        resolveSafeLocalTestTarget({
          NODE_ENV: 'test',
          MONGODB_TEST_URI: `mongodb://127.0.0.1:27017/${badDb}`,
        })
      ).toThrow(/unsafe target database name/i);
    }
  });

  it('generates unique ephemeral database names on valid loopback targets and blocks mismatched drops', () => {
    const target = resolveSafeLocalTestTarget({
      NODE_ENV: 'test',
      MONGODB_TEST_URI: 'mongodb://127.0.0.1:27017/kalka_integration_seed',
    });

    expect(target.host).toBe('127.0.0.1');
    expect(target.dbName).toMatch(/^kalka_int_test_\d+_/);
    expect(target.uri).toBe(`mongodb://127.0.0.1:27017/${target.dbName}`);

    expect(() =>
      assertSafeConnectedTestDb(
        { readyState: 1, host: '127.0.0.1', name: 'kalka' },
        target
      )
    ).toThrow(/Refusing destructive cleanup/i);

    expect(() =>
      assertSafeConnectedTestDb(
        { readyState: 1, host: 'remote.host', name: target.dbName },
        target
      )
    ).toThrow(/Refusing destructive cleanup/i);

    expect(() =>
      assertSafeConnectedTestDb(
        { readyState: 1, host: '127.0.0.1', name: target.dbName },
        target
      )
    ).not.toThrow();
  });
});
