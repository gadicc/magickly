-- Bind qualified UUID defaults only after checking the existing app dependency.
DO $officer_uuid$
BEGIN
  IF pg_catalog.to_regprocedure('public.uuid_generate_v7()') IS NULL THEN
    RAISE EXCEPTION 'Officer history requires public.uuid_generate_v7()' USING ERRCODE = 'MH001';
  END IF;
END
$officer_uuid$;
--> statement-breakpoint
CREATE TABLE "public"."temple_officer_appointments" (
	"id" uuid PRIMARY KEY DEFAULT public.uuid_generate_v7() NOT NULL,
	"temple_id" uuid NOT NULL,
	"term_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"office" text NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	CONSTRAINT "temple_officer_appointments_id_v7" CHECK ("temple_officer_appointments"."id" is null or (substring("temple_officer_appointments"."id"::text from 15 for 1) = '7' and substring("temple_officer_appointments"."id"::text from 20 for 1) in ('8','9','a','b'))),
	CONSTRAINT "temple_officer_appointments_office" CHECK ("temple_officer_appointments"."office" ~ '^[a-z][A-Za-z0-9]{0,63}$'),
	CONSTRAINT "temple_officer_appointments_interval" CHECK ("temple_officer_appointments"."starts_at" is null or "temple_officer_appointments"."ends_at" is null or "temple_officer_appointments"."ends_at" > "temple_officer_appointments"."starts_at"),
	CONSTRAINT "temple_officer_appointments_cancellation" CHECK ("temple_officer_appointments"."starts_at" is null or "temple_officer_appointments"."cancelled_at" is null or "temple_officer_appointments"."cancelled_at" <= "temple_officer_appointments"."starts_at"),
	CONSTRAINT "temple_officer_appointments_void" CHECK (("temple_officer_appointments"."voided_at" is null and "temple_officer_appointments"."void_reason" is null) or ("temple_officer_appointments"."voided_at" is not null and "temple_officer_appointments"."void_reason" is not null and length(btrim("temple_officer_appointments"."void_reason")) between 1 and 500)),
	CONSTRAINT "temple_officer_appointments_starts_at_date" CHECK ("temple_officer_appointments"."starts_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."starts_at") and "temple_officer_appointments"."starts_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."starts_at") and "temple_officer_appointments"."starts_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."starts_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_appointments_ends_at_date" CHECK ("temple_officer_appointments"."ends_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."ends_at") and "temple_officer_appointments"."ends_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."ends_at") and "temple_officer_appointments"."ends_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."ends_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_appointments_cancelled_at_date" CHECK ("temple_officer_appointments"."cancelled_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."cancelled_at") and "temple_officer_appointments"."cancelled_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."cancelled_at") and "temple_officer_appointments"."cancelled_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."cancelled_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_appointments_voided_at_date" CHECK ("temple_officer_appointments"."voided_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."voided_at") and "temple_officer_appointments"."voided_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."voided_at") and "temple_officer_appointments"."voided_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."voided_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_appointments_created_at_date" CHECK ("temple_officer_appointments"."created_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."created_at") and "temple_officer_appointments"."created_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."created_at") and "temple_officer_appointments"."created_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."created_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_appointments_updated_at_date" CHECK ("temple_officer_appointments"."updated_at" is null or (pg_catalog.isfinite("temple_officer_appointments"."updated_at") and "temple_officer_appointments"."updated_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_appointments"."updated_at") and "temple_officer_appointments"."updated_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_appointments"."updated_at" < '10000-01-01 00:00:00+00'::timestamptz))
);
--> statement-breakpoint
CREATE TABLE "public"."temple_officer_histories" (
	"temple_id" uuid PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "temple_officer_histories_revision_safe" CHECK ("temple_officer_histories"."revision" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "public"."temple_officer_history_event_changes" (
	"event_id" uuid NOT NULL,
	"entity_kind" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"before" jsonb,
	"after" jsonb NOT NULL,
	CONSTRAINT "temple_officer_history_event_changes_event_id_entity_kind_entity_id_pk" PRIMARY KEY("event_id","entity_kind","entity_id"),
	CONSTRAINT "temple_officer_history_event_changes_entity_v7" CHECK ("temple_officer_history_event_changes"."entity_id" is null or (substring("temple_officer_history_event_changes"."entity_id"::text from 15 for 1) = '7' and substring("temple_officer_history_event_changes"."entity_id"::text from 20 for 1) in ('8','9','a','b'))),
	CONSTRAINT "temple_officer_history_event_changes_kind" CHECK ("temple_officer_history_event_changes"."entity_kind" in ('term','appointment')),
	CONSTRAINT "temple_officer_history_event_changes_cells" CHECK (("temple_officer_history_event_changes"."before" is null or (jsonb_typeof("temple_officer_history_event_changes"."before") = 'object' and octet_length("temple_officer_history_event_changes"."before"::text) <= 16384)) and jsonb_typeof("temple_officer_history_event_changes"."after") = 'object' and octet_length("temple_officer_history_event_changes"."after"::text) <= 16384)
);
--> statement-breakpoint
CREATE TABLE "public"."temple_officer_history_events" (
	"id" uuid PRIMARY KEY DEFAULT public.uuid_generate_v7() NOT NULL,
	"temple_id" uuid NOT NULL,
	"before_revision" bigint NOT NULL,
	"after_revision" bigint NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid,
	"operation_id" uuid,
	"request_hash" text,
	"departed_membership_id" uuid,
	"note" text,
	"snapshot_version" integer DEFAULT 1 NOT NULL,
	"write_xid" text DEFAULT pg_catalog.pg_current_xact_id()::text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	CONSTRAINT "temple_officer_history_events_id_v7" CHECK ("temple_officer_history_events"."id" is null or (substring("temple_officer_history_events"."id"::text from 15 for 1) = '7' and substring("temple_officer_history_events"."id"::text from 20 for 1) in ('8','9','a','b'))),
	CONSTRAINT "temple_officer_history_events_operation_v7" CHECK ("temple_officer_history_events"."operation_id" is null or (substring("temple_officer_history_events"."operation_id"::text from 15 for 1) = '7' and substring("temple_officer_history_events"."operation_id"::text from 20 for 1) in ('8','9','a','b'))),
	CONSTRAINT "temple_officer_history_events_edge" CHECK ("temple_officer_history_events"."before_revision" between 0 and 9007199254740991 and "temple_officer_history_events"."after_revision" between "temple_officer_history_events"."before_revision" and 9007199254740991 and "temple_officer_history_events"."after_revision" <= "temple_officer_history_events"."before_revision" + 1),
	CONSTRAINT "temple_officer_history_events_kind" CHECK (("temple_officer_history_events"."kind" = 'command' and "temple_officer_history_events"."actor_id" is not null and "temple_officer_history_events"."operation_id" is not null and "temple_officer_history_events"."request_hash" ~ '^[0-9a-f]{64}$' and "temple_officer_history_events"."request_hash" is not null and "temple_officer_history_events"."departed_membership_id" is null) or ("temple_officer_history_events"."kind" = 'departure' and "temple_officer_history_events"."actor_id" is null and "temple_officer_history_events"."operation_id" is null and "temple_officer_history_events"."request_hash" is null and "temple_officer_history_events"."departed_membership_id" is not null and "temple_officer_history_events"."after_revision" = "temple_officer_history_events"."before_revision" + 1)),
	CONSTRAINT "temple_officer_history_events_note" CHECK ("temple_officer_history_events"."note" is null or length("temple_officer_history_events"."note") <= 500),
	CONSTRAINT "temple_officer_history_events_snapshot" CHECK ("temple_officer_history_events"."snapshot_version" = 1),
	CONSTRAINT "temple_officer_history_events_xid" CHECK ("temple_officer_history_events"."write_xid" ~ '^[0-9]{1,20}$'),
	CONSTRAINT "temple_officer_history_events_observed_date" CHECK ("temple_officer_history_events"."observed_at" is null or (pg_catalog.isfinite("temple_officer_history_events"."observed_at") and "temple_officer_history_events"."observed_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_history_events"."observed_at") and "temple_officer_history_events"."observed_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_history_events"."observed_at" < '10000-01-01 00:00:00+00'::timestamptz))
);
--> statement-breakpoint
CREATE TABLE "public"."temple_officer_terms" (
	"id" uuid PRIMARY KEY DEFAULT public.uuid_generate_v7() NOT NULL,
	"temple_id" uuid NOT NULL,
	"label" text NOT NULL,
	"time_zone" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) NOT NULL,
	CONSTRAINT "temple_officer_terms_identity" UNIQUE("id","temple_id"),
	CONSTRAINT "temple_officer_terms_id_v7" CHECK ("temple_officer_terms"."id" is null or (substring("temple_officer_terms"."id"::text from 15 for 1) = '7' and substring("temple_officer_terms"."id"::text from 20 for 1) in ('8','9','a','b'))),
	CONSTRAINT "temple_officer_terms_label" CHECK (length(btrim("temple_officer_terms"."label")) > 0 and length("temple_officer_terms"."label") <= 120),
	CONSTRAINT "temple_officer_terms_zone" CHECK (length(btrim("temple_officer_terms"."time_zone")) > 0 and length("temple_officer_terms"."time_zone") <= 64),
	CONSTRAINT "temple_officer_terms_interval" CHECK ("temple_officer_terms"."ends_at" is null or "temple_officer_terms"."ends_at" > "temple_officer_terms"."starts_at"),
	CONSTRAINT "temple_officer_terms_void" CHECK (("temple_officer_terms"."voided_at" is null and "temple_officer_terms"."void_reason" is null) or ("temple_officer_terms"."voided_at" is not null and "temple_officer_terms"."void_reason" is not null and length(btrim("temple_officer_terms"."void_reason")) between 1 and 500)),
	CONSTRAINT "temple_officer_terms_starts_at_date" CHECK ("temple_officer_terms"."starts_at" is null or (pg_catalog.isfinite("temple_officer_terms"."starts_at") and "temple_officer_terms"."starts_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_terms"."starts_at") and "temple_officer_terms"."starts_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_terms"."starts_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_terms_ends_at_date" CHECK ("temple_officer_terms"."ends_at" is null or (pg_catalog.isfinite("temple_officer_terms"."ends_at") and "temple_officer_terms"."ends_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_terms"."ends_at") and "temple_officer_terms"."ends_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_terms"."ends_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_terms_voided_at_date" CHECK ("temple_officer_terms"."voided_at" is null or (pg_catalog.isfinite("temple_officer_terms"."voided_at") and "temple_officer_terms"."voided_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_terms"."voided_at") and "temple_officer_terms"."voided_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_terms"."voided_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_terms_created_at_date" CHECK ("temple_officer_terms"."created_at" is null or (pg_catalog.isfinite("temple_officer_terms"."created_at") and "temple_officer_terms"."created_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_terms"."created_at") and "temple_officer_terms"."created_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_terms"."created_at" < '10000-01-01 00:00:00+00'::timestamptz)),
	CONSTRAINT "temple_officer_terms_updated_at_date" CHECK ("temple_officer_terms"."updated_at" is null or (pg_catalog.isfinite("temple_officer_terms"."updated_at") and "temple_officer_terms"."updated_at" = pg_catalog.date_trunc('milliseconds', "temple_officer_terms"."updated_at") and "temple_officer_terms"."updated_at" >= '0001-01-01 00:00:00+00'::timestamptz and "temple_officer_terms"."updated_at" < '10000-01-01 00:00:00+00'::timestamptz))
);
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_histories" ADD CONSTRAINT "temple_officer_histories_temple_id_temples_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temples"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_history_events" ADD CONSTRAINT "temple_officer_history_events_actor_id_auth_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Preserve parent -> grant -> period ordering while older capture is active.
LOCK TABLE public.temple_memberships IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DO $officer_isolation$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Officer history requires read committed migration' USING ERRCODE = 'MH001';
  END IF;
END
$officer_isolation$;
--> statement-breakpoint
LOCK TABLE public.temple_membership_periods IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
ALTER TABLE "public"."temple_membership_periods" ADD CONSTRAINT "temple_membership_periods_identity" UNIQUE("membership_id","user_id","temple_id");
--> statement-breakpoint
CREATE INDEX "temple_officer_appointments_term" ON "public"."temple_officer_appointments" USING btree ("term_id");
--> statement-breakpoint
CREATE INDEX "temple_officer_appointments_enrollment" ON "public"."temple_officer_appointments" USING btree ("membership_id");
--> statement-breakpoint
CREATE INDEX "temple_officer_appointments_temple" ON "public"."temple_officer_appointments" USING btree ("temple_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "temple_officer_history_events_operation" ON "public"."temple_officer_history_events" USING btree ("operation_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "temple_officer_history_events_departure" ON "public"."temple_officer_history_events" USING btree ("departed_membership_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "temple_officer_history_events_positive_edge" ON "public"."temple_officer_history_events" USING btree ("temple_id","after_revision") WHERE "temple_officer_history_events"."after_revision" > "temple_officer_history_events"."before_revision";
--> statement-breakpoint
CREATE INDEX "temple_officer_history_events_temple" ON "public"."temple_officer_history_events" USING btree ("temple_id","observed_at","id");
--> statement-breakpoint
CREATE INDEX "temple_officer_terms_temple_start" ON "public"."temple_officer_terms" USING btree ("temple_id","starts_at");
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_appointments" ADD CONSTRAINT "temple_officer_appointments_term_fk" FOREIGN KEY ("term_id","temple_id") REFERENCES "public"."temple_officer_terms"("id","temple_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_appointments" ADD CONSTRAINT "temple_officer_appointments_enrollment_fk" FOREIGN KEY ("membership_id","user_id","temple_id") REFERENCES "public"."temple_membership_periods"("membership_id","user_id","temple_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_history_event_changes" ADD CONSTRAINT "temple_officer_changes_event_fk" FOREIGN KEY ("event_id") REFERENCES "public"."temple_officer_history_events"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_history_events" ADD CONSTRAINT "temple_officer_events_history_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temple_officer_histories"("temple_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_history_events" ADD CONSTRAINT "temple_officer_events_departure_fk" FOREIGN KEY ("departed_membership_id") REFERENCES "public"."temple_membership_periods"("membership_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "public"."temple_officer_terms" ADD CONSTRAINT "temple_officer_terms_history_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temple_officer_histories"("temple_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- All history is retained, including voids and no-op command receipts.
CREATE FUNCTION public.refuse_temple_officer_erase() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $refuse$
BEGIN
  RAISE EXCEPTION 'Officer history is retained' USING ERRCODE = 'MH001';
END
$refuse$;
--> statement-breakpoint
CREATE FUNCTION public.temple_officer_event_context(scope_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $context$
DECLARE setting_value text; event_id uuid;
BEGIN
  setting_value := pg_catalog.current_setting('magickli.officer_event_id', true);
  IF setting_value IS NULL OR setting_value = '' OR
     setting_value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Officer change needs an event context' USING ERRCODE = 'MH001';
  END IF;
  event_id := setting_value::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.temple_officer_history_events AS event
    JOIN public.temple_officer_histories AS history ON history.temple_id = event.temple_id
    WHERE event.id = event_id AND event.temple_id = scope_id
      AND event.write_xid = pg_catalog.pg_current_xact_id()::text
      AND history.revision = event.before_revision
      AND event.after_revision = event.before_revision + 1) THEN
    RAISE EXCEPTION 'Officer event context is stale or mismatched' USING ERRCODE = 'MH001';
  END IF;
  RETURN event_id;
END
$context$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_officer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $event$
DECLARE revision_now bigint;
BEGIN
  IF TG_RELID <> 'public.temple_officer_history_events'::regclass OR
     TG_OP <> 'INSERT' OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' THEN
    RAISE EXCEPTION 'Invalid officer event trigger' USING ERRCODE = 'MH001';
  END IF;
  SELECT revision INTO revision_now FROM public.temple_officer_histories
    WHERE temple_id = NEW.temple_id FOR UPDATE;
  IF NOT FOUND OR NEW.before_revision <> revision_now OR
     NEW.write_xid <> pg_catalog.pg_current_xact_id()::text THEN
    RAISE EXCEPTION 'Officer event revision or transaction is stale' USING ERRCODE = 'MH001';
  END IF;
  IF NEW.kind = 'departure' AND pg_catalog.pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Officer departure needs membership capture' USING ERRCODE = 'MH001';
  END IF;
  IF NEW.kind = 'departure' AND NOT EXISTS (
    SELECT 1 FROM public.temple_membership_periods WHERE
      membership_id = NEW.departed_membership_id AND temple_id = NEW.temple_id AND left_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Officer departure enrollment is inconsistent' USING ERRCODE = 'MH001';
  END IF;
  RETURN NEW;
END
$event$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_officer_counter() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $counter$
BEGIN
  IF TG_RELID <> 'public.temple_officer_histories'::regclass OR
     TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' THEN
    RAISE EXCEPTION 'Invalid officer counter trigger' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision <> 0 THEN
      RAISE EXCEPTION 'Officer counter starts at zero' USING ERRCODE = 'MH001';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    IF NEW.temple_id <> OLD.temple_id OR NEW.revision <> OLD.revision + 1 OR NOT EXISTS (
      SELECT 1 FROM public.temple_officer_history_events WHERE temple_id = OLD.temple_id
        AND before_revision = OLD.revision AND after_revision = NEW.revision
        AND write_xid = pg_catalog.pg_current_xact_id()::text
    ) THEN
      RAISE EXCEPTION 'Officer counter needs its next event' USING ERRCODE = 'MH001';
    END IF;
  ELSE
    RAISE EXCEPTION 'Officer counter is retained' USING ERRCODE = 'MH001';
  END IF;
  RETURN NEW;
END
$counter$;
--> statement-breakpoint
-- Explicit snapshot keys; dates are exact UTC milliseconds, independent of session zone.
CREATE FUNCTION public.temple_officer_fact_snapshot(kind text, fact jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE STRICT SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $snapshot$
DECLARE result jsonb;
BEGIN
  result := pg_catalog.jsonb_build_object(
    'schemaVersion', 1, 'kind', kind, 'id', fact->'id', 'templeId', fact->'temple_id',
    'createdAtMs', (extract(epoch FROM (fact->>'created_at')::timestamptz) * 1000)::bigint,
    'updatedAtMs', (extract(epoch FROM (fact->>'updated_at')::timestamptz) * 1000)::bigint,
    'voidedAtMs', (extract(epoch FROM (fact->>'voided_at')::timestamptz) * 1000)::bigint,
    'voidReason', fact->'void_reason');
  IF kind = 'term' THEN
    RETURN result || pg_catalog.jsonb_build_object(
      'label', fact->'label', 'timeZone', fact->'time_zone',
      'startsAtMs', (extract(epoch FROM (fact->>'starts_at')::timestamptz) * 1000)::bigint,
      'endsAtMs', (extract(epoch FROM (fact->>'ends_at')::timestamptz) * 1000)::bigint);
  ELSIF kind = 'appointment' THEN
    RETURN result || pg_catalog.jsonb_build_object(
      'termId', fact->'term_id', 'membershipId', fact->'membership_id',
      'userId', fact->'user_id', 'office', fact->'office',
      'startsAtMs', (extract(epoch FROM (fact->>'starts_at')::timestamptz) * 1000)::bigint,
      'endsAtMs', (extract(epoch FROM (fact->>'ends_at')::timestamptz) * 1000)::bigint,
      'cancelledAtMs', (extract(epoch FROM (fact->>'cancelled_at')::timestamptz) * 1000)::bigint);
  END IF;
  RAISE EXCEPTION 'Invalid officer snapshot kind' USING ERRCODE = 'MH001';
END
$snapshot$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_officer_fact() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fact$
DECLARE kind text; before_fact jsonb; after_fact jsonb;
BEGIN
  IF TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' OR TG_OP NOT IN ('INSERT', 'UPDATE') THEN
    RAISE EXCEPTION 'Invalid officer fact trigger' USING ERRCODE = 'MH001';
  END IF;
  IF TG_RELID = 'public.temple_officer_terms'::regclass THEN kind := 'term';
  ELSIF TG_RELID = 'public.temple_officer_appointments'::regclass THEN kind := 'appointment';
  ELSE RAISE EXCEPTION 'Invalid officer fact table' USING ERRCODE = 'MH001'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    IF ROW(NEW.id, NEW.temple_id, NEW.created_at) IS DISTINCT FROM ROW(OLD.id, OLD.temple_id, OLD.created_at) THEN
      RAISE EXCEPTION 'Officer fact identity is immutable' USING ERRCODE = 'MH001';
    END IF;
    IF kind = 'appointment' THEN
      IF ROW(NEW.term_id, NEW.membership_id, NEW.user_id, NEW.office) IS DISTINCT FROM
         ROW(OLD.term_id, OLD.membership_id, OLD.user_id, OLD.office) THEN
        RAISE EXCEPTION 'Officer appointment identity is immutable' USING ERRCODE = 'MH001';
      END IF;
      IF OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL AND
         ROW(NEW.starts_at, NEW.ends_at) IS DISTINCT FROM ROW(OLD.starts_at, OLD.ends_at) THEN
        RAISE EXCEPTION 'Withdrawal must retain original appointment bounds' USING ERRCODE = 'MH001';
      END IF;
      IF OLD.cancelled_at IS NOT NULL AND NEW.voided_at IS NULL THEN
        RAISE EXCEPTION 'Cancelled officer fact may only become void' USING ERRCODE = 'MH001';
      END IF;
    END IF;
    IF OLD.voided_at IS NOT NULL THEN
      RAISE EXCEPTION 'Voided officer fact is terminal' USING ERRCODE = 'MH001';
    END IF;
    before_fact := pg_catalog.to_jsonb(OLD);
    after_fact := pg_catalog.to_jsonb(NEW);
    IF NEW.voided_at IS NOT NULL AND
       (after_fact - ARRAY['voided_at', 'void_reason', 'updated_at']) IS DISTINCT FROM
       (before_fact - ARRAY['voided_at', 'void_reason', 'updated_at']) THEN
      RAISE EXCEPTION 'Void must retain the original officer fact' USING ERRCODE = 'MH001';
    END IF;
    IF (public.temple_officer_fact_snapshot(kind, before_fact) - 'updatedAtMs') IS NOT DISTINCT FROM
       (public.temple_officer_fact_snapshot(kind, after_fact) - 'updatedAtMs') THEN
      RAISE EXCEPTION 'Officer metadata cannot change without a fact change' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  PERFORM public.temple_officer_event_context(NEW.temple_id);
  RETURN NEW;
END
$fact$;
--> statement-breakpoint
CREATE FUNCTION public.audit_temple_officer_fact() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $audit$
DECLARE kind text; event_id uuid; before_fact jsonb;
BEGIN
  IF TG_LEVEL <> 'ROW' OR TG_WHEN <> 'AFTER' OR TG_OP NOT IN ('INSERT', 'UPDATE') THEN
    RAISE EXCEPTION 'Invalid officer audit trigger' USING ERRCODE = 'MH001';
  END IF;
  IF TG_RELID = 'public.temple_officer_terms'::regclass THEN kind := 'term';
  ELSIF TG_RELID = 'public.temple_officer_appointments'::regclass THEN kind := 'appointment';
  ELSE RAISE EXCEPTION 'Invalid officer audit table' USING ERRCODE = 'MH001'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
    before_fact := public.temple_officer_fact_snapshot(kind, pg_catalog.to_jsonb(OLD));
  END IF;
  event_id := public.temple_officer_event_context(NEW.temple_id);
  INSERT INTO public.temple_officer_history_event_changes(event_id, entity_kind, entity_id, "before", "after")
    VALUES(event_id, kind, NEW.id, before_fact, public.temple_officer_fact_snapshot(kind, pg_catalog.to_jsonb(NEW)));
  RETURN NULL;
END
$audit$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_officer_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $change$
DECLARE scope_id uuid;
BEGIN
  IF TG_RELID <> 'public.temple_officer_history_event_changes'::regclass OR
     TG_OP <> 'INSERT' OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' OR pg_catalog.pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Officer audit rows need the fact trigger' USING ERRCODE = 'MH001';
  END IF;
  SELECT temple_id INTO scope_id FROM public.temple_officer_history_events WHERE id = NEW.event_id;
  IF scope_id IS NULL OR public.temple_officer_event_context(scope_id) <> NEW.event_id THEN
    RAISE EXCEPTION 'Officer audit context is mismatched' USING ERRCODE = 'MH001';
  END IF;
  RETURN NEW;
END
$change$;
--> statement-breakpoint
CREATE FUNCTION public.check_temple_officer_event_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $complete$
DECLARE revision_now bigint; has_children boolean;
BEGIN
  IF TG_RELID <> 'public.temple_officer_history_events'::regclass OR
     TG_OP <> 'INSERT' OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'AFTER' THEN
    RAISE EXCEPTION 'Invalid officer completion trigger' USING ERRCODE = 'MH001';
  END IF;
  SELECT revision INTO revision_now FROM public.temple_officer_histories WHERE temple_id = NEW.temple_id;
  SELECT EXISTS(SELECT 1 FROM public.temple_officer_history_event_changes WHERE event_id = NEW.id) INTO has_children;
  IF revision_now IS NULL OR revision_now < NEW.after_revision OR
     has_children <> (NEW.after_revision > NEW.before_revision) THEN
    RAISE EXCEPTION 'Officer event is incomplete' USING ERRCODE = 'MH001';
  END IF;
  RETURN NULL;
END
$complete$;
--> statement-breakpoint
CREATE FUNCTION public.close_departed_temple_officers(
  member_id uuid, person_id uuid, scope_id uuid, departure_at timestamptz, observed_at timestamptz
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $departure$
DECLARE
  revision_now bigint; appointment record; event_id uuid;
  previous_context text;
BEGIN
  -- The caller already holds grant then period locks. Never acquire a temple lock here.
  SELECT revision INTO revision_now FROM public.temple_officer_histories
    WHERE temple_id = scope_id FOR UPDATE;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.temple_officer_appointments WHERE temple_id = scope_id) THEN
      RAISE EXCEPTION 'Officer history counter is missing' USING ERRCODE = 'MH001';
    END IF;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.temple_officer_appointments AS ap
      JOIN public.temple_officer_terms AS term ON term.id = ap.term_id AND term.temple_id = ap.temple_id
      WHERE ap.membership_id = member_id AND ap.temple_id = scope_id
        AND ap.voided_at IS NULL AND term.voided_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Nonvoid officer appointment has a void term' USING ERRCODE = 'MH001';
  END IF;
  previous_context := pg_catalog.current_setting('magickli.officer_event_id', true);
  FOR appointment IN
    SELECT ap.id, COALESCE(ap.starts_at, term.starts_at) AS starts_at
    FROM public.temple_officer_appointments AS ap
    JOIN public.temple_officer_terms AS term ON term.id = ap.term_id AND term.temple_id = ap.temple_id
    WHERE ap.membership_id = member_id AND ap.user_id = person_id AND ap.temple_id = scope_id
      AND ap.voided_at IS NULL AND term.voided_at IS NULL AND ap.cancelled_at IS NULL
      AND (COALESCE(ap.ends_at, term.ends_at) IS NULL OR COALESCE(ap.ends_at, term.ends_at) > departure_at)
    ORDER BY ap.id
  LOOP
    IF event_id IS NULL THEN
      event_id := public.uuid_generate_v7();
      INSERT INTO public.temple_officer_history_events (
        id, temple_id, before_revision, after_revision, kind, departed_membership_id, observed_at
      ) VALUES (event_id, scope_id, revision_now, revision_now + 1, 'departure', member_id, observed_at);
      PERFORM pg_catalog.set_config('magickli.officer_event_id', event_id::text, true);
    END IF;
    IF appointment.starts_at >= departure_at THEN
      UPDATE public.temple_officer_appointments SET cancelled_at = departure_at, updated_at = observed_at
        WHERE id = appointment.id;
    ELSE
      UPDATE public.temple_officer_appointments SET ends_at = departure_at, updated_at = observed_at
        WHERE id = appointment.id;
    END IF;
  END LOOP;
  IF event_id IS NOT NULL THEN
    UPDATE public.temple_officer_histories SET revision = revision_now + 1 WHERE temple_id = scope_id;
    PERFORM pg_catalog.set_config('magickli.officer_event_id', COALESCE(previous_context, ''), true);
  END IF;
END
$departure$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.capture_temple_membership_period() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $capture$
DECLARE
  member_row public.temple_memberships%ROWTYPE;
  observed_at timestamptz;
  changed_rows bigint;
  departure_at timestamptz;
BEGIN
  IF TG_RELID <> 'public.temple_memberships'::regclass
     OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'AFTER' THEN
    RAISE EXCEPTION 'Invalid membership history capture' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW.user_id, NEW.temple_id) IS DISTINCT FROM
       ROW(OLD.id, OLD.user_id, OLD.temple_id) THEN
      RAISE EXCEPTION 'Membership identity is immutable' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' AND pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Membership departure requires read committed' USING ERRCODE = 'MH001';
  END IF;
  observed_at := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  IF TG_OP = 'DELETE' THEN member_row := OLD; ELSE member_row := NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.temple_membership_periods (
      membership_id, user_id, temple_id, entered_at, left_at, recorded_at,
      grade, admin, motto, added_at, member_since, created_at, updated_at,
      legacy_sync_updated_at_milliseconds
    ) VALUES (
      member_row.id, member_row.user_id, member_row.temple_id, observed_at, NULL, observed_at,
      member_row.grade, member_row.admin, member_row.motto, member_row.added_at,
      member_row.member_since, member_row.created_at, member_row.updated_at,
      member_row.legacy_sync_updated_at_milliseconds
    );
  ELSIF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.temple_membership_periods AS period SET
      left_at = CASE WHEN TG_OP = 'DELETE'
        THEN GREATEST(observed_at, period.recorded_at, period.entered_at)
        ELSE period.left_at END,
      grade = member_row.grade,
      admin = member_row.admin,
      motto = member_row.motto,
      added_at = member_row.added_at,
      member_since = member_row.member_since,
      created_at = member_row.created_at,
      updated_at = member_row.updated_at,
      legacy_sync_updated_at_milliseconds = member_row.legacy_sync_updated_at_milliseconds
    WHERE period.membership_id = member_row.id AND period.user_id = member_row.user_id
      AND period.temple_id = member_row.temple_id AND period.left_at IS NULL
    RETURNING period.left_at INTO departure_at;
    GET DIAGNOSTICS changed_rows = ROW_COUNT;
    IF changed_rows <> 1 THEN
      RAISE EXCEPTION 'Membership history is inconsistent' USING ERRCODE = 'MH001';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid membership history operation' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM public.close_departed_temple_officers(member_row.id, member_row.user_id, member_row.temple_id, departure_at, observed_at);
  END IF;
  RETURN NULL;
END
$capture$;

--> statement-breakpoint
CREATE TRIGGER temple_officer_counter_guard BEFORE INSERT OR UPDATE OR DELETE ON public.temple_officer_histories FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_counter();
--> statement-breakpoint
CREATE TRIGGER temple_officer_event_guard BEFORE INSERT ON public.temple_officer_history_events FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_event();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER temple_officer_event_complete AFTER INSERT ON public.temple_officer_history_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_temple_officer_event_complete();
--> statement-breakpoint
CREATE TRIGGER temple_officer_terms_guard BEFORE INSERT OR UPDATE ON public.temple_officer_terms FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_fact();
--> statement-breakpoint
CREATE TRIGGER temple_officer_terms_audit AFTER INSERT OR UPDATE ON public.temple_officer_terms FOR EACH ROW EXECUTE FUNCTION public.audit_temple_officer_fact();
--> statement-breakpoint
CREATE TRIGGER temple_officer_terms_no_delete BEFORE DELETE ON public.temple_officer_terms FOR EACH ROW EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
CREATE TRIGGER temple_officer_appointments_guard BEFORE INSERT OR UPDATE ON public.temple_officer_appointments FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_fact();
--> statement-breakpoint
CREATE TRIGGER temple_officer_appointments_audit AFTER INSERT OR UPDATE ON public.temple_officer_appointments FOR EACH ROW EXECUTE FUNCTION public.audit_temple_officer_fact();
--> statement-breakpoint
CREATE TRIGGER temple_officer_appointments_no_delete BEFORE DELETE ON public.temple_officer_appointments FOR EACH ROW EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
CREATE TRIGGER temple_officer_history_events_immutable BEFORE UPDATE OR DELETE ON public.temple_officer_history_events FOR EACH ROW EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
CREATE TRIGGER temple_officer_history_event_changes_immutable BEFORE UPDATE OR DELETE ON public.temple_officer_history_event_changes FOR EACH ROW EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
CREATE TRIGGER temple_officer_histories_no_truncate BEFORE TRUNCATE ON public.temple_officer_histories FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_officer_histories FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER temple_officer_terms_no_truncate BEFORE TRUNCATE ON public.temple_officer_terms FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_officer_terms FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER temple_officer_appointments_no_truncate BEFORE TRUNCATE ON public.temple_officer_appointments FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_officer_appointments FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER temple_officer_history_events_no_truncate BEFORE TRUNCATE ON public.temple_officer_history_events FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_officer_history_events FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER temple_officer_history_event_changes_no_truncate BEFORE TRUNCATE ON public.temple_officer_history_event_changes FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_officer_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_officer_history_event_changes FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.refuse_temple_officer_erase() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.temple_officer_event_context(uuid) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_officer_event() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_officer_counter() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.temple_officer_fact_snapshot(text,jsonb) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_officer_fact() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.audit_temple_officer_fact() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.check_temple_officer_event_complete() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.close_departed_temple_officers(uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.capture_temple_membership_period() FROM PUBLIC;

--> statement-breakpoint
CREATE TRIGGER temple_officer_changes_guard BEFORE INSERT ON public.temple_officer_history_event_changes
FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_change();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_officer_change() FROM PUBLIC;

--> statement-breakpoint
-- This invoker check runs before the definer header validator masks current_user.
CREATE FUNCTION public.guard_temple_officer_departure_origin() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $origin$
DECLARE owner_name name;
BEGIN
  IF TG_RELID <> 'public.temple_officer_history_events'::regclass OR
     TG_OP <> 'INSERT' OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' THEN
    RAISE EXCEPTION 'Invalid officer departure origin trigger' USING ERRCODE = 'MH001';
  END IF;
  IF NEW.kind = 'departure' THEN
    SELECT pg_catalog.pg_get_userbyid(relowner) INTO owner_name FROM pg_catalog.pg_class WHERE oid = TG_RELID;
    IF current_user <> owner_name THEN
      RAISE EXCEPTION 'Officer departure requires the history owner context' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  RETURN NEW;
END
$origin$;
--> statement-breakpoint
CREATE TRIGGER temple_officer_departure_origin_guard BEFORE INSERT ON public.temple_officer_history_events
FOR EACH ROW EXECUTE FUNCTION public.guard_temple_officer_departure_origin();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_officer_departure_origin() FROM PUBLIC;
