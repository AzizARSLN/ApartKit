/**
 * Var olan bir yönetici hesabına sistem sahibi yetkisi verir: yeni site açabilir, siteleri durdurabilir.
 * Sunucuda: docker compose exec api node dist/db/platform-owner.js yonetici@ornek.com
 * Geliştirmede: npm run platform:owner -- yonetici@ornek.com
 */
import { and, eq } from "drizzle-orm";
import { db, pool } from "./client.js";
import { userRoles, users } from "./schema/index.js";

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("E-posta yazın: npm run platform:owner -- yonetici@ornek.com");
  const found = await db
    .select({ id: users.id, tenantId: users.tenantId })
    .from(users)
    .innerJoin(userRoles, and(eq(userRoles.userId, users.id), eq(userRoles.role, "TENANT_ADMIN")))
    .where(and(eq(users.email, email), eq(users.status, "ACTIVE")));
  if (found.length !== 1) throw new Error(`Bu e-postayla ${found.length} tam yetkili hesap bulundu, 1 olmalı.`);
  const [user] = found;
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, user.id));
  if (!roles.some((r) => r.role === "SUPER_ADMIN")) {
    await db.insert(userRoles).values({ tenantId: user.tenantId, userId: user.id, role: "SUPER_ADMIN", siteId: null });
  }
  console.log("Sistem sahibi yetkisi verildi. Panelden çıkıp yeniden girin.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
