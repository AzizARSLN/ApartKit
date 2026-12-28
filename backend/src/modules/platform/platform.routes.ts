import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, pool } from "../../db/client.js";
import { kurums, refreshTokens, sites, userRoles, users } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId } from "../../shared/auth/auth-guards.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword } from "../../shared/utils/crypto.js";
import { createInvite } from "../auth/invites.js";
import { ensureKurumDefaults } from "./kurum-setup.js";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

async function platformOwner(request: FastifyRequest): Promise<void> {
  // Yetki token'dan değil veritabanından: geri alınan sistem sahipliği hemen biter
  const [row] = await db
    .select({ id: userRoles.id })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(sql`${userRoles.userId} = ${request.authUser.id} AND ${userRoles.role} = 'SUPER_ADMIN' AND ${users.status} = 'ACTIVE'`)
    .limit(1);
  if (!row) throw new AppError("FORBIDDEN", "Siteleri yalnızca sistem sahibi yönetebilir.", 403);
}

/** Sistemdeki siteler: yeni site açma ve durdurma. Bir sitenin verisi diğerine görünmez. */
export async function platformRoutes(app: FastifyInstance): Promise<void> {
  const guard = { preHandler: [authenticate, platformOwner] };

  app.get("/platform/sites", guard, async () => {
    const result = await pool.query<{
      id: string;
      name: string;
      code: string;
      status: string;
      created_at: Date;
      units: number;
      residents: number;
    }>(`
      SELECT k.id, k.name, k.code, k.status, k.created_at,
        (SELECT COUNT(*)::int FROM unit u WHERE u.tenant_id = k.id) AS units,
        (SELECT COUNT(*)::int FROM "user" a
          WHERE a.tenant_id = k.id AND a.person_id IS NOT NULL AND a.status = 'ACTIVE') AS residents
      FROM kurum k ORDER BY k.id
    `);
    return result.rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      code: r.code,
      status: r.status,
      createdAt: r.created_at,
      unitCount: r.units,
      appUserCount: r.residents,
    }));
  });

  app.post("/platform/sites", guard, async (request) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(200),
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9-]{3,32}$/, "Kod 3-32 karakter; harf, rakam ve tire olabilir."),
        address: optional(1000),
        phone: optional(32),
        adminName: z.string().trim().min(2).max(200),
        adminEmail: z.string().trim().toLowerCase().email("Geçerli bir e-posta yazın.").max(255),
      })
      .parse(request.body);
    const passwordHash = await hashPassword(randomBytes(32).toString("hex"));

    return db.transaction(async (tx) => {
      const [taken] = await tx
        .select({ id: kurums.id })
        .from(kurums)
        .where(eq(sql`upper(${kurums.code})`, body.code))
        .limit(1);
      if (taken) throw new AppError("CODE_TAKEN", "Bu kodla başka bir site var.", 409);
      const [kurum] = await tx
        .insert(kurums)
        .values({ name: body.name, code: body.code, address: body.address, phone: body.phone, status: "ACTIVE" })
        .returning();
      const [admin] = await tx
        .insert(users)
        .values({ tenantId: kurum.id, email: body.adminEmail, passwordHash, fullName: body.adminName, status: "INVITED" })
        .returning();
      await tx.insert(userRoles).values({ tenantId: kurum.id, userId: admin.id, role: "TENANT_ADMIN", siteId: null });
      await tx
        .insert(sites)
        .values({ tenantId: kurum.id, name: kurum.name, code: kurum.code, address: kurum.address, createdBy: admin.id });
      await ensureKurumDefaults(tx, kurum.id);
      const invite = await createInvite(tx, {
        tenantId: kurum.id,
        target: { userId: admin.id },
        days: 30,
        createdBy: request.authUser.id,
      });
      await writeAudit(tx, {
        tenantId: getTenantId(request),
        userId: request.authUser.id,
        action: "SITE_CREATE",
        entityType: "kurum",
        entityId: kurum.id,
        newData: { name: kurum.name, code: kurum.code },
      });
      return { id: kurum.id, name: kurum.name, siteCode: kurum.code, ...invite };
    });
  });

  app.patch("/platform/sites/:id", guard, async (request) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const { status } = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }).parse(request.body);
    if (id === getTenantId(request)) throw new AppError("SELF_CHANGE", "Kendi sitenizi durduramazsınız.", 409);
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(kurums)
        .set({ status, updatedAt: new Date() })
        .where(eq(kurums.id, id))
        .returning();
      if (!updated) throw new AppError("NOT_FOUND", "Site bulunamadı.", 404);
      if (status === "SUSPENDED") {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(sql`${refreshTokens.tenantId} = ${id} AND ${refreshTokens.revokedAt} IS NULL`);
      }
      await writeAudit(tx, {
        tenantId: getTenantId(request),
        userId: request.authUser.id,
        action: "SITE_STATUS",
        entityType: "kurum",
        entityId: id,
        newData: { status },
      });
    });
    return { ok: true };
  });
}
