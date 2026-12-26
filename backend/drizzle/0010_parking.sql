CREATE TABLE IF NOT EXISTS "parking_zone" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "site_id" bigint NOT NULL REFERENCES "site"("id"),
  "code" varchar(32) NOT NULL,
  "name" varchar(120) NOT NULL,
  "zone_type" varchar(16) NOT NULL,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_parking_zone_site_code" ON "parking_zone" ("site_id", "code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_zone_tenant_site" ON "parking_zone" ("tenant_id", "site_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parking_spot" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "site_id" bigint NOT NULL REFERENCES "site"("id"),
  "zone_id" bigint NOT NULL REFERENCES "parking_zone"("id") ON DELETE CASCADE,
  "spot_no" varchar(32) NOT NULL,
  "spot_type" varchar(24) NOT NULL DEFAULT 'STANDARD',
  "status" varchar(24) NOT NULL DEFAULT 'ACTIVE',
  "sort_order" integer NOT NULL DEFAULT 0,
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_parking_spot_zone_no" ON "parking_spot" ("zone_id", "spot_no");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_spot_site" ON "parking_spot" ("tenant_id", "site_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parking_rotation_plan" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "site_id" bigint NOT NULL REFERENCES "site"("id"),
  "term_year" integer NOT NULL,
  "title" varchar(200) NOT NULL,
  "start_unit_no" varchar(32) NOT NULL DEFAULT '1',
  "decision_no" varchar(32),
  "decision_date" timestamptz,
  "status" varchar(24) NOT NULL DEFAULT 'DRAFT',
  "note" text,
  "finalized_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" bigint
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_parking_plan_site_year" ON "parking_rotation_plan" ("site_id", "term_year");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_plan_tenant_site" ON "parking_rotation_plan" ("tenant_id", "site_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parking_request" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "site_id" bigint NOT NULL REFERENCES "site"("id"),
  "unit_id" bigint NOT NULL REFERENCES "unit"("id"),
  "term_year" integer NOT NULL,
  "vehicle_type" varchar(24) NOT NULL DEFAULT 'AUTOMOBILE',
  "plate" varchar(24) NOT NULL,
  "vehicle_model" varchar(120),
  "current_area" varchar(16) NOT NULL DEFAULT 'NONE',
  "current_spot_id" bigint REFERENCES "parking_spot"("id") ON DELETE SET NULL,
  "requested_area" varchar(16) NOT NULL,
  "request_date" timestamptz NOT NULL,
  "priority" varchar(24) NOT NULL DEFAULT 'NORMAL',
  "status" varchar(24) NOT NULL DEFAULT 'PENDING',
  "assigned_spot_id" bigint REFERENCES "parking_spot"("id") ON DELETE SET NULL,
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" bigint
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_request_site_year" ON "parking_request" ("tenant_id", "site_id", "term_year");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_request_unit" ON "parking_request" ("unit_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_request_status" ON "parking_request" ("site_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parking_assignment" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "site_id" bigint NOT NULL REFERENCES "site"("id"),
  "plan_id" bigint REFERENCES "parking_rotation_plan"("id") ON DELETE SET NULL,
  "term_year" integer NOT NULL,
  "spot_id" bigint NOT NULL REFERENCES "parking_spot"("id") ON DELETE CASCADE,
  "unit_id" bigint NOT NULL REFERENCES "unit"("id"),
  "request_id" bigint REFERENCES "parking_request"("id") ON DELETE SET NULL,
  "vehicle_type" varchar(24) NOT NULL DEFAULT 'AUTOMOBILE',
  "plate" varchar(24),
  "vehicle_model" varchar(120),
  "previous_area" varchar(16),
  "rotation_action" varchar(24) NOT NULL DEFAULT 'MANUAL',
  "status" varchar(24) NOT NULL DEFAULT 'ACTIVE',
  "note" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" bigint
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_parking_assignment_site_year_spot" ON "parking_assignment" ("site_id", "term_year", "spot_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_assignment_site_year" ON "parking_assignment" ("tenant_id", "site_id", "term_year");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_parking_assignment_unit" ON "parking_assignment" ("unit_id");
