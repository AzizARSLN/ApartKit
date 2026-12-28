import { randomInt } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../../db/client.js";
import { persons, residentInvites, userRoles, users } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId, requirePermission } from "../../shared/auth/auth-guards.js";
import { Permission } from "../../shared/auth/rbac.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword, hashToken } from "../../shared/utils/crypto.js";
import { createLoginThrottle } from "../auth/login-throttle.js";
import { issueSession, normalizeMobile, revokeSessions } from "../auth/session.js";

const INVITE_DAYS = 7;
// Telefonda okunurken karışan 0/O, 1/I/L gibi harfler yok
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const normalizeCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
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
    const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);

    await db.transaction(async (tx) => {
      // Yeni kod verilince eskisi geçersiz olur
      await tx
        .delete(residentInvites)
        .where(and(eq(residentInvites.personId, id), isNull(residentInvites.usedAt)));
      await tx.insert(residentInvites).values({
        tenantId,
        personId: id,
        codeHash: hashToken(code),
        expiresAt,
        createdBy: request.authUser.id,
      });
      await writeAudit(tx, {
        tenantId,
        userId: request.authUser.id,
        action: "RESIDENT_INVITE",
        entityType: "person",
        entityId: id,
      });
    });
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt };
  });

  app.delete("/residents/:id/app-access", manage, async (request) => {
    const tenantId = getTenantId(request);
    const { id } = IdParams.parse(request.params);
    await findPerson(tenantId, id);
    await db.transaction(async (tx) => {
      await tx
        .delete(residentInvites)
        .where(and(eq(residentInvites.personId, id), isNull(residentInvites.usedAt)));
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
      const [person] = await tx
        .select()
        .from(persons)
        .where(and(eq(persons.id, invite.personId), isNull(persons.deletedAt)))
        .limit(1);
      if (!person) throw new AppError("INVALID_CODE", "Bu kodun sahibi artık sitede kayıtlı değil.", 400);

      const loginColumn = phone ? users.phone : users.email;
      const [taken] = await tx
        .select({ personId: users.personId })
        .from(users)
        .where(and(eq(users.tenantId, invite.tenantId), eq(loginColumn, phone ?? body.login)))
        .limit(1);
      if (taken && taken.personId !== person.id) {
        throw new AppError("LOGIN_TAKEN", "Bu telefon veya e-posta başka bir hesapta kayıtlı.", 409);
      }

      const values = {
        email,
        phone,
        passwordHash: await hashPassword(body.password),
        fullName: `${person.firstName} ${person.lastName}`,
        status: "ACTIVE",
        updatedAt: new Date(),
      };
      const [existing] = await tx.select().from(users).where(eq(users.personId, person.id)).limit(1);
      const [account] = existing
        ? await tx.update(users).set(values).where(eq(users.id, existing.id)).returning()
        : await tx
            .insert(users)
            .values({ ...values, tenantId: invite.tenantId, personId: person.id })
            .returning();
      if (existing) await revokeSessions(tx, existing.id);
      else {
        await tx
          .insert(userRoles)
          .values({ tenantId: invite.tenantId, userId: account.id, role: "OWNER", siteId: null });
      }
      await tx.update(residentInvites).set({ usedAt: new Date() }).where(eq(residentInvites.id, invite.id));
      await writeAudit(tx, {
        tenantId: invite.tenantId,
        userId: account.id,
        action: "RESIDENT_ACTIVATE",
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
