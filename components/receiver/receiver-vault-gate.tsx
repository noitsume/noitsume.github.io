"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { VaultPublicGate } from "@/lib/vault/schemas";
import { Badge, Button, Surface } from "@/components/ui";

function formatCountdown(targetIso: string | null, nowMs: number) {
  if (!targetIso) return null;
  const diff = Math.max(0, Date.parse(targetIso) - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    expired: diff <= 0,
    days: String(days).padStart(2, "0"),
    hours: String(hours).padStart(2, "0"),
    minutes: String(minutes).padStart(2, "0"),
    seconds: String(seconds).padStart(2, "0"),
  };
}

export function ReceiverVaultGate({
  receiverId,
  gate,
  initialNowMs,
}: {
  receiverId: string;
  gate: VaultPublicGate;
  initialNowMs: number;
}) {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(initialNowMs);

  useEffect(() => {
    if (!gate.unlockAt) return;
    const targetMs = Date.parse(gate.unlockAt);
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= targetMs) {
        window.clearInterval(id);
        router.refresh();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [gate.unlockAt, router]);

  const timeLocked = gate.reason === "time_lock" || gate.reason === "time_and_passcode";
  const needsPasscode = gate.reason === "passcode" || gate.reason === "time_and_passcode";
  const countdown = timeLocked ? formatCountdown(gate.unlockAt, nowMs) : null;
  const formattedUnlockAt = gate.unlockAt
    ? new Intl.DateTimeFormat("id-ID", {
        dateStyle: "full",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(new Date(gate.unlockAt))
    : null;

  async function handleUnlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/receiver/${encodeURIComponent(receiverId)}/unlock`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ passcode }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error?.message ?? "Kunci rahasia tidak valid.");
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Gagal membuka kado kenangan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="vault-gate">
      <Surface className="vault-gate__card" tone="elevated">
        <div className="vault-gate__badges">
          <Badge>KAPSUL WAKTU KENANGIN.ID</Badge>
          <Badge>{timeLocked ? "Terjadwal" : "Terkunci Kode"}</Badge>
        </div>

        <p className="ui-eyebrow">KEJUTAN KHUSUS UNTUK {gate.recipientName.toUpperCase()}</p>
        <h1>{gate.roomTitle}</h1>

        {gate.teaserMessage ? (
          <blockquote className="vault-gate__teaser">&ldquo;{gate.teaserMessage}&rdquo;</blockquote>
        ) : (
          <p className="vault-gate__copy">
            Kado kenangan digital ini disimpan rapat di brankas server sampai waktunya dibuka.
          </p>
        )}

        {countdown && !countdown.expired ? (
          <div className="vault-gate__timer" aria-live="polite">
            <div>
              <strong>{countdown.days}</strong>
              <span>Hari</span>
            </div>
            <div>
              <strong>{countdown.hours}</strong>
              <span>Jam</span>
            </div>
            <div>
              <strong>{countdown.minutes}</strong>
              <span>Menit</span>
            </div>
            <div>
              <strong>{countdown.seconds}</strong>
              <span>Detik</span>
            </div>
          </div>
        ) : null}

        {formattedUnlockAt && timeLocked ? (
          <p className="vault-gate__schedule">
            Terbuka otomatis pada <strong>{formattedUnlockAt} WIB</strong>
          </p>
        ) : null}

        {needsPasscode ? (
          <form className="vault-gate__form" onSubmit={handleUnlock}>
            {gate.hint ? (
              <p className="vault-gate__hint">
                <strong>Petunjuk:</strong> {gate.hint}
              </p>
            ) : null}
            <label className="form-field">
              <span>Masukkan Kunci Rahasia</span>
              <input
                type="password"
                autoComplete="off"
                placeholder="Ketik kunci rahasia..."
                value={passcode}
                onChange={(event) => setPasscode(event.target.value)}
                disabled={busy}
                required
              />
            </label>
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={busy || timeLocked}>
              {timeLocked
                ? "Menunggu jadwal buka..."
                : busy
                  ? "Memverifikasi..."
                  : "Buka Kenangan"}
            </Button>
          </form>
        ) : null}
      </Surface>
    </main>
  );
}
