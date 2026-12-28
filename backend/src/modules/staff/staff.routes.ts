import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../../db/client.js";
import { userRoles, users } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId, requirePermission } from "../../shared/auth/auth-guards.js";
import { Permission } from "../../shared/auth/rbac.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword } from "../../shared/utils/crypto.js";
import { createInvite, dropInvites } from "../auth/invites.js";
import { revokeSessions } from "../auth/session.js";

const INVITE_DAYS = 7;
const STAFF_ROLES = ["TENANT_ADMIN", "SITE_MANAGER", "ACCOUNTANT", "BOARD_MEMBER", "AUDITOR", "EMPLOYEE"] as const;
const IdParams = z.object({ id: z.coerce.number().int().positive() });

function isAdmin(roles: readonly string[]): boolean {
  return roles.includes("TENANT_ADMIN") || roles.includes("SUPER_ADMIN");
}

/** Tam yetkili hesabı yalnızca tam yetkili biri açabilir ya da değiştirebilir. */
function assertCanManage(request: FastifyRequest, targetRoles: readonly string[]): void {
  if (isAdmin(targetRoles) && !isAdmin(request.authUser.roles)) {
    throw new AppError("FORBIDDEN", "Tam yetkili hesabı yalnızca tam yetkili biri yönetebilir.", 403);
  }
}

async function findStaff(tenantId: number, id: number) {
  const [user] = await db
    .select()
    .from(users)
    // Sakin hesabının yetkisi dairesinden gelir, buradan yönetilmez
    .where(and(eq(users.id, id), eq(users.tenantId, tenantId), isNull(users.personId)))
    .limit(1);
  if (!user) throw new AppError("NOT_FOUND", "Hesap bulunamadı.", 404);
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, id));
  return { ...user, roles: roles.map((r) => r.role) };
}

/** Yönetim ekibinin hesapları: yönetici, muhasebe, denetçi, görevli */
export async function staffRoutes(app: FastifyInstance): Promise<void> {
  const manage = { preHandler: [authenticate, requirePermission(Permission.USER_MANAGE)] };

  app.get("/staff-accounts", manage, async (request) => {
    const tenantId = getTenantId(request);
    const list = await db
      .select({ id: users.id, fullName: users.fullName, email: users.email, status: users.status })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), isNull(users.personId), inArray(users.status, ["ACTIVE", "INVITED"])))
      .orderBy(asc(users.id));
    const roles = await db
      .select({ userId: userRoles.userId, role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.tenantId, tenantId));
    return list
      .map((user) => ({ ...user, roles: roles.filter((r) => r.userId === user.id).map((r) => r.role) }))
      // Silinen sakin hesaplarının kişi bağı kopuktur, yönetim yetkileri yoktur
      .filter((user) => user.roles.some((role) => role !== "OWNER" && role !== "RENTER"));
  });

  app.post("/staff-accounts", manage, async (request) => {
    const tenantId = getTenantId(request);
    const body = z
      .object({
        fullName: z.string().trim().min(2).max(200),
        email: z.string().trim().toLowerCase().email("Geçerli bir e-posta yazın.").max(255),
        role: z.enum(STAFF_ROLES),
      })
      .parse(request.body);
    assertCanManage(request, [body.role]);
    const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
    return db.transaction(async (tx) => {
      const [taken] = await tx
        .select()
        .from(users)
        .where(and(eq(users.tenantId, tenantId), eq(users.email, body.email)))
        .limit(1);
      if (taken && (taken.status !== "DISABLED" || taken.personId)) {
        throw new AppError("LOGIN_TAKEN", "Bu e-posta başka bir hesapta kayıtlı.", 409);
      }
      const values = { fullName: body.fullName, email: body.email, passwordHash, status: "INVITED" };
      const [user] = taken
        ? await tx.update(users).set(values).where(eq(users.id, taken.id)).returning()
        : await tx.insert(users).values({ ...values, tenantId, createdBy: request.authUser.id }).returning();
      await tx.delete(userRoles).where(eq(userRoles.userId, user.id));
      await tx.insert(userRoles).values({ tenantId, userId: user.id, role: body.role, siteId: null });
      const invite = await createInvite(tx, {
        tenantId,
        target: { userId: user.id },
        days: INVITE_DAYS,
        createdBy: request.authUser.id,
      });
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "STAFF_CREATE",
        entityType: "user",
        entityId: user.id,
        newData: { fullName: body.fullName, email: body.email, role: body.role },
      });
      return { id: user.id, ...invite };
    });
  });

  app.patch("/staff-accounts/:id", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    const { role } = z.object({ role: z.enum(STAFF_ROLES) }).parse(request.body);
    const target = await findStaff(tenantId, id);
    assertCanManage(request, [...target.roles, role]);
    if (id === request.authUser.id) throw new AppError("SELF_CHANGE", "Kendi yetkinizi değiştiremezsiniz.", 409);
    if (target.roles.includes("SUPER_ADMIN")) {
      throw new AppError("FORBIDDEN", "Sistem sahibinin yetkisi buradan değişmez.", 403);
    }
    await db.transaction(async (tx) => {
      await tx.delete(userRoles).where(eq(userRoles.userId, id));
      await tx.insert(userRoles).values({ tenantId, userId: id, role, siteId: null });
      // Açık oturumda eski yetki kalmasın
      await revokeSessions(tx, id);
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "STAFF_ROLE",
        entityType: "user",
        entityId: id,
        oldData: { roles: target.roles },
        newData: { roles: [role] },
      });
    });
    return { ok: true };
  });

  app.post("/staff-accounts/:id/invite", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    const target = await findStaff(tenantId, id);
    assertCanManage(request, target.roles);
    if (target.status === "DISABLED") throw new AppError("NOT_FOUND", "Hesap kapatılmış.", 404);
    return db.transaction(async (tx) => {
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "STAFF_INVITE",
        entityType: "user",
        entityId: id,
      });
      return createInvite(tx, {
        tenantId,
        target: { userId: id },
        days: INVITE_DAYS,
        createdBy: request.authUser.id,
      });
    });
  });

  app.delete("/staff-accounts/:id", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    const target = await findStaff(tenantId, id);
    assertCanManage(request, target.roles);
    if (id === request.authUser.id) throw new AppError("SELF_CHANGE", "Kendi hesabınızı kapatamazsınız.", 409);
    if (target.roles.includes("SUPER_ADMIN")) {
      throw new AppError("FORBIDDEN", "Sistem sahibinin hesabı buradan kapatılamaz.", 403);
    }
    await db.transaction(async (tx) => {
      await dropInvites(tx, { userId: id });
      await tx.update(users).set({ status: "DISABLED", updatedAt: new Date() }).where(eq(users.id, id));
      await revokeSessions(tx, id);
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "STAFF_CLOSE",
        entityType: "user",
        entityId: id,
      });
    });
    return { ok: true };
  });
}
