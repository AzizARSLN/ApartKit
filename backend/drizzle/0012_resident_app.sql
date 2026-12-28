ALTER TABLE "user" ALTER COLUMN "email" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "phone" varchar(32);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "person_id" bigint REFERENCES "person"("id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_user_tenant_phone" ON "user" ("tenant_id", "phone") WHERE "phone" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_user_person" ON "user" ("person_id") WHERE "person_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "resident_invite" (
  "id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "tenant_id" bigint NOT NULL REFERENCES "kurum"("id"),
  "person_id" bigint NOT NULL REFERENCES "person"("id"),
  "code_hash" varchar(128) NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "created_by" bigint
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ux_resident_invite_code" ON "resident_invite" ("code_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_resident_invite_person" ON "resident_invite" ("person_id");
--> statement-breakpoint
ALTER TABLE "ticket_comment" ADD COLUMN IF NOT EXISTS "is_public" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_ticket_unit" ON "ticket" ("unit_id");
