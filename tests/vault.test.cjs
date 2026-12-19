/* eslint-disable @typescript-eslint/no-require-imports */
require('./register.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateVaultLock,
  hashPasscode,
  signVaultUnlockToken,
  vaultCookieName,
  verifyPasscode,
  verifyVaultUnlockToken,
} = require('../lib/vault/crypto.ts');
const { vaultUpsertRequestSchema } = require('../lib/vault/schemas.ts');

test('hashPasscode produces salted scrypt digests that verify trimmed input and reject wrong passcodes', () => {
  const first = hashPasscode('  24082024  ');
  const second = hashPasscode('24082024');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(verifyPasscode('24082024', first.salt, first.hash), true);
  assert.equal(verifyPasscode('  24082024 ', first.salt, first.hash), true);
  assert.equal(verifyPasscode('00000000', first.salt, first.hash), false);
});

test('stateless HMAC vault unlock tokens verify across Pods and reject tampering, expiry, wrong receiver, or rotated passcode', () => {
  const receiverId = 'receiver_abc123';
  const vaultUpdatedAt = '2026-12-18T10:00:00.000Z';
  const nowMs = Date.parse('2026-12-18T10:05:00.000Z');
  const sharedClusterSecret = 'shared-k8s-secret-across-3-pods';

  const token = signVaultUnlockToken({
    receiverId,
    vaultUpdatedAt,
    ttlSeconds: 3600,
    nowMs,
    secret: sharedClusterSecret,
  });

  assert.equal(
    verifyVaultUnlockToken(token, { receiverId, vaultUpdatedAt, nowMs: nowMs + 60_000, secret: sharedClusterSecret }),
    true,
  );
  assert.equal(
    verifyVaultUnlockToken(token + 'x', { receiverId, vaultUpdatedAt, nowMs, secret: sharedClusterSecret }),
    false,
  );
  assert.equal(
    verifyVaultUnlockToken(token, { receiverId: 'receiver_other', vaultUpdatedAt, nowMs, secret: sharedClusterSecret }),
    false,
  );
  assert.equal(
    verifyVaultUnlockToken(token, { receiverId, vaultUpdatedAt: '2026-12-18T11:00:00.000Z', nowMs, secret: sharedClusterSecret }),
    false,
  );
  assert.equal(
    verifyVaultUnlockToken(token, { receiverId, vaultUpdatedAt, nowMs: nowMs + 3601_000, secret: sharedClusterSecret }),
    false,
  );
  assert.equal(vaultCookieName('receiver_abc/123'), 'kenangin_vault_receiver_abc123');
});

test('evaluateVaultLock enforces disabled, time lock, passcode lock, combined lock, and unlocked states', () => {
  const receiverId = 'receiver_demo01';
  const updatedAt = '2026-12-18T10:00:00.000Z';
  const secret = 'pod-secret';
  const nowMs = Date.parse('2026-12-18T10:30:00.000Z');
  const futureUnlock = '2026-12-18T12:00:00.000Z';
  const pastUnlock = '2026-12-18T10:15:00.000Z';
  const { hash, salt } = hashPasscode('kenangan24');
  const validToken = signVaultUnlockToken({ receiverId, vaultUpdatedAt: updatedAt, nowMs, secret });

  assert.deepEqual(evaluateVaultLock(null, { receiverId, nowMs, secret }), { locked: false, reason: null });
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: false, unlockAt: futureUnlock, hint: null, teaserMessage: null, passcodeHash: hash, passcodeSalt: salt, updatedAt },
      { receiverId, nowMs, secret },
    ),
    { locked: false, reason: null },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: futureUnlock, hint: null, teaserMessage: null, passcodeHash: null, passcodeSalt: null, updatedAt },
      { receiverId, nowMs, secret },
    ),
    { locked: true, reason: 'time_lock' },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: pastUnlock, hint: null, teaserMessage: null, passcodeHash: null, passcodeSalt: null, updatedAt },
      { receiverId, nowMs, secret },
    ),
    { locked: false, reason: null },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: null, hint: 'Tanggal jadian', teaserMessage: null, passcodeHash: hash, passcodeSalt: salt, updatedAt },
      { receiverId, nowMs, unlockToken: null, secret },
    ),
    { locked: true, reason: 'passcode' },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: null, hint: 'Tanggal jadian', teaserMessage: null, passcodeHash: hash, passcodeSalt: salt, updatedAt },
      { receiverId, nowMs, unlockToken: validToken, secret },
    ),
    { locked: false, reason: null },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: futureUnlock, hint: 'Tanggal jadian', teaserMessage: null, passcodeHash: hash, passcodeSalt: salt, updatedAt },
      { receiverId, nowMs, unlockToken: validToken, secret },
    ),
    { locked: true, reason: 'time_lock' },
  );
  assert.deepEqual(
    evaluateVaultLock(
      { enabled: true, unlockAt: futureUnlock, hint: 'Tanggal jadian', teaserMessage: null, passcodeHash: hash, passcodeSalt: salt, updatedAt },
      { receiverId, nowMs, unlockToken: null, secret },
    ),
    { locked: true, reason: 'time_and_passcode' },
  );
});

test('vaultUpsertRequestSchema validates passcode length and accepts valid vault settings', () => {
  assert.equal(vaultUpsertRequestSchema.safeParse({ enabled: true, passcode: '123' }).success, false);
  const valid = vaultUpsertRequestSchema.safeParse({
    enabled: true,
    unlockAt: '2026-12-20T00:00:00.000Z',
    hint: 'Nama panggilan kita',
    teaserMessage: 'Buka tepat pukul 00:00 nanti ya!',
    passcode: 'bintang24',
  });
  assert.equal(valid.success, true);
});
