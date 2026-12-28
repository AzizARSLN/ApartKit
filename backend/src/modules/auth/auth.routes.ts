import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createLoginThrottle } from "./login-throttle.js";
import { issueSession, normalizeMobile } from "./session.js";
import { db } from "../../db/client.js";
import { kurums, refreshTokens, users } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId } from "../../shared/auth/auth-guards.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword, hashToken, verifyPassword } from "../../shared/utils/crypto.js";

const LoginSchema = z.object({
  /** E-posta ya da sakinin cep telefonu */
  email: z
    .string()
    .trim()
    .min(3)
    .max(255)
    .transform((v) => v.toLowerCase())
    .refine(
      (v) =>
        normalizeMobile(v) !== null ||
        z.string().email().safeParse(v).success ||
        /^[^\s@]+@(localhost|local)$/i.test(v) ||
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(v),
      "Geçersiz e-posta veya telefon",
    ),
  password: z.string().min(8),
  tenantId: z.number().int().positive().optional(),
  /** Aynı telefon ya da e-posta birden çok sitede kayıtlıysa hangi site */
  siteCode: z.string().trim().max(64).transform((v) => v.toUpperCase()).optional(),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(20),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const loginThrottle = createLoginThrottle();

  app.post("/auth/login", async (request) => {
    const body = LoginSchema.parse(request.body);
    const phone = normalizeMobile(body.email);
    const throttleKey = `${request.ip}|${phone ?? body.email}`;
    const retryAfterSeconds = loginThrottle.retryAfterSeconds(throttleKey);
    if (retryAfterSeconds > 0) {
      throw new AppError(
        "TOO_MANY_ATTEMPTS",
        "Çok fazla hatalı giriş denemesi. Lütfen daha sonra tekrar deneyin.",
        429,
        { retryAfterSeconds },
      );
    }
    const candidates = await db
      .select({ user: users, site: { code: kurums.code, name: kurums.name } })
      .from(users)
      .innerJoin(kurums, eq(kurums.id, users.tenantId))
      .where(
        and(
          phone ? eq(users.phone, phone) : eq(users.email, body.email),
          eq(users.status, "ACTIVE"),
          eq(kurums.status, "ACTIVE"),
          body.tenantId != null ? eq(users.tenantId, body.tenantId) : undefined,
          body.siteCode ? eq(sql`upper(${kurums.code})`, body.siteCode) : undefined,
        ),
      )
      .limit(10);

    const matches: typeof candidates = [];
    for (const candidate of candidates) {
      if (await verifyPassword(candidate.user.passwordHash, body.password)) matches.push(candidate);
    }
    if (matches.length === 0) {
      loginThrottle.recordFailure(throttleKey);
      throw new AppError("INVALID_CREDENTIALS", "Giriş bilgileri hatalı.", 401);
    }
    // Site adları yalnızca şifresini doğru yazana gösterilir
    if (matches.length > 1) {
      throw new AppError("SITE_REQUIRED", "Birden fazla sitede hesabınız var. Birini seçin.", 409, {
        sites: matches.map((m) => m.site),
      });
    }
    const { user } = matches[0];

    loginThrottle.clear(throttleKey);
    const session = await issueSession(app, user);

    await writeAudit(db, {
      tenantId: user.tenantId,
      userId: user.id,
      action: "AUTH_LOGIN",
      entityType: "user",
      entityId: user.id,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });

    return session;
  });

  app.post("/auth/refresh", async (request) => {
    const body = RefreshSchema.parse(request.body);
    const tokenHash = hashToken(body.refreshToken);
    const [stored] = await db
      .select()
      .from(refreshTokens)
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)))
      .limit(1);

    if (!stored || stored.expiresAt.getTime() < Date.now()) {
      throw new AppError("INVALID_REFRESH_TOKEN", "Refresh token geçersiz.", 401);
    }

    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.id, stored.id));

    const [user] = await db.select().from(users).where(eq(users.id, stored.userId)).limit(1);
    if (!user || user.status !== "ACTIVE") {
      throw new AppError("UNAUTHORIZED", "Kullanıcı aktif değil.", 401);
    }

    const { accessToken, refreshToken } = await issueSession(app, user);
    return { accessToken, refreshToken };
  });

  app.post("/auth/logout", { preHandler: [authenticate] }, async (request) => {
    const body = RefreshSchema.partial().parse(request.body ?? {});
    if (body.refreshToken) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.tokenHash, hashToken(body.refreshToken)));
    }
    return { ok: true };
  });

  app.get("/auth/me", { preHandler: [authenticate] }, async (request) => {
    const tenantId = getTenantId(request);
    const [user] = await db
      .select({
        id: users.id,
        tenantId: users.tenantId,
        email: users.email,
        fullName: users.fullName,
        status: users.status,
      })
      .from(users)
      .where(and(eq(users.id, request.authUser.id), eq(users.tenantId, tenantId)))
      .limit(1);

    if (!user) {
      throw new AppError("NOT_FOUND", "Kullanıcı bulunamadı.", 404);
    }

    return {
      ...user,
      roles: request.authUser.roles,
      siteIds: request.authUser.siteIds,
    };
  });
}

export async function ensureUserPassword(password: string): Promise<string> {
  return hashPassword(password);
}
