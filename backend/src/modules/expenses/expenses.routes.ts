import { randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loadEnv } from "../../config/env.js";
import { db, pool } from "../../db/client.js";
import { expenseCategories, expenses, suppliers } from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId, requirePermission } from "../../shared/auth/auth-guards.js";
import { Permission } from "../../shared/auth/rbac.js";
import { AppError } from "../../shared/errors/app-error.js";
import { MoneyStringSchema } from "../../shared/utils/money.js";

const SupplierSchema = z.object({
  name: z.string().min(1).max(200),
  taxNo: z.string().max(32).optional().nullable(),
  phone: z.string().max(32).optional().nullable(),
  email: z.string().email().max(255).optional().nullable(),
});

const ExpenseCategorySchema = z.object({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
});

const CreateExpenseSchema = z.object({
  siteId: z.number().int().positive(),
  expenseDate: z.coerce.date(),
  categoryId: z.number().int().positive(),
  supplierId: z.number().int().positive().optional().nullable(),
  title: z.string().trim().max(255).optional().nullable(),
  amount: MoneyStringSchema,
  taxAmount: MoneyStringSchema.optional().default("0"),
  paymentStatus: z.enum(["UNPAID", "PARTIAL", "PAID"]).default("PAID"),
  bankAccountId: z.number().int().positive().optional().nullable(),
  cashAccountId: z.number().int().positive().optional().nullable(),
  period: z.string().regex(/^\d{4}-\d{2}$/).optional().nullable(),
  invoiceNumber: z.string().max(64).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
});

const UpdateExpenseSchema = z.object({
  categoryId: z.number().int().positive(),
  expenseDate: z.coerce.date().optional(),
  title: z.string().trim().max(255).optional().nullable(),
  amount: MoneyStringSchema,
  description: z.string().max(2000).optional().nullable(),
});

const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".xlsx",
  ".xls",
  ".csv",
  ".doc",
  ".docx",
]);

function derivePeriod(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function expensesUploadDir(): string {
  const env = loadEnv();
  return path.resolve(env.UPLOAD_DIR, "expenses");
}

function sanitizeFileName(name: string): string {
  return path.basename(name).replace(/[\r\n"]/g, "_").slice(0, 200) || "belge";
}

export async function expenseRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/suppliers",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      return db
        .select()
        .from(suppliers)
        .where(eq(suppliers.tenantId, tenantId))
        .orderBy(suppliers.name);
    },
  );

  app.post(
    "/suppliers",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = SupplierSchema.parse(request.body);
      const [created] = await db
        .insert(suppliers)
        .values({
          tenantId,
          name: body.name,
          taxNo: body.taxNo ?? null,
          phone: body.phone ?? null,
          email: body.email ?? null,
        })
        .returning();
      return created;
    },
  );

  // Gider Grupları (expense_category)
  app.get(
    "/expense-categories",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      return db
        .select()
        .from(expenseCategories)
        .where(eq(expenseCategories.tenantId, tenantId))
        .orderBy(expenseCategories.name);
    },
  );

  app.post(
    "/expense-categories",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = ExpenseCategorySchema.parse(request.body);
      const [created] = await db
        .insert(expenseCategories)
        .values({
          tenantId,
          code: body.code.toUpperCase().replace(/\s+/g, "_"),
          name: body.name,
        })
        .returning();
      return created;
    },
  );

  app.patch(
    "/expense-categories/:id",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const body = ExpenseCategorySchema.parse(request.body);
      const [updated] = await db
        .update(expenseCategories)
        .set({
          code: body.code.toUpperCase().replace(/\s+/g, "_"),
          name: body.name,
        })
        .where(and(eq(expenseCategories.id, id), eq(expenseCategories.tenantId, tenantId)))
        .returning();
      if (!updated) throw new AppError("NOT_FOUND", "Gider grubu bulunamadı.", 404);
      return updated;
    },
  );

  app.delete(
    "/expense-categories/:id",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const [usage] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(expenses)
        .where(and(eq(expenses.categoryId, id), eq(expenses.tenantId, tenantId)));
      if ((usage?.count ?? 0) > 0) {
        throw new AppError(
          "GROUP_IN_USE",
          "Bu gider grubuna bağlı gider kayıtları var, silinemez.",
          409,
        );
      }
      const [deleted] = await db
        .delete(expenseCategories)
        .where(and(eq(expenseCategories.id, id), eq(expenseCategories.tenantId, tenantId)))
        .returning();
      if (!deleted) throw new AppError("NOT_FOUND", "Gider grubu bulunamadı.", 404);
      return { ok: true, id: deleted.id };
    },
  );

  app.get(
    "/expenses",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const query = z
        .object({
          siteId: z.coerce.number().int().positive().optional(),
          period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
          categoryId: z.coerce.number().int().positive().optional(),
          fromDate: z.string().optional(),
          toDate: z.string().optional(),
        })
        .parse(request.query);

      const conditions = [eq(expenses.tenantId, tenantId)];
      if (query.siteId) conditions.push(eq(expenses.siteId, query.siteId));
      if (query.period) conditions.push(eq(expenses.period, query.period));
      if (query.categoryId) conditions.push(eq(expenses.categoryId, query.categoryId));
      if (query.fromDate) conditions.push(gte(expenses.expenseDate, new Date(`${query.fromDate}T00:00:00.000Z`)));
      if (query.toDate) conditions.push(lte(expenses.expenseDate, new Date(`${query.toDate}T23:59:59.999Z`)));

      const rows = await db
        .select({
          id: expenses.id,
          siteId: expenses.siteId,
          expenseDate: expenses.expenseDate,
          categoryId: expenses.categoryId,
          categoryCode: expenseCategories.code,
          categoryName: expenseCategories.name,
          title: expenses.title,
          amount: expenses.amount,
          paymentStatus: expenses.paymentStatus,
          bankTransactionId: expenses.bankTransactionId,
          period: expenses.period,
          description: expenses.description,
          documentName: expenses.documentName,
          documentMime: expenses.documentMime,
          documentPath: expenses.documentPath,
          status: expenses.status,
          createdAt: expenses.createdAt,
        })
        .from(expenses)
        .leftJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
        .where(and(...conditions))
        .orderBy(desc(expenses.expenseDate), desc(expenses.id));

      return rows.map(({ documentPath, ...rest }) => ({
        ...rest,
        hasDocument: Boolean(documentPath),
      }));
    },
  );

  app.get(
    "/expenses/periods",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const query = z
        .object({ siteId: z.coerce.number().int().positive() })
        .parse(request.query);

      const result = await pool.query<{
        period: string;
        expense_count: string;
        total_amount: string;
      }>(
        `
        SELECT
          period,
          COUNT(*)::text AS expense_count,
          COALESCE(SUM(amount), 0)::text AS total_amount
        FROM expense
        WHERE tenant_id = $1
          AND site_id = $2
          AND status <> 'CANCELLED'
          AND period IS NOT NULL
        GROUP BY period
        ORDER BY period DESC
        `,
        [tenantId, query.siteId],
      );

      return {
        items: result.rows.map((row) => ({
          period: row.period,
          expenseCount: Number(row.expense_count),
          totalAmount: row.total_amount,
        })),
      };
    },
  );

  app.post(
    "/expenses",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const body = CreateExpenseSchema.parse(request.body);

      const [category] = await db
        .select()
        .from(expenseCategories)
        .where(and(eq(expenseCategories.id, body.categoryId), eq(expenseCategories.tenantId, tenantId)))
        .limit(1);
      if (!category) throw new AppError("NOT_FOUND", "Gider grubu bulunamadı.", 404);

      if (body.supplierId != null) {
        const [supplier] = await db
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, body.supplierId), eq(suppliers.tenantId, tenantId)))
          .limit(1);
        if (!supplier) throw new AppError("NOT_FOUND", "Tedarikçi bulunamadı.", 404);
      }

      const period = body.period ?? derivePeriod(body.expenseDate);

      const [created] = await db
        .insert(expenses)
        .values({
          tenantId,
          siteId: body.siteId,
          expenseDate: body.expenseDate,
          categoryId: body.categoryId,
          supplierId: body.supplierId ?? null,
          title: body.title ?? null,
          amount: body.amount,
          taxAmount: body.taxAmount,
          paymentStatus: body.paymentStatus,
          bankAccountId: body.bankAccountId ?? null,
          cashAccountId: body.cashAccountId ?? null,
          period,
          invoiceNumber: body.invoiceNumber ?? null,
          description: body.description ?? null,
          status: "POSTED",
          createdBy: request.authUser.id,
        })
        .returning();

      await writeAudit(db, {
        tenantId,
        siteId: body.siteId,
        userId: request.authUser.id,
        action: "EXPENSE_CREATE",
        entityType: "expense",
        entityId: created.id,
        newData: created,
      });

      return created;
    },
  );

  app.patch(
    "/expenses/:id",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
      const body = UpdateExpenseSchema.parse(request.body);

      const [existing] = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .limit(1);
      if (!existing) throw new AppError("NOT_FOUND", "Gider bulunamadı.", 404);
      if (existing.status === "CANCELLED") {
        throw new AppError("ALREADY_CANCELLED", "İptal edilmiş gider güncellenemez.", 409);
      }

      const [category] = await db
        .select()
        .from(expenseCategories)
        .where(
          and(eq(expenseCategories.id, body.categoryId), eq(expenseCategories.tenantId, tenantId)),
        )
        .limit(1);
      if (!category) throw new AppError("NOT_FOUND", "Gider grubu bulunamadı.", 404);

      const nextDate = body.expenseDate ?? existing.expenseDate;
      const [updated] = await db
        .update(expenses)
        .set({
          categoryId: body.categoryId,
          expenseDate: nextDate,
          period: derivePeriod(nextDate),
          title: body.title !== undefined ? body.title ?? null : existing.title,
          amount: body.amount,
          description: body.description ?? null,
        })
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .returning();

      await writeAudit(db, {
        tenantId,
        siteId: existing.siteId,
        userId: request.authUser.id,
        action: "EXPENSE_UPDATE",
        entityType: "expense",
        entityId: id,
        oldData: existing,
        newData: updated,
      });

      return updated;
    },
  );

  // POST /expenses/:id/document (multipart upload)
  app.post(
    "/expenses/:id/document",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);

      const [existing] = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .limit(1);
      if (!existing) throw new AppError("NOT_FOUND", "Gider bulunamadı.", 404);

      const file = await request.file();
      if (!file) throw new AppError("FILE_REQUIRED", "Belge dosyası seçilmedi.", 400);

      const originalName = sanitizeFileName(file.filename);
      const ext = path.extname(originalName).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        throw new AppError(
          "UNSUPPORTED_FILE_TYPE",
          "Desteklenmeyen dosya türü. PDF, PNG, JPG, WEBP, XLSX, DOC/DOCX yükleyebilirsiniz.",
          400,
        );
      }

      const buffer = await file.toBuffer();
      const dir = expensesUploadDir();
      await mkdir(dir, { recursive: true });
      const storedName = `${tenantId}_${id}_${randomUUID()}${ext}`;
      const fullPath = path.join(dir, storedName);
      await writeFile(fullPath, buffer);

      // Remove old file if present
      if (existing.documentPath) {
        const oldPath = path.join(dir, path.basename(existing.documentPath));
        if (existsSync(oldPath)) {
          await unlink(oldPath).catch(() => undefined);
        }
      }

      const [updated] = await db
        .update(expenses)
        .set({
          documentPath: storedName,
          documentName: originalName,
          documentMime: file.mimetype || "application/octet-stream",
        })
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .returning();

      await writeAudit(db, {
        tenantId,
        siteId: existing.siteId,
        userId: request.authUser.id,
        action: "EXPENSE_DOCUMENT_UPLOAD",
        entityType: "expense",
        entityId: id,
        newData: { documentName: originalName, size: buffer.length },
      });

      return {
        id: updated.id,
        documentName: updated.documentName,
        documentMime: updated.documentMime,
        hasDocument: true,
      };
    },
  );

  // GET /expenses/:id/document (authenticated download/preview)
  app.get(
    "/expenses/:id/document",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request, reply) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);

      const [existing] = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .limit(1);
      if (!existing || !existing.documentPath) {
        throw new AppError("DOCUMENT_NOT_FOUND", "Gider belgesi bulunamadı.", 404);
      }

      const fullPath = path.join(expensesUploadDir(), path.basename(existing.documentPath));
      if (!existsSync(fullPath)) {
        throw new AppError("DOCUMENT_MISSING", "Belge dosyası sunucuda bulunamadı.", 404);
      }

      reply.header("Content-Type", existing.documentMime || "application/octet-stream");
      reply.header(
        "Content-Disposition",
        `inline; filename="${sanitizeFileName(existing.documentName ?? "belge")}"`,
      );
      return reply.send(createReadStream(fullPath));
    },
  );

  // DELETE /expenses/:id/document
  app.delete(
    "/expenses/:id/document",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);

      const [existing] = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .limit(1);
      if (!existing) throw new AppError("NOT_FOUND", "Gider bulunamadı.", 404);

      if (existing.documentPath) {
        const oldPath = path.join(expensesUploadDir(), path.basename(existing.documentPath));
        if (existsSync(oldPath)) {
          await unlink(oldPath).catch(() => undefined);
        }
      }

      await db
        .update(expenses)
        .set({ documentPath: null, documentName: null, documentMime: null })
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)));

      return { ok: true };
    },
  );

  app.post(
    "/expenses/:id/cancel",
    { preHandler: [authenticate, requirePermission(Permission.EXPENSE_WRITE)] },
    async (request) => {
      const tenantId = getTenantId(request);
      const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);

      const [existing] = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .limit(1);
      if (!existing) throw new AppError("NOT_FOUND", "Gider bulunamadı.", 404);
      if (existing.status === "CANCELLED") {
        throw new AppError("ALREADY_CANCELLED", "Gider zaten iptal edilmiş.", 409);
      }

      const [updated] = await db
        .update(expenses)
        .set({ status: "CANCELLED" })
        .where(and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)))
        .returning();

      await writeAudit(db, {
        tenantId,
        siteId: existing.siteId,
        userId: request.authUser.id,
        action: "EXPENSE_CANCEL",
        entityType: "expense",
        entityId: id,
        oldData: existing,
        newData: updated,
      });

      return updated;
    },
  );
}
