ALTER TABLE "resident_invite" ALTER COLUMN "person_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "resident_invite" ADD COLUMN IF NOT EXISTS "user_id" bigint REFERENCES "user"("id");
--> statement-breakpoint
ALTER TABLE "resident_invite" ADD CONSTRAINT "ck_resident_invite_target" CHECK (num_nonnulls("person_id", "user_id") = 1);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ix_resident_invite_user" ON "resident_invite" ("user_id") WHERE "user_id" IS NOT NULL;
