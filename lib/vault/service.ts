import "server-only";

import { firestoreDb, nullableIsoString, toIsoString, toTimestamp } from "@/lib/data/firestore/shared";
import { ApiError } from "@/lib/http";
import { getPublishedReceiver } from "@/lib/receiver";
import { getOwnedRoom } from "@/lib/rooms";
import {
  evaluateVaultLock,
  hashPasscode,
  signVaultUnlockToken,
  vaultCookieName,
  verifyPasscode,
} from "./crypto";
import {
  vaultConfigRecordSchema,
  vaultOwnerViewSchema,
  type VaultConfigRecord,
  type VaultOwnerView,
  type VaultPublicGate,
  type VaultUpsertInput,
} from "./schemas";

function vaultDocRef(roomId: string) {
  return firestoreDb().collection("rooms").doc(roomId).collection("vault").doc("config");
}

export function toOwnerView(record: VaultConfigRecord | null): VaultOwnerView {
  if (!record) {
    return vaultOwnerViewSchema.parse({
      enabled: false,
      unlockAt: null,
      hint: null,
      teaserMessage: null,
      hasPasscode: false,
      updatedAt: null,
    });
  }
  return vaultOwnerViewSchema.parse({
    enabled: record.enabled,
    unlockAt: record.unlockAt,
    hint: record.hint,
    teaserMessage: record.teaserMessage,
    hasPasscode: Boolean(record.passcodeHash && record.passcodeSalt),
    updatedAt: record.updatedAt,
  });
}

export async function getRoomVaultConfig(roomId: string): Promise<VaultConfigRecord | null> {
  const snapshot = await vaultDocRef(roomId).get();
  if (!snapshot.exists) return null;
  const data = snapshot.data();
  if (!data) return null;

  return vaultConfigRecordSchema.parse({
    enabled: Boolean(data.enabled),
    unlockAt: nullableIsoString(data.unlockAt),
    hint: typeof data.hint === "string" ? data.hint : null,
    teaserMessage: typeof data.teaserMessage === "string" ? data.teaserMessage : null,
    passcodeHash: typeof data.passcodeHash === "string" ? data.passcodeHash : null,
    passcodeSalt: typeof data.passcodeSalt === "string" ? data.passcodeSalt : null,
    updatedAt: toIsoString(data.updatedAt),
  });
}

export async function getOwnedRoomVault(ownerUid: string, roomId: string): Promise<VaultOwnerView> {
  await getOwnedRoom(ownerUid, roomId);
  const record = await getRoomVaultConfig(roomId);
  return toOwnerView(record);
}

export async function upsertOwnedRoomVault(
  ownerUid: string,
  roomId: string,
  rawInput: VaultUpsertInput,
): Promise<VaultOwnerView> {
  await getOwnedRoom(ownerUid, roomId);
  const existing = await getRoomVaultConfig(roomId);

  let passcodeHash: string | null = existing?.passcodeHash ?? null;
  let passcodeSalt: string | null = existing?.passcodeSalt ?? null;

  if (rawInput.clearPasscode) {
    passcodeHash = null;
    passcodeSalt = null;
  } else if (rawInput.passcode) {
    const hashed = hashPasscode(rawInput.passcode);
    passcodeHash = hashed.hash;
    passcodeSalt = hashed.salt;
  }

  const unlockAt = rawInput.unlockAt === undefined ? (existing?.unlockAt ?? null) : rawInput.unlockAt;
  const hint = rawInput.hint === undefined ? (existing?.hint ?? null) : (rawInput.hint || null);
  const teaserMessage =
    rawInput.teaserMessage === undefined
      ? (existing?.teaserMessage ?? null)
      : (rawInput.teaserMessage || null);

  if (rawInput.enabled && !unlockAt && !passcodeHash) {
    throw new ApiError(
      "VAULT_RULE_REQUIRED",
      "Aktifkan minimal jadwal Kapsul Waktu atau Kunci Rahasia.",
      400,
    );
  }

  const updatedAt = new Date().toISOString();
  const record: VaultConfigRecord = vaultConfigRecordSchema.parse({
    enabled: rawInput.enabled,
    unlockAt,
    hint,
    teaserMessage,
    passcodeHash,
    passcodeSalt,
    updatedAt,
  });

  await vaultDocRef(roomId).set({
    enabled: record.enabled,
    unlockAt: toTimestamp(record.unlockAt),
    hint: record.hint,
    teaserMessage: record.teaserMessage,
    passcodeHash: record.passcodeHash,
    passcodeSalt: record.passcodeSalt,
    updatedAt: toTimestamp(record.updatedAt),
  });

  return toOwnerView(record);
}

export async function deleteOwnedRoomVault(ownerUid: string, roomId: string) {
  await getOwnedRoom(ownerUid, roomId);
  await vaultDocRef(roomId).delete();
  return { deleted: true as const };
}

export async function checkReceiverVaultAccess(
  receiverId: string,
  unlockToken?: string | null,
) {
  const manifest = await getPublishedReceiver(receiverId);
  const config = await getRoomVaultConfig(manifest.room.id);
  const serverNowMs = Date.now();
  const evaluation = evaluateVaultLock(config, {
    receiverId,
    nowMs: serverNowMs,
    unlockToken,
  });

  const gate: VaultPublicGate = {
    locked: evaluation.locked,
    reason: evaluation.reason,
    unlockAt: config?.unlockAt ?? null,
    hint: config?.hint ?? null,
    teaserMessage: config?.teaserMessage ?? null,
    recipientName: manifest.room.recipientName,
    roomTitle: manifest.room.title,
  };

  return { manifest, gate, config, serverNowMs };
}

export async function verifyAndUnlockReceiverVault(
  receiverId: string,
  passcode: string,
) {
  const manifest = await getPublishedReceiver(receiverId);
  const config = await getRoomVaultConfig(manifest.room.id);
  const cookieName = vaultCookieName(receiverId);

  if (!config || !config.enabled) {
    return { unlocked: true as const, token: null, cookieName };
  }

  if (config.unlockAt && Date.parse(config.unlockAt) > Date.now()) {
    throw new ApiError(
      "VAULT_TIME_LOCKED",
      "Kapsul waktu belum mencapai jadwal buka.",
      423,
    );
  }

  if (!config.passcodeHash || !config.passcodeSalt) {
    return { unlocked: true as const, token: null, cookieName };
  }

  if (!verifyPasscode(passcode, config.passcodeSalt, config.passcodeHash)) {
    throw new ApiError(
      "INVALID_PASSCODE",
      "Kunci rahasia tidak cocok. Periksa kembali petunjuknya.",
      403,
    );
  }

  const token = signVaultUnlockToken({
    receiverId,
    vaultUpdatedAt: config.updatedAt,
  });

  return { unlocked: true as const, token, cookieName };
}

export function vaultCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24,
  };
}
