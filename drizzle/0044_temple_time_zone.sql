ALTER TABLE "public"."temple_settings" ADD COLUMN "time_zone" text;
--> statement-breakpoint
ALTER TABLE "public"."temple_settings" ADD CONSTRAINT "temple_settings_time_zone" CHECK ("temple_settings"."time_zone" is null or (length("temple_settings"."time_zone") between 1 and 64 and "temple_settings"."time_zone" ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'));
