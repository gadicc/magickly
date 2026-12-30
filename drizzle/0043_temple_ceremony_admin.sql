-- Head DDL runs offline under exclusive locks; the existing head guard already
-- requires one version increment for every label update. No guard is replaced.
ALTER TABLE "public"."temple_ceremonies" ADD COLUMN "label" text;
--> statement-breakpoint
ALTER TABLE "public"."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_label" CHECK ("temple_ceremonies"."label" is null or (char_length("temple_ceremonies"."label") between 1 and 120 and "temple_ceremonies"."label" !~ E'[\u0001-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]'));
--> statement-breakpoint
ALTER TABLE "public"."temple_ceremonies" DROP CONSTRAINT "temple_ceremonies_privacy_capacity";
--> statement-breakpoint
ALTER TABLE "public"."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_privacy_capacity" CHECK ("temple_ceremonies"."head_version"::bigint + jsonb_array_length(jsonb_path_query_array("temple_ceremonies"."entered_forms", '$.*'))::bigint + (case when "temple_ceremonies"."label" is null then 0 else 1 end)::bigint <= 2147483647);
--> statement-breakpoint
DROP INDEX "public"."temple_ceremonies_temple_idx";
--> statement-breakpoint
CREATE INDEX "temple_ceremonies_temple_date_idx" ON "public"."temple_ceremonies" USING btree ("temple_id","performance_instant_ms","id");
