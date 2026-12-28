import { randomInt } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db/client.js";
import { residentInvites } from "../../db/schema/index.js";
import { hashToken } from "../../shared/utils/crypto.js";

// Telefonda okunurken karışan 0/O, 1/I/L gibi harfler yok
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const normalizeCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

type Target = { personId: number } | { userId: number };

function openInvitesOf(target: Target) {
  return and(
    "personId" in target
      ? eq(residentInvites.personId, target.personId)
      : eq(residentInvites.userId, target.userId),
    isNull(residentInvites.usedAt),
  );
}

export async function dropInvites(tx: Pick<typeof db, "delete">, target: Target): Promise<void> {
  await tx.delete(residentInvites).where(openInvitesOf(target));
}

/** Tek kullanımlık giriş kodu. Kodun kendisi saklanmaz; yeni kod verilince eskisi geçersiz olur. */
export async function createInvite(
  tx: Pick<typeof db, "delete" | "insert">,
  params: { tenantId: number; target: Target; days: number; createdBy: number | null },
): Promise<{ code: string; expiresAt: Date }> {
  const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  const expiresAt = new Date(Date.now() + params.days * 86_400_000);
  await dropInvites(tx, params.target);
  await tx.insert(residentInvites).values({
    tenantId: params.tenantId,
    ...params.target,
    codeHash: hashToken(code),
    expiresAt,
    createdBy: params.createdBy,
  });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt };
}
