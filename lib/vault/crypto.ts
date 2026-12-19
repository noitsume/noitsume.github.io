import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { VaultConfigRecord, VaultLockReason } from "./schemas";

const DEFAULT_UNLOCK_TTL_SECONDS = 60 * 60 * 24;

export function normalizePasscode(raw: string): string {
  return raw.trim();
}

export function hashPasscode(passcode: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(normalizePasscode(passcode), actualSalt, 32).toString("hex");
  return { hash: derived, salt: actualSalt };
}

export function verifyPasscode(passcode: string, salt: string, expectedHash: string): boolean {
  const normalized = normalizePasscode(passcode);
  if (!normalized || !salt || !expectedHash) return false;
  const candidate = scryptSync(normalized, salt, 32);
  const expected = Buffer.from(expectedHash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export function deriveVaultSigningKey(rawSecret?: string): Buffer {
  const source =
    rawSecret ??
    process.env.VAULT_SIGNING_SECRET ??
    process.env.FIREBASE_PRIVATE_KEY ??
    process.env.B2_APPLICATION_KEY ??
    "kenangin-vault-local-fallback";
  return createHash("sha256").update(`kenangin:vault:hmac:v1:${source}`).digest();
}

export function vaultCookieName(receiverId: string): string {
  return `kenangin_vault_${receiverId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`;
}

type VaultTokenPayload = {
  r: string;
  v: string;
  exp: number;
};

export function signVaultUnlockToken(params: {
  receiverId: string;
  vaultUpdatedAt: string;
  ttlSeconds?: number;
  nowMs?: number;
  secret?: string;
}): string {
  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttl = params.ttlSeconds ?? DEFAULT_UNLOCK_TTL_SECONDS;
  const payload: VaultTokenPayload = {
    r: params.receiverId,
    v: params.vaultUpdatedAt,
    exp: nowSeconds + ttl,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", deriveVaultSigningKey(params.secret))
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyVaultUnlockToken(
  token: string | null | undefined,
  params: {
    receiverId: string;
    vaultUpdatedAt: string;
    nowMs?: number;
    secret?: string;
  },
): boolean {
  if (!token) return false;
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex === token.length - 1) return false;
  const encodedPayload = token.slice(0, dotIndex);
  const providedSig = token.slice(dotIndex + 1);
  if (!encodedPayload || !providedSig || providedSig.includes(".")) return false;

  const expectedSig = createHmac("sha256", deriveVaultSigningKey(params.secret))
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Partial<VaultTokenPayload>;
    const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
    return (
      parsed.r === params.receiverId &&
      parsed.v === params.vaultUpdatedAt &&
      typeof parsed.exp === "number" &&
      parsed.exp > nowSeconds
    );
  } catch {
    return false;
  }
}

export function evaluateVaultLock(
  config: VaultConfigRecord | null,
  params: {
    receiverId: string;
    nowMs?: number;
    unlockToken?: string | null;
    secret?: string;
  },
): { locked: boolean; reason: VaultLockReason | null } {
  if (!config || !config.enabled) {
    return { locked: false, reason: null };
  }

  const nowMs = params.nowMs ?? Date.now();
  const timeLocked = Boolean(config.unlockAt && Date.parse(config.unlockAt) > nowMs);
  const hasPasscode = Boolean(config.passcodeHash && config.passcodeSalt);
  const passcodeOk =
    hasPasscode &&
    verifyVaultUnlockToken(params.unlockToken, {
      receiverId: params.receiverId,
      vaultUpdatedAt: config.updatedAt,
      nowMs,
      secret: params.secret,
    });
  const passcodeLocked = hasPasscode && !passcodeOk;

  let reason: VaultLockReason | null = null;
  if (timeLocked && passcodeLocked) reason = "time_and_passcode";
  else if (timeLocked) reason = "time_lock";
  else if (passcodeLocked) reason = "passcode";

  return {
    locked: timeLocked || passcodeLocked,
    reason,
  };
}
