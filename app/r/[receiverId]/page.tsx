import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ReceiverExperience, ReceiverVaultGate } from "@/components/receiver";
import { ApiError } from "@/lib/http";
import { checkReceiverVaultAccess, vaultCookieName } from "@/lib/vault";
import { getPublishedReceiver } from "@/lib/receiver";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ receiverId: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { receiverId } = await params;
  try {
    const manifest = await getPublishedReceiver(receiverId);
    return {
      title: `${manifest.room.recipientName} · Kenangin.id`,
      description: `Sebuah kenangan untuk ${manifest.room.recipientName}.`,
    };
  } catch {
    return { title: "Receiver · Kenangin.id" };
  }
}

async function getReceiverAccessOrNotFound(receiverId: string, unlockToken: string | null) {
  try {
    return await checkReceiverVaultAccess(receiverId, unlockToken);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export default async function ReceiverPage({ params }: PageProps) {
  const { receiverId } = await params;
  const cookieStore = await cookies();
  const unlockToken = cookieStore.get(vaultCookieName(receiverId))?.value ?? null;
  const { manifest, gate, serverNowMs } = await getReceiverAccessOrNotFound(receiverId, unlockToken);

  if (gate.locked) {
    return <ReceiverVaultGate receiverId={receiverId} gate={gate} initialNowMs={serverNowMs} />;
  }

  return <ReceiverExperience manifest={manifest} />;
}
