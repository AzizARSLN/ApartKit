import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, pool } from "../../db/client.js";
import {
  announcements,
  bankAccounts,
  boardDecisions,
  kurums,
  parkingRequests,
  persons,
  ticketComments,
  tickets,
  users,
} from "../../db/schema/index.js";
import { writeAudit } from "../../shared/audit/audit.js";
import { authenticate, getTenantId } from "../../shared/auth/auth-guards.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword, verifyPassword } from "../../shared/utils/crypto.js";
import { revokeSessions } from "../auth/session.js";
import { assertPlateFree, lockSiteParking, normalizePlate, VehicleTypeSchema } from "../parking/parking.routes.js";

type ResidentUnit = { id: number; siteId: number; unitNo: string; isRenter: boolean; since: string };

/**
 * Oturumdaki sakin ve şu an bağlı olduğu daireler. Her istekte veritabanından okunur:
 * taşınan ya da erişimi kapatılan kişi eski oturumuyla hiçbir şey göremez.
 */
async function residentContext(request: FastifyRequest) {
  const tenantId = getTenantId(request);
  const [row] = await db
    .select({ person: persons })
    .from(users)
    .innerJoin(persons, eq(persons.id, users.personId))
    .where(
      and(
        eq(users.id, request.authUser.id),
        eq(users.tenantId, tenantId),
        eq(users.status, "ACTIVE"),
        isNotNull(users.personId),
      ),
    )
    .limit(1);
  if (!row || row.person.deletedAt) {
    throw new AppError("NOT_RESIDENT", "Bu hesap bir daireye bağlı değil.", 403);
  }
  const result = await pool.query<{
    id: string;
    site_id: string;
    unit_no: string;
    is_renter: boolean;
    since: string;
  }>(
    `
    SELECT u.id, u.site_id, u.unit_no, bool_and(l.is_renter) AS is_renter,
           to_char(MIN(l.start_date) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS since
    FROM (
      SELECT unit_id, start_date, end_date, occupancy_type = 'TENANT' AS is_renter
      FROM unit_occupancy WHERE person_id = $1 AND tenant_id = $2
      UNION ALL
      SELECT unit_id, start_date, end_date, false FROM unit_ownership WHERE person_id = $1 AND tenant_id = $2
    ) l
    JOIN unit u ON u.id = l.unit_id AND u.tenant_id = $2
    WHERE l.end_date IS NULL OR l.end_date > now()
    GROUP BY u.id
    ORDER BY u.id
    `,
    [row.person.id, tenantId],
  );
  const units: ResidentUnit[] = result.rows.map((r) => ({
    id: Number(r.id),
    siteId: Number(r.site_id),
    unitNo: r.unit_no,
    isRenter: r.is_renter,
    since: r.since,
  }));
  if (units.length === 0) {
    throw new AppError("NO_UNIT", "Hesabınıza bağlı daire yok. Yöneticinize başvurun.", 403);
  }
  return { tenantId, person: row.person, units, siteId: units[0].siteId };
}

function ownUnit(units: ResidentUnit[], unitId: number): ResidentUnit {
  const unit = units.find((u) => u.id === unitId);
  if (!unit) throw new AppError("NOT_FOUND", "Daire bulunamadı.", 404);
  return unit;
}

const IdParams = z.object({ id: z.coerce.number().int().positive() });
const guard = { preHandler: [authenticate] };

export async function meRoutes(app: FastifyInstance): Promise<void> {
  app.get("/me/summary", guard, async (request) => {
    const ctx = await residentContext(request);
    const unitIds = ctx.units.map((u) => u.id);
    const [[site], balances, accounts, latest, openTickets] = await Promise.all([
      db
        .select({ name: kurums.name, phone: kurums.phone, email: kurums.email, address: kurums.address })
        .from(kurums)
        .where(eq(kurums.id, ctx.tenantId)),
      pool.query<{ unit_id: string; open: string; overdue: string; next_due: string | null; period: string | null }>(
        `
        SELECT unit_id, SUM(open_amount)::numeric(18,2)::text AS open,
               COALESCE(SUM(open_amount) FILTER (WHERE due_date::date < current_date), 0)::numeric(18,2)::text AS overdue,
               to_char(MIN(due_date) FILTER (WHERE open_amount > 0) AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS next_due,
               MAX(period) FILTER (WHERE open_amount > 0) AS period
        FROM charge
        WHERE tenant_id = $1 AND unit_id = ANY($2::bigint[]) AND status IN ('OPEN', 'PARTIAL')
        GROUP BY unit_id
        `,
        [ctx.tenantId, unitIds],
      ),
      db
        .select({ bankName: bankAccounts.bankName, iban: bankAccounts.iban, accountName: bankAccounts.accountName })
        .from(bankAccounts)
        .where(and(eq(bankAccounts.tenantId, ctx.tenantId), eq(bankAccounts.siteId, ctx.siteId)))
        .orderBy(bankAccounts.id),
      db
        .select({ id: announcements.id, title: announcements.title, publishedAt: announcements.publishedAt })
        .from(announcements)
        .where(
          and(
            eq(announcements.tenantId, ctx.tenantId),
            eq(announcements.siteId, ctx.siteId),
            eq(announcements.status, "PUBLISHED"),
          ),
        )
        .orderBy(desc(announcements.publishedAt))
        .limit(2),
      pool.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM ticket
         WHERE tenant_id = $1 AND created_by_user_id = $2 AND status IN ('OPEN', 'IN_PROGRESS')`,
        [ctx.tenantId, request.authUser.id],
      ),
    ]);
    const byUnit = new Map(balances.rows.map((r) => [Number(r.unit_id), r]));
    return {
      site,
      fullName: `${ctx.person.firstName} ${ctx.person.lastName}`,
      units: ctx.units.map((u) => {
        const balance = byUnit.get(u.id);
        return {
          id: u.id,
          unitNo: u.unitNo,
          isRenter: u.isRenter,
          open: balance?.open ?? "0.00",
          overdue: balance?.overdue ?? "0.00",
          dueDate: balance?.next_due ?? null,
          period: balance?.period ?? null,
        };
      }),
      bankAccounts: accounts,
      announcements: latest,
      openTicketCount: openTickets.rows[0].n,
    };
  });

  app.get("/me/units/:id/account", guard, async (request) => {
    const ctx = await residentContext(request);
    const unit = ownUnit(ctx.units, IdParams.parse(request.params).id);
    // Kiracı, kendisinden önce oturanın kapanmış borç ve ödemelerini görmez
    const since = unit.isRenter ? unit.since : "0001-01-01";
    const [charges, payments] = await Promise.all([
      pool.query<{
        id: string;
        period: string;
        type_name: string;
        amount: string;
        open: string;
        due_date: string;
        status: string;
      }>(
        `
        SELECT c.id, c.period, ct.name AS type_name, c.amount::numeric(18,2)::text AS amount,
               c.open_amount::numeric(18,2)::text AS open, c.status,
               to_char(c.due_date AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS due_date
        FROM charge c JOIN charge_type ct ON ct.id = c.charge_type_id
        WHERE c.tenant_id = $1 AND c.unit_id = $2 AND c.status <> 'CANCELLED'
          AND (c.status IN ('OPEN', 'PARTIAL') OR c.period >= left($3, 7))
        ORDER BY c.period DESC, c.id
        `,
        [ctx.tenantId, unit.id, since],
      ),
      pool.query<{ id: string; paid_on: string; amount: string; payment_method: string; receipt_no: string | null }>(
        `
        SELECT p.id, to_char(p.payment_date AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS paid_on,
               p.amount::numeric(18,2)::text AS amount, p.payment_method,
               (SELECT r.receipt_no FROM receipt r WHERE r.payment_id = p.id ORDER BY r.id LIMIT 1) AS receipt_no
        FROM payment p
        WHERE p.tenant_id = $1 AND p.unit_id = $2 AND p.status = 'POSTED' AND p.payment_date >= $3::date
        ORDER BY p.payment_date DESC, p.id DESC
        LIMIT 200
        `,
        [ctx.tenantId, unit.id, since],
      ),
    ]);
    return {
      charges: charges.rows.map((c) => ({
        id: Number(c.id),
        period: c.period,
        typeName: c.type_name,
        amount: c.amount,
        open: c.open,
        dueDate: c.due_date,
        status: c.status,
      })),
      payments: payments.rows.map((p) => ({
        id: Number(p.id),
        date: p.paid_on,
        amount: p.amount,
        method: p.payment_method,
        receiptNo: p.receipt_no,
      })),
    };
  });

  app.get("/me/announcements", guard, async (request) => {
    const ctx = await residentContext(request);
    return db
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        publishedAt: announcements.publishedAt,
      })
      .from(announcements)
      .where(
        and(
          eq(announcements.tenantId, ctx.tenantId),
          eq(announcements.siteId, ctx.siteId),
          eq(announcements.status, "PUBLISHED"),
        ),
      )
      .orderBy(desc(announcements.publishedAt))
      .limit(100);
  });

  app.get("/me/decisions", guard, async (request) => {
    const ctx = await residentContext(request);
    return db
      .select({
        id: boardDecisions.id,
        decisionNo: boardDecisions.decisionNo,
        decisionDate: boardDecisions.decisionDate,
        title: boardDecisions.title,
        body: boardDecisions.body,
      })
      .from(boardDecisions)
      .where(
        and(
          eq(boardDecisions.tenantId, ctx.tenantId),
          eq(boardDecisions.siteId, ctx.siteId),
          eq(boardDecisions.status, "ACTIVE"),
        ),
      )
      .orderBy(desc(boardDecisions.decisionDate))
      .limit(100);
  });

  const ownTicket = async (request: FastifyRequest) => {
    const ctx = await residentContext(request);
    const { id } = IdParams.parse(request.params);
    const [ticket] = await db
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.id, id),
          eq(tickets.tenantId, ctx.tenantId),
          eq(tickets.createdByUserId, request.authUser.id),
        ),
      )
      .limit(1);
    if (!ticket) throw new AppError("NOT_FOUND", "Talep bulunamadı.", 404);
    return ticket;
  };

  app.get("/me/tickets", guard, async (request) => {
    const ctx = await residentContext(request);
    return db
      .select({
        id: tickets.id,
        title: tickets.title,
        category: tickets.category,
        status: tickets.status,
        createdAt: tickets.createdAt,
      })
      .from(tickets)
      .where(and(eq(tickets.tenantId, ctx.tenantId), eq(tickets.createdByUserId, request.authUser.id)))
      .orderBy(desc(tickets.createdAt))
      .limit(100);
  });

  app.post("/me/tickets", guard, async (request, reply) => {
    const ctx = await residentContext(request);
    const body = z
      .object({
        unitId: z.number().int().positive(),
        title: z.string().trim().min(3).max(255),
        category: z.enum(["GENERAL", "FAULT", "CLEANING", "SECURITY", "PARKING", "NOISE", "FINANCE"]),
        description: z.string().trim().max(5000).optional(),
      })
      .parse(request.body);
    const unit = ownUnit(ctx.units, body.unitId);
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(tickets)
        .values({
          tenantId: ctx.tenantId,
          siteId: unit.siteId,
          unitId: unit.id,
          title: body.title,
          category: body.category,
          description: body.description || null,
          createdByUserId: request.authUser.id,
        })
        .returning();
      await writeAudit(tx, {
        tenantId: ctx.tenantId,
        siteId: unit.siteId,
        userId: request.authUser.id,
        action: "TICKET_CREATE",
        entityType: "ticket",
        entityId: row.id,
        newData: row,
      });
      return row;
    });
    return reply.status(201).send({ id: created.id });
  });

  app.get("/me/tickets/:id", guard, async (request) => {
    const ticket = await ownTicket(request);
    const comments = await db
      .select({
        id: ticketComments.id,
        body: ticketComments.body,
        createdAt: ticketComments.createdAt,
        createdBy: ticketComments.createdBy,
      })
      .from(ticketComments)
      .where(and(eq(ticketComments.ticketId, ticket.id), eq(ticketComments.isPublic, true)))
      .orderBy(asc(ticketComments.createdAt));
    return {
      id: ticket.id,
      title: ticket.title,
      category: ticket.category,
      description: ticket.description,
      status: ticket.status,
      createdAt: ticket.createdAt,
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        mine: c.createdBy === request.authUser.id,
      })),
    };
  });

  app.post("/me/tickets/:id/comments", guard, async (request, reply) => {
    const ticket = await ownTicket(request);
    if (ticket.status === "CLOSED") {
      throw new AppError("TICKET_CLOSED", "Bu talep kapatılmış. Yeni talep açabilirsiniz.", 409);
    }
    const { body } = z.object({ body: z.string().trim().min(1).max(5000) }).parse(request.body);
    await db
      .insert(ticketComments)
      .values({ ticketId: ticket.id, body, createdBy: request.authUser.id, isPublic: true });
    return reply.status(201).send({ ok: true });
  });

  app.get("/me/parking", guard, async (request) => {
    const ctx = await residentContext(request);
    const unitIds = ctx.units.map((u) => u.id);
    const [spots, requests] = await Promise.all([
      pool.query<{ id: string; term_year: number; spot_no: string; zone_type: string; plate: string | null }>(
        `
        SELECT a.id, a.term_year, s.spot_no, z.zone_type, a.plate
        FROM parking_assignment a
        JOIN parking_spot s ON s.id = a.spot_id
        JOIN parking_zone z ON z.id = s.zone_id
        LEFT JOIN parking_rotation_plan p ON p.site_id = a.site_id AND p.term_year = a.term_year
        WHERE a.tenant_id = $1 AND a.unit_id = ANY($2::bigint[]) AND a.status = 'ACTIVE'
          AND a.term_year >= extract(year FROM now())
          -- Kesinleşmemiş yeni yıl planı sakine gösterilmez
          AND (a.term_year = extract(year FROM now()) OR p.status = 'FINALIZED')
        ORDER BY a.term_year, s.sort_order, s.spot_no
        `,
        [ctx.tenantId, unitIds],
      ),
      pool.query<{ id: string; term_year: number; plate: string; requested_area: string; status: string }>(
        `
        SELECT id, term_year, plate, requested_area, status FROM parking_request
        WHERE tenant_id = $1 AND unit_id = ANY($2::bigint[]) AND status <> 'CANCELLED'
          AND term_year >= extract(year FROM now())
        ORDER BY id DESC
        `,
        [ctx.tenantId, unitIds],
      ),
    ]);
    return {
      spots: spots.rows.map((s) => ({
        id: Number(s.id),
        termYear: s.term_year,
        spotNo: s.spot_no,
        zoneType: s.zone_type,
        plate: s.plate,
      })),
      requests: requests.rows.map((r) => ({
        id: Number(r.id),
        termYear: r.term_year,
        plate: r.plate,
        requestedArea: r.requested_area,
        status: r.status,
      })),
    };
  });

  app.post("/me/parking-requests", guard, async (request, reply) => {
    const ctx = await residentContext(request);
    const thisYear = new Date().getFullYear();
    const body = z
      .object({
        unitId: z.number().int().positive(),
        termYear: z.number().int().min(thisYear).max(thisYear + 1),
        plate: z.string().trim().min(5).max(24),
        vehicleType: VehicleTypeSchema,
        vehicleModel: z.string().trim().max(120).optional(),
        requestedArea: z.enum(["COVERED", "OPEN"]),
        note: z.string().trim().max(1000).optional(),
      })
      .parse(request.body);
    const unit = ownUnit(ctx.units, body.unitId);
    const current = await pool.query<{ spot_id: string; zone_type: string }>(
      `SELECT a.spot_id, z.zone_type FROM parking_assignment a
       JOIN parking_spot s ON s.id = a.spot_id JOIN parking_zone z ON z.id = s.zone_id
       WHERE a.unit_id = $1 AND a.status = 'ACTIVE' AND a.term_year = $2 ORDER BY z.zone_type LIMIT 1`,
      [unit.id, thisYear],
    );
    await db.transaction(async (tx) => {
      await lockSiteParking(tx, unit.siteId);
      await assertPlateFree(tx, {
        tenantId: ctx.tenantId,
        siteId: unit.siteId,
        termYear: body.termYear,
        plate: body.plate,
      });
      const [row] = await tx
        .insert(parkingRequests)
        .values({
          tenantId: ctx.tenantId,
          siteId: unit.siteId,
          unitId: unit.id,
          termYear: body.termYear,
          vehicleType: body.vehicleType,
          plate: normalizePlate(body.plate),
          vehicleModel: body.vehicleModel || null,
          currentArea: current.rows[0]?.zone_type ?? "NONE",
          currentSpotId: current.rows[0] ? Number(current.rows[0].spot_id) : null,
          requestedArea: body.requestedArea,
          requestDate: new Date(),
          note: body.note || null,
          createdBy: request.authUser.id,
        })
        .returning();
      await writeAudit(tx, {
        tenantId: ctx.tenantId,
        siteId: unit.siteId,
        userId: request.authUser.id,
        action: "PARKING_REQUEST_CREATE",
        entityType: "parking_request",
        entityId: row.id,
        newData: row,
      });
    });
    return reply.status(201).send({ ok: true });
  });

  // Uygulama mağazaları, hesabın uygulama içinden silinebilmesini şart koşar.
  app.post("/me/delete-account", guard, async (request) => {
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(request.body);
    const ctx = await residentContext(request);
    const [user] = await db.select().from(users).where(eq(users.id, request.authUser.id)).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, password))) {
      throw new AppError("INVALID_CREDENTIALS", "Şifre hatalı.", 400);
    }
    const unusable = await hashPassword(randomBytes(32).toString("hex"));
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          email: null,
          phone: null,
          personId: null,
          fullName: "Silinmiş hesap",
          passwordHash: unusable,
          status: "DELETED",
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
      await revokeSessions(tx, user.id);
      await writeAudit(tx, {
        tenantId: ctx.tenantId,
        userId: user.id,
        action: "RESIDENT_ACCOUNT_DELETE",
        entityType: "user",
        entityId: user.id,
      });
    });
    return { ok: true };
  });
}
