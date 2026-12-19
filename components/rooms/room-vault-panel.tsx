"use client";

import { useState, type FormEvent } from "react";
import { getCsrfToken } from "@/lib/auth/client";
import type { VaultOwnerView } from "@/lib/vault/schemas";
import { Badge, Button, ExternalLinkIcon, Surface } from "@/components/ui";

function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function localInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("Format tanggal dan jam buka Kapsul Waktu tidak valid.");
  }
  return date.toISOString();
}

function futureLocalInput(minutesAhead: number): string {
  return isoToLocalInput(new Date(Date.now() + minutesAhead * 60_000).toISOString());
}

export function RoomVaultPanel({
  roomId,
  receiverId,
  recipientName,
  initialVault,
}: {
  roomId: string;
  receiverId: string | null;
  recipientName: string;
  initialVault: VaultOwnerView;
}) {
  const [vault, setVault] = useState<VaultOwnerView>(initialVault);
  const [enabled, setEnabled] = useState(initialVault.enabled);
  const [unlockAtInput, setUnlockAtInput] = useState(() => isoToLocalInput(initialVault.unlockAt));
  const [hint, setHint] = useState(initialVault.hint ?? "");
  const [teaserMessage, setTeaserMessage] = useState(initialVault.teaserMessage ?? "");
  const [passcode, setPasscode] = useState("");
  const [clearPasscode, setClearPasscode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const unlockAt = localInputToIso(unlockAtInput);
      const trimmedPasscode = passcode.trim();
      const csrfToken = await getCsrfToken();
      const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/vault`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
        },
        credentials: "same-origin",
        body: JSON.stringify({
          enabled,
          unlockAt,
          hint: hint.trim() || null,
          teaserMessage: teaserMessage.trim() || null,
          passcode: trimmedPasscode ? trimmedPasscode : undefined,
          clearPasscode: clearPasscode && !trimmedPasscode ? true : undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.ok || !payload?.data?.vault) {
        throw new Error(payload?.error?.message ?? "Pengaturan Gift Vault gagal disimpan.");
      }

      const saved = payload.data.vault as VaultOwnerView;
      setVault(saved);
      setEnabled(saved.enabled);
      setUnlockAtInput(isoToLocalInput(saved.unlockAt));
      setHint(saved.hint ?? "");
      setTeaserMessage(saved.teaserMessage ?? "");
      setPasscode("");
      setClearPasscode(false);
      setNotice(
        saved.enabled
          ? `Kapsul Waktu & Kunci Rahasia untuk ${recipientName} berhasil disimpan ke Firestore.`
          : "Pengaturan Gift Vault disimpan dalam status nonaktif (terbuka bebas).",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Pengaturan Gift Vault gagal disimpan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const csrfToken = await getCsrfToken();
      const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/vault`, {
        method: "DELETE",
        headers: { "x-csrf-token": csrfToken },
        credentials: "same-origin",
      });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error?.message ?? "Gagal menghapus kunci Gift Vault.");
      }

      const cleared: VaultOwnerView = {
        enabled: false,
        unlockAt: null,
        hint: null,
        teaserMessage: null,
        hasPasscode: false,
        updatedAt: null,
      };
      setVault(cleared);
      setEnabled(false);
      setUnlockAtInput("");
      setHint("");
      setTeaserMessage("");
      setPasscode("");
      setClearPasscode(false);
      setNotice("Kunci Gift Vault dihapus. Tautan Receiver kini terbuka tanpa pembatas.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Gagal menghapus kunci Gift Vault.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Surface className="workspace-panel vault-panel" tone="quiet">
      <div className="vault-panel__header">
        <div>
          <p className="ui-eyebrow">GIFT VAULT · KAPSUL WAKTU & KUNCI RAHASIA</p>
          <h2>Lindungi kejutan sebelum waktunya</h2>
          <p>
            Atur jadwal buka otomatis atau kode rahasia pribadi untuk tautan Receiver{" "}
            <strong>{recipientName}</strong>. Server menahan data cerita dan media sampai kado dibuka.
          </p>
        </div>
        <div className="vault-panel__badges">
          <Badge>{vault.enabled ? "Kunci Aktif" : "Terbuka Bebas"}</Badge>
          {vault.hasPasscode ? <Badge>Passcode Tersimpan</Badge> : null}
        </div>
      </div>

      <form className="vault-panel__form" onSubmit={handleSave}>
        <label className="vault-panel__toggle">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          <span>Aktifkan Kapsul Waktu &amp; Kunci Rahasia pada tautan Receiver</span>
        </label>

        <div className="vault-panel__grid">
          <div className="form-field">
            <span>Jadwal Buka (Kapsul Waktu)</span>
            <input
              type="datetime-local"
              value={unlockAtInput}
              onChange={(event) => setUnlockAtInput(event.target.value)}
            />
            <div className="vault-panel__presets">
              <button
                className="ui-button ui-button--ghost"
                type="button"
                onClick={() => setUnlockAtInput(futureLocalInput(10))}
              >
                +10 menit
              </button>
              <button
                className="ui-button ui-button--ghost"
                type="button"
                onClick={() => setUnlockAtInput(futureLocalInput(60))}
              >
                +1 jam
              </button>
              <button
                className="ui-button ui-button--ghost"
                type="button"
                onClick={() => setUnlockAtInput("")}
              >
                Kosongkan jadwal
              </button>
            </div>
          </div>

          <label className="form-field">
            <span>Pertanyaan / Petunjuk Kunci</span>
            <input
              type="text"
              maxLength={160}
              placeholder="Contoh: Tanggal pertama kali kita bertemu? (DDMMYY)"
              value={hint}
              onChange={(event) => setHint(event.target.value)}
            />
            <small>Ditampilkan di halaman terkunci untuk membantu penerima menebak kode.</small>
          </label>
        </div>

        <label className="form-field">
          <span>Pesan Teaser (opsional)</span>
          <textarea
            rows={2}
            maxLength={300}
            placeholder="Contoh: Tunggu sampai jam 00.00 ya, ada kejutan spesial untukmu!"
            value={teaserMessage}
            onChange={(event) => setTeaserMessage(event.target.value)}
          />
        </label>

        <label className="form-field">
          <span>Kunci Rahasia (Passcode, min. 4 karakter)</span>
          <input
            type="password"
            autoComplete="new-password"
            maxLength={64}
            placeholder={
              vault.hasPasscode
                ? "Kosongkan untuk tetap memakai kunci lama, atau isi untuk mengganti"
                : "Contoh: bintang24"
            }
            value={passcode}
            onChange={(event) => {
              setPasscode(event.target.value);
              if (event.target.value.trim()) setClearPasscode(false);
            }}
          />
        </label>

        {vault.hasPasscode ? (
          <label className="vault-panel__toggle">
            <input
              type="checkbox"
              checked={clearPasscode}
              onChange={(event) => setClearPasscode(event.target.checked)}
            />
            <span>Hapus passcode saat menyimpan (hanya pakai jadwal waktu)</span>
          </label>
        ) : null}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="vault-panel__notice" role="status">
            {notice}
          </p>
        ) : null}

        <div className="vault-panel__actions">
          <Button type="submit" disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan Pengaturan Vault"}
          </Button>
          {(vault.enabled || vault.hasPasscode || vault.unlockAt) ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={handleDelete}>
              Hapus Kunci Vault
            </Button>
          ) : null}
          {receiverId ? (
            <a
              className="ui-button ui-button--secondary"
              href={`/r/${encodeURIComponent(receiverId)}`}
              rel="noreferrer"
              target="_blank"
            >
              <ExternalLinkIcon size={15} /> Uji Buka Tautan Receiver
            </a>
          ) : null}
        </div>
      </form>
    </Surface>
  );
}
