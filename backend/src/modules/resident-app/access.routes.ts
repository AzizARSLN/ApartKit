import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, pool } from "../../db/client.js";
import { persons, residentInvites, users } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId, requirePermission } from "../../shared/auth/auth-guards.js";
import { Permission } from "../../shared/auth/rbac.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword, hashToken } from "../../shared/utils/crypto.js";
import { createInvite, dropInvites, normalizeCode } from "../auth/invites.js";
import { createLoginThrottle } from "../auth/login-throttle.js";
import { rolesForResident, syncResidentRoles } from "../auth/resident-roles.js";
import { issueSession, normalizeMobile, revokeSessions } from "../auth/session.js";

const INVITE_DAYS = 7;
// Toplu kodlar kâğıtla dağıtıldığı için daha uzun yaşar
const BULK_INVITE_DAYS = 30;

const IdParams = z.object({ id: z.coerce.number().int().positive() });

async function findPerson(tenantId: number, id: number) {
  const [person] = await db
    .select()
    .from(persons)
    .where(and(eq(persons.id, id), eq(persons.tenantId, tenantId), isNull(persons.deletedAt)))
    .limit(1);
  if (!person) throw new AppError("NOT_FOUND", "Sakin bulunamadı.", 404);
  return person;
}

async function loadAccounts(tenantId: number) {
  const result = await pool.query<{
    person_id: string;
    full_name: string;
    phone: string | null;
    management_role: string | null;
    unit_no: string;
    is_renter: boolean;
    user_status: string | null;
    login: string | null;
    invite_expires_at: Date | null;
  }>(
    `
    SELECT p.id AS person_id, p.first_name || ' ' || p.last_name AS full_name, p.phone, p.management_role,
           l.unit_no, l.is_renter, a.status AS user_status, COALESCE(a.phone, a.email) AS login,
           (SELECT MAX(i.expires_at) FROM resident_invite i
             WHERE i.person_id = p.id AND i.used_at IS NULL AND i.expires_at > now()) AS invite_expires_at
    FROM person p
    JOIN LATERAL (
      SELECT string_agg(DISTINCT u.unit_no, ', ') AS unit_no, bool_and(x.is_renter) AS is_renter
      FROM (
        SELECT unit_id, occupancy_type = 'TENANT' AS is_renter FROM unit_occupancy
        WHERE person_id = p.id AND tenant_id = $1 AND (end_date IS NULL OR end_date > now())
        UNION ALL
        SELECT unit_id, false FROM unit_ownership
        WHERE person_id = p.id AND tenant_id = $1 AND (end_date IS NULL OR end_date > now())
      ) x
      JOIN unit u ON u.id = x.unit_id AND u.tenant_id = $1
    ) l ON l.unit_no IS NOT NULL
    LEFT JOIN "user" a ON a.person_id = p.id AND a.tenant_id = $1
    WHERE p.tenant_id = $1 AND p.deleted_at IS NULL
    `,
    [tenantId],
  );
  return result.rows
    .map((r) => ({
      personId: Number(r.person_id),
      fullName: r.full_name,
      phone: r.phone,
      unitNo: r.unit_no,
      roles: rolesForResident(r.is_renter, r.management_role),
      status: r.user_status === "ACTIVE" ? "ACTIVE" : r.invite_expires_at ? "INVITED" : "NONE",
      login: r.user_status === "ACTIVE" ? r.login : null,
      inviteExpiresAt: r.invite_expires_at,
    }))
    .sort((a, b) => a.unitNo.localeCompare(b.unitNo, "tr", { numeric: true }));
}

/** Sakinin mobil uygulama hesabı: yönetici kod üretir, sakin kodla kendi şifresini belirler. */
export async function residentAccessRoutes(app: FastifyInstance): Promise<void> {
  const throttle = createLoginThrottle();
  const manage = { preHandler: [authenticate, requirePermission(Permission.PERSON_WRITE)] };

  app.get("/residents/:id/app-access", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    await findPerson(tenantId, id);
    const [account] = await db
      .select({ email: users.email, phone: users.phone, status: users.status })
      .from(users)
      .where(and(eq(users.personId, id), eq(users.tenantId, tenantId)))
      .limit(1);
    const [invite] = await db
      .select({ expiresAt: residentInvites.expiresAt })
      .from(residentInvites)
      .where(
        and(
          eq(residentInvites.personId, id),
          isNull(residentInvites.usedAt),
          gt(residentInvites.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(residentInvites.id))
      .limit(1);
    return {
      active: account?.status === "ACTIVE",
      login: account ? (account.email ?? account.phone) : null,
      inviteExpiresAt: invite?.expiresAt ?? null,
    };
  });

  app.post("/residents/:id/invite", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    await findPerson(tenantId, id);
    return db.transaction(async (tx) => {
      const invite = await createInvite(tx, {
        tenantId,
        target: { personId: id },
        days: INVITE_DAYS,
        createdBy: request.authUser.id,
      });
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "RESIDENT_INVITE",
        entityType: "person",
        entityId: id,
      });
      return invite;
    });
  });

  /** Dairesi olan bütün sakinler, uygulama hesabının durumu ve alacağı yetkiyle */
  app.get("/app-accounts", manage, async (request) => loadAccounts(getTenantId(request)));

  app.post("/app-accounts/invites", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { personIds } = z
      .object({ personIds: z.array(z.number().int().positive()).min(1).max(1000) })
      .parse(request.body);
    const wanted = new Set(personIds);
    // Hesabını kullanan sakinin kodu toplu işlemde yenilenmez
    const targets = (await loadAccounts(tenantId)).filter((a) => wanted.has(a.personId) && a.status !== "ACTIVE");
    return db.transaction(async (tx) => {
      const invites = [];
      for (const target of targets) {
        const invite = await createInvite(tx, {
          tenantId,
          target: { personId: target.personId },
          days: BULK_INVITE_DAYS,
          createdBy: request.authUser.id,
        });
        invites.push({ personId: target.personId, unitNo: target.unitNo, fullName: target.fullName, ...invite });
      }
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "RESIDENT_INVITE_BULK",
        entityType: "person",
        newData: { count: invites.length },
      });
      return invites;
    });
  });

  app.delete("/residents/:id/app-access", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    await findPerson(tenantId, id);
    await db.transaction(async (tx) => {
      await dropInvites(tx, { personId: id });
      const closed = await tx
        .update(users)
        .set({ status: "DISABLED", updatedAt: new Date(), updatedBy: request.authUser.id })
        .where(and(eq(users.personId, id), eq(users.tenantId, tenantId)))
        .returning({ id: users.id });
      for (const user of closed) await revokeSessions(tx, user.id);
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "RESIDENT_ACCESS_CLOSE",
        entityType: "person",
        entityId: id,
      });
    });
    return { ok: true };
  });

  app.post("/auth/activate", async (request) => {
    // nginx arkasında request.ip herkes için aynıdır; gerçek adres X-Real-IP'de gelir
    const realIp = request.headers["x-real-ip"];
    const clientIp = typeof realIp === "string" ? realIp : request.ip;
    const retryAfterSeconds = throttle.retryAfterSeconds(clientIp);
    if (retryAfterSeconds > 0) {
      throw new AppError("TOO_MANY_ATTEMPTS", "Çok fazla deneme yapıldı. 15 dakika sonra yeniden deneyin.", 429, {
        retryAfterSeconds,
      });
    }
    const body = z
      .object({
        code: z.string().max(32).transform(normalizeCode),
        login: z.string().trim().toLowerCase().max(255),
        password: z.string().min(8, "Şifre en az 8 karakter olmalı.").max(200),
      })
      .parse(request.body);
    const phone = normalizeMobile(body.login);
    const email = phone ? null : body.login;
    if (email && !z.string().email().safeParse(email).success) {
      throw new AppError("INVALID_LOGIN", "Cep telefonunuzu veya e-postanızı yazın.", 400);
    }

    const user = await db.transaction(async (tx) => {
      const [invite] = await tx
        .select()
        .from(residentInvites)
        .where(
          and(
            eq(residentInvites.codeHash, hashToken(body.code)),
            isNull(residentInvites.usedAt),
            gt(residentInvites.expiresAt, new Date()),
          ),
        )
        .limit(1)
        .for("update");
      if (!invite) {
        throttle.recordFailure(clientIp);
        throw new AppError("INVALID_CODE", "Kod hatalı veya süresi dolmuş. Yöneticinizden yeni kod isteyin.", 400);
      }
      const [person] = invite.personId
        ? await tx
            .select()
            .from(persons)
            .where(and(eq(persons.id, invite.personId), isNull(persons.deletedAt)))
            .limit(1)
        : [];
      const [existing] = await tx
        .select()
        .from(users)
        .where(invite.userId ? eq(users.id, invite.userId) : eq(users.personId, invite.personId!))
        .limit(1);
      if (!person && !invite.userId) {
        throw new AppError("INVALID_CODE", "Bu kodun sahibi artık sitede kayıtlı değil.", 400);
      }

      const loginColumn = phone ? users.phone : users.email;
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.tenantId, invite.tenantId), eq(loginColumn, phone ?? body.login)))
        .limit(1);
      if (taken && taken.id !== existing?.id) {
        throw new AppError("LOGIN_TAKEN", "Bu telefon veya e-posta başka bir hesapta kayıtlı.", 409);
      }

      const values = {
        // Yönetim hesabının e-postası, telefonla da girilse durur
        email: invite.userId && phone ? existing.email : email,
        phone,
        passwordHash: await hashPassword(body.password),
        fullName: person ? `${person.firstName} ${person.lastName}` : existing.fullName,
        status: "ACTIVE",
        updatedAt: new Date(),
      };
      const [account] = existing
        ? await tx.update(users).set(values).where(eq(users.id, existing.id)).returning()
        : await tx
            .insert(users)
            .values({ ...values, tenantId: invite.tenantId, personId: invite.personId })
            .returning();
      if (existing) await revokeSessions(tx, existing.id);
      if (person) await syncResidentRoles(tx, invite.tenantId, account.id, person.id);
      await tx.update(residentInvites).set({ usedAt: new Date() }).where(eq(residentInvites.id, invite.id));
      await writeAudit(tx, {
        tenantId: invite.tenantId,
        userId: account.id,
        action: "ACCOUNT_ACTIVATE",
        entityType: "user",
        entityId: account.id,
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      });
      return account;
    });

    return issueSession(app, user);
  });
}
