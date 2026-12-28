import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { loadEnv } from "../../config/env.js";
import { db } from "../../db/client.js";
import { kurums, refreshTokens, userRoles, users } from "../../db/schema/index.js";
import { permissionsForRoles, type SystemRole } from "../../shared/auth/rbac.js";
import { AppError } from "../../shared/errors/app-error.js";
import { syncResidentRoles } from "./resident-roles.js";
import { hashToken, newRefreshToken } from "../../shared/utils/crypto.js";

/** Sakin uygulamayı ayda bir açar; oturumu yönetim oturumundan uzun yaşar. */
const RESIDENT_REFRESH_MS = 90 * 24 * 60 * 60 * 1000;

function parseTtlToMs(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const n = Number(match[1]);
  const unit = match[2];
  const mult = unit === "s" ? 1000 : unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
  return n * mult;
}

/** Telefonu 5XXXXXXXXX biçimine getirir; cep telefonu değilse null döner. */
export function normalizeMobile(value: string): string | null {
  const digits = value.replace(/\D/g, "").replace(/^(0090|90|0)(?=5\d{9}$)/, "");
  return /^5\d{9}$/.test(digits) ? digits : null;
}

export async function issueSession(app: FastifyInstance, user: typeof users.$inferSelect) {
  const env = loadEnv();
  const [kurum] = await db
    .select({ code: kurums.code, name: kurums.name, status: kurums.status })
    .from(kurums)
    .where(eq(kurums.id, user.tenantId))
    .limit(1);
  if (kurum?.status !== "ACTIVE") {
    throw new AppError("SITE_SUSPENDED", "Bu sitenin kullanımı durdurulmuş.", 403);
  }
  // Taşınma, kiracı değişikliği ve yönetim görevi her oturumda yetkiye yansır
  if (user.personId) await db.transaction((tx) => syncResidentRoles(tx, user.tenantId, user.id, user.personId!));
  const rows = await db
    .select()
    .from(userRoles)
    .where(and(eq(userRoles.userId, user.id), eq(userRoles.tenantId, user.tenantId)));
  const roles = rows.map((r) => r.role as SystemRole);
  const siteIds = [...new Set(rows.map((r) => r.siteId).filter((id): id is number => typeof id === "number"))];
  const residentOnly = roles.every((r) => r === "OWNER" || r === "RENTER");

  const profile = {
    tenantId: user.tenantId,
    email: user.email ?? "",
    fullName: user.fullName,
    roles,
    siteIds,
  };
  const accessToken = await app.jwt.sign({ sub: user.id, ...profile }, { expiresIn: env.JWT_ACCESS_TTL });
  const refreshToken = newRefreshToken();
  await db.insert(refreshTokens).values({
    tenantId: user.tenantId,
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + (residentOnly ? RESIDENT_REFRESH_MS : parseTtlToMs(env.JWT_REFRESH_TTL))),
  });
  return {
    accessToken,
    refreshToken,
    user: { id: user.id, ...profile, permissions: [...permissionsForRoles(roles)] },
    site: { code: kurum.code, name: kurum.name },
  };
}

export async function revokeSessions(tx: Pick<typeof db, "update">, userId: number): Promise<void> {
  await tx
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}
