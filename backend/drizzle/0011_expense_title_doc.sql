ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "title" varchar(255);
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "document_path" text;
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "document_name" varchar(255);
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "document_mime" varchar(128);
