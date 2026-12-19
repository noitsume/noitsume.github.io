import { z } from "zod";

export const vaultLockReasonSchema = z.enum([
  "time_lock",
  "passcode",
  "time_and_passcode",
]);

export const vaultConfigRecordSchema = z.object({
  enabled: z.boolean(),
  unlockAt: z.string().datetime().nullable(),
  hint: z.string().max(160).nullable(),
  teaserMessage: z.string().max(300).nullable(),
  passcodeHash: z.string().min(1).nullable(),
  passcodeSalt: z.string().min(1).nullable(),
  updatedAt: z.string().datetime(),
});

export const vaultOwnerViewSchema = z.object({
  enabled: z.boolean(),
  unlockAt: z.string().datetime().nullable(),
  hint: z.string().max(160).nullable(),
  teaserMessage: z.string().max(300).nullable(),
  hasPasscode: z.boolean(),
  updatedAt: z.string().datetime().nullable(),
});

export const vaultUpsertRequestSchema = z.object({
  enabled: z.boolean(),
  unlockAt: z.string().datetime().nullable().optional(),
  hint: z.string().trim().max(160, "Petunjuk maksimal 160 karakter.").nullable().optional(),
  teaserMessage: z.string().trim().max(300, "Pesan teaser maksimal 300 karakter.").nullable().optional(),
  passcode: z
    .string()
    .trim()
    .min(4, "Kunci rahasia minimal 4 karakter.")
    .max(64, "Kunci rahasia maksimal 64 karakter.")
    .nullable()
    .optional(),
  clearPasscode: z.boolean().optional(),
});

export const vaultUnlockRequestSchema = z.object({
  passcode: z
    .string()
    .trim()
    .min(1, "Masukkan kunci rahasia.")
    .max(64, "Kunci rahasia maksimal 64 karakter."),
});

export const vaultPublicGateSchema = z.object({
  locked: z.boolean(),
  reason: vaultLockReasonSchema.nullable(),
  unlockAt: z.string().datetime().nullable(),
  hint: z.string().nullable(),
  teaserMessage: z.string().nullable(),
  recipientName: z.string(),
  roomTitle: z.string(),
});

export type VaultLockReason = z.infer<typeof vaultLockReasonSchema>;
export type VaultConfigRecord = z.infer<typeof vaultConfigRecordSchema>;
export type VaultOwnerView = z.infer<typeof vaultOwnerViewSchema>;
export type VaultUpsertInput = z.infer<typeof vaultUpsertRequestSchema>;
export type VaultUnlockInput = z.infer<typeof vaultUnlockRequestSchema>;
export type VaultPublicGate = z.infer<typeof vaultPublicGateSchema>;
