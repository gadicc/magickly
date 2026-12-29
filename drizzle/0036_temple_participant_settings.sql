CREATE TABLE "public"."temple_participant_settings" (
	"membership_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"title" text,
	"pronouns" jsonb,
	"revision" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	CONSTRAINT "temple_participant_settings_membership_id_locale_pk" PRIMARY KEY("membership_id","locale"),
	CONSTRAINT "temple_participant_settings_locale" CHECK ("temple_participant_settings"."locale" = 'en'),
	CONSTRAINT "temple_participant_settings_version" CHECK ("temple_participant_settings"."schema_version" = 1),
	CONSTRAINT "temple_participant_settings_revision" CHECK ("temple_participant_settings"."revision" >= 1),
	CONSTRAINT "temple_participant_settings_title" CHECK ("temple_participant_settings"."title" is null or char_length("temple_participant_settings"."title") between 1 and 256),
	CONSTRAINT "temple_participant_settings_pronouns" CHECK ("temple_participant_settings"."pronouns" is null or coalesce(
    jsonb_typeof("temple_participant_settings"."pronouns") = 'object'
    and "temple_participant_settings"."pronouns" ?& array['subject','object','possessiveDeterminer','possessivePronoun','reflexive','verbAgreement']
    and "temple_participant_settings"."pronouns" - array['subject','object','possessiveDeterminer','possessivePronoun','reflexive','verbAgreement'] = '{}'::jsonb
    and jsonb_typeof("temple_participant_settings"."pronouns"->'subject') = 'string' and char_length("temple_participant_settings"."pronouns"->>'subject') between 1 and 256
    and jsonb_typeof("temple_participant_settings"."pronouns"->'object') = 'string' and char_length("temple_participant_settings"."pronouns"->>'object') between 1 and 256
    and jsonb_typeof("temple_participant_settings"."pronouns"->'possessiveDeterminer') = 'string' and char_length("temple_participant_settings"."pronouns"->>'possessiveDeterminer') between 1 and 256
    and jsonb_typeof("temple_participant_settings"."pronouns"->'possessivePronoun') = 'string' and char_length("temple_participant_settings"."pronouns"->>'possessivePronoun') between 1 and 256
    and jsonb_typeof("temple_participant_settings"."pronouns"->'reflexive') = 'string' and char_length("temple_participant_settings"."pronouns"->>'reflexive') between 1 and 256
    and "temple_participant_settings"."pronouns"->>'verbAgreement' in ('singular-verb','plural-verb'), false)),
	CONSTRAINT "temple_participant_settings_clock" CHECK (pg_catalog.isfinite("temple_participant_settings"."updated_at"))
);
--> statement-breakpoint
ALTER TABLE "public"."temple_participant_settings" ADD CONSTRAINT "temple_participant_settings_membership_id_temple_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."temple_memberships"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_participant_settings FROM PUBLIC;
