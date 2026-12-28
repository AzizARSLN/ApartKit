ALTER TABLE "parking_rotation_plan" ADD COLUMN IF NOT EXISTS "out_unit_no" varchar(32);
--> statement-breakpoint
ALTER TABLE "parking_rotation_plan" ADD COLUMN IF NOT EXISTS "swap_count" integer;
