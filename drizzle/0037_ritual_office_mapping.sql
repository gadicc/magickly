CREATE TABLE "public"."temple_ritual_office_mappings" (
	"temple_id" uuid NOT NULL,
	"ritual_id" uuid NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"revision" integer NOT NULL,
	"binding_schema_sha256" text,
	"overrides" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp()) NOT NULL,
	CONSTRAINT "temple_ritual_office_mappings_temple_id_ritual_id_pk" PRIMARY KEY("temple_id","ritual_id"),
	CONSTRAINT "temple_ritual_office_mappings_version" CHECK ("temple_ritual_office_mappings"."schema_version"=1),
	CONSTRAINT "temple_ritual_office_mappings_revision" CHECK ("temple_ritual_office_mappings"."revision">=1),
	CONSTRAINT "temple_ritual_office_mappings_hash" CHECK ("temple_ritual_office_mappings"."binding_schema_sha256" is null or "temple_ritual_office_mappings"."binding_schema_sha256" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "temple_ritual_office_mappings_object" CHECK (jsonb_typeof("temple_ritual_office_mappings"."overrides")='object' and octet_length("temple_ritual_office_mappings"."overrides"::text)<=16384),
	CONSTRAINT "temple_ritual_office_mappings_empty" CHECK (("temple_ritual_office_mappings"."overrides"='{}'::jsonb)=("temple_ritual_office_mappings"."binding_schema_sha256" is null)),
	CONSTRAINT "temple_ritual_office_mappings_clock" CHECK (pg_catalog.isfinite("temple_ritual_office_mappings"."updated_at"))
);
--> statement-breakpoint
ALTER TABLE "public"."temple_ritual_office_mappings" ADD CONSTRAINT "temple_ritual_office_mappings_temple_id_temples_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temples"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ritual_office_mappings" ADD CONSTRAINT "temple_ritual_office_mappings_ritual_id_rituals_id_fk" FOREIGN KEY ("ritual_id") REFERENCES "public"."rituals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "temple_ritual_office_mappings_ritual_idx" ON "public"."temple_ritual_office_mappings" USING btree ("ritual_id");
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_ritual_office_mappings FROM PUBLIC;
