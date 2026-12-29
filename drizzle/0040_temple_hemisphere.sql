CREATE TABLE "public"."temple_settings" (
	"temple_id" uuid PRIMARY KEY NOT NULL,
	"hemisphere" text DEFAULT 'north' NOT NULL,
	CONSTRAINT "temple_settings_hemisphere" CHECK ("temple_settings"."hemisphere" in ('north', 'south'))
);
--> statement-breakpoint
ALTER TABLE "public"."temple_settings" ADD CONSTRAINT "temple_settings_temple_id_temples_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temples"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_settings FROM PUBLIC;
