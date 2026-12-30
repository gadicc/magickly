CREATE TABLE "public"."temple_ceremonies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"temple_id" uuid NOT NULL,
	"ritual_id" uuid NOT NULL,
	"create_request_hash" text NOT NULL,
	"head_version" integer NOT NULL,
	"latest_revision" integer NOT NULL,
	"draft_content_sha256" text NOT NULL,
	"performance_instant_ms" bigint NOT NULL,
	"time_zone" text NOT NULL,
	"bindings" jsonb NOT NULL,
	CONSTRAINT "temple_ceremonies_id_v7" CHECK (substring("temple_ceremonies"."id"::text from 15 for 1) = '7' and substring("temple_ceremonies"."id"::text from 20 for 1) in ('8','9','a','b')),
	CONSTRAINT "temple_ceremonies_create_hash" CHECK ("temple_ceremonies"."create_request_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "temple_ceremonies_content_hash" CHECK ("temple_ceremonies"."draft_content_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "temple_ceremonies_head_version" CHECK ("temple_ceremonies"."head_version" between 1 and 2147483647),
	CONSTRAINT "temple_ceremonies_latest_revision" CHECK ("temple_ceremonies"."latest_revision" between 0 and 2147483647),
	CONSTRAINT "temple_ceremonies_instant" CHECK ("temple_ceremonies"."performance_instant_ms" between -62135596800000 and 253402300799999),
	CONSTRAINT "temple_ceremonies_zone" CHECK (char_length("temple_ceremonies"."time_zone") between 1 and 64),
	CONSTRAINT "temple_ceremonies_bindings" CHECK (jsonb_typeof("temple_ceremonies"."bindings") = 'array' and jsonb_array_length("temple_ceremonies"."bindings") <= 64)
);
--> statement-breakpoint
CREATE TABLE "public"."temple_ceremony_consents" (
	"membership_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"temple_id" uuid NOT NULL,
	"allowed" boolean NOT NULL,
	"notice_version" integer,
	"revision" integer NOT NULL,
	CONSTRAINT "temple_ceremony_consents_id_v7" CHECK (substring("temple_ceremony_consents"."membership_id"::text from 15 for 1) = '7' and substring("temple_ceremony_consents"."membership_id"::text from 20 for 1) in ('8','9','a','b')),
	CONSTRAINT "temple_ceremony_consents_revision" CHECK ("temple_ceremony_consents"."revision" between 1 and 2147483647),
	CONSTRAINT "temple_ceremony_consents_notice" CHECK (("temple_ceremony_consents"."allowed" and "temple_ceremony_consents"."notice_version" = 1 and "temple_ceremony_consents"."notice_version" is not null) or (not "temple_ceremony_consents"."allowed" and "temple_ceremony_consents"."notice_version" is null))
);
--> statement-breakpoint
CREATE TABLE "public"."temple_ceremony_lineage" (
	"ceremony_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"role" text NOT NULL,
	"membership_id" uuid NOT NULL,
	"settings_revision" integer NOT NULL,
	CONSTRAINT "temple_ceremony_lineage_ceremony_id_revision_role_pk" PRIMARY KEY("ceremony_id","revision","role"),
	CONSTRAINT "temple_ceremony_lineage_member_v7" CHECK (substring("temple_ceremony_lineage"."membership_id"::text from 15 for 1) = '7' and substring("temple_ceremony_lineage"."membership_id"::text from 20 for 1) in ('8','9','a','b')),
	CONSTRAINT "temple_ceremony_lineage_settings_revision" CHECK ("temple_ceremony_lineage"."settings_revision" between 1 and 2147483647),
	CONSTRAINT "temple_ceremony_lineage_role" CHECK ("temple_ceremony_lineage"."role" ~ '^[A-Za-z][A-Za-z0-9]*$')
);
--> statement-breakpoint
CREATE TABLE "public"."temple_ceremony_payloads" (
	"ceremony_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"source" text,
	CONSTRAINT "temple_ceremony_payloads_ceremony_id_revision_pk" PRIMARY KEY("ceremony_id","revision"),
	CONSTRAINT "temple_ceremony_payloads_bytes" CHECK ("temple_ceremony_payloads"."source" is null or octet_length("temple_ceremony_payloads"."source") <= 8388608)
);
--> statement-breakpoint
CREATE TABLE "public"."temple_ceremony_revisions" (
	"ceremony_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"operation_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"content_sha256" text NOT NULL,
	"artifact_id" uuid NOT NULL,
	"payload_sha256" text NOT NULL,
	"performance_instant_ms" bigint NOT NULL,
	"time_zone" text NOT NULL,
	"created_xid" text DEFAULT pg_catalog.pg_current_xact_id()::text NOT NULL,
	CONSTRAINT "temple_ceremony_revisions_ceremony_id_revision_pk" PRIMARY KEY("ceremony_id","revision"),
	CONSTRAINT "temple_ceremony_revisions_operation" UNIQUE("operation_id"),
	CONSTRAINT "temple_ceremony_revisions_operation_v7" CHECK (substring("temple_ceremony_revisions"."operation_id"::text from 15 for 1) = '7' and substring("temple_ceremony_revisions"."operation_id"::text from 20 for 1) in ('8','9','a','b')),
	CONSTRAINT "temple_ceremony_revisions_number" CHECK ("temple_ceremony_revisions"."revision" between 1 and 2147483647),
	CONSTRAINT "temple_ceremony_revisions_instant" CHECK ("temple_ceremony_revisions"."performance_instant_ms" between -62135596800000 and 253402300799999),
	CONSTRAINT "temple_ceremony_revisions_zone" CHECK (char_length("temple_ceremony_revisions"."time_zone") between 1 and 64),
	CONSTRAINT "temple_ceremony_revisions_request_hash" CHECK ("temple_ceremony_revisions"."request_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "temple_ceremony_revisions_content_hash" CHECK ("temple_ceremony_revisions"."content_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "temple_ceremony_revisions_payload_hash" CHECK ("temple_ceremony_revisions"."payload_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "temple_ceremony_revisions_xid" CHECK ("temple_ceremony_revisions"."created_xid" ~ '^[0-9]{1,20}$')
);
--> statement-breakpoint
ALTER TABLE "public"."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_temple_id_temple_officer_histories_temple_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temple_officer_histories"("temple_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_ritual_id_rituals_id_fk" FOREIGN KEY ("ritual_id") REFERENCES "public"."rituals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremony_consents" ADD CONSTRAINT "temple_ceremony_consents_temple_id_temple_officer_histories_temple_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temple_officer_histories"("temple_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremony_consents" ADD CONSTRAINT "temple_ceremony_consents_enrollment_fk" FOREIGN KEY ("membership_id","user_id","temple_id") REFERENCES "public"."temple_membership_periods"("membership_id","user_id","temple_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremony_lineage" ADD CONSTRAINT "temple_ceremony_lineage_payload_fk" FOREIGN KEY ("ceremony_id","revision") REFERENCES "public"."temple_ceremony_payloads"("ceremony_id","revision") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremony_payloads" ADD CONSTRAINT "temple_ceremony_payloads_revision_fk" FOREIGN KEY ("ceremony_id","revision") REFERENCES "public"."temple_ceremony_revisions"("ceremony_id","revision") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_ceremony_revisions" ADD CONSTRAINT "temple_ceremony_revisions_ceremony_id_temple_ceremonies_id_fk" FOREIGN KEY ("ceremony_id") REFERENCES "public"."temple_ceremonies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "temple_ceremonies_ritual_idx" ON "public"."temple_ceremonies" USING btree ("ritual_id");--> statement-breakpoint
CREATE INDEX "temple_ceremonies_temple_idx" ON "public"."temple_ceremonies" USING btree ("temple_id");--> statement-breakpoint
CREATE INDEX "temple_ceremony_lineage_member_idx" ON "public"."temple_ceremony_lineage" USING btree ("membership_id");
--> statement-breakpoint
-- Retirement owns no head/consent locks. An invoker helper is callable only from
-- the owning trigger context, never directly by the restricted runtime role.
CREATE FUNCTION public.retire_temple_ceremony_member(member_id uuid, scope_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $retire$
DECLARE target record;
BEGIN
  IF current_user <> (SELECT pg_catalog.pg_get_userbyid(relowner) FROM pg_catalog.pg_class WHERE oid = 'public.temple_ceremony_payloads'::regclass)
    OR pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Invalid ceremony retirement context' USING ERRCODE = 'MH001';
  END IF;
  PERFORM 1 FROM public.temple_officer_histories WHERE temple_id = scope_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  -- Separate post-lock statement gets a fresh snapshot, including a publication
  -- that committed while this transaction waited for the counter.
  FOR target IN
    SELECT p.ceremony_id,p.revision FROM public.temple_ceremony_payloads AS p
    JOIN public.temple_ceremonies AS h ON h.id=p.ceremony_id
    WHERE h.temple_id=scope_id AND p.source IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.temple_ceremony_lineage AS l WHERE l.ceremony_id=p.ceremony_id
        AND l.revision=p.revision AND l.membership_id=member_id)
    ORDER BY p.ceremony_id,p.revision FOR UPDATE OF p
  LOOP
    UPDATE public.temple_ceremony_payloads SET source=NULL
      WHERE ceremony_id=target.ceremony_id AND revision=target.revision AND source IS NOT NULL;
  END LOOP;
END
$retire$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_ceremony_consent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $consent$
BEGIN
  IF TG_RELID <> 'public.temple_ceremony_consents'::regclass OR TG_LEVEL <> 'ROW'
    OR TG_WHEN <> 'BEFORE' OR TG_OP NOT IN ('INSERT','UPDATE')
    OR pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Invalid ceremony consent context' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.revision <> 1 THEN
      RAISE EXCEPTION 'Consent starts at revision one' USING ERRCODE = 'MH001';
    END IF;
  ELSE
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    IF NEW.membership_id<>OLD.membership_id OR NEW.user_id<>OLD.user_id OR NEW.temple_id<>OLD.temple_id
      OR NEW.revision::bigint <> OLD.revision::bigint+1
      OR (NEW.allowed,NEW.notice_version) IS NOT DISTINCT FROM (OLD.allowed,OLD.notice_version) THEN
      RAISE EXCEPTION 'Consent requires its next state revision' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  IF TG_OP='INSERT' THEN
    PERFORM 1 FROM public.temple_membership_periods WHERE membership_id=NEW.membership_id
      AND user_id=NEW.user_id AND temple_id=NEW.temple_id AND left_at IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Consent needs open enrollment' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  PERFORM 1 FROM public.temple_officer_histories WHERE temple_id=NEW.temple_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Missing ceremony serialization counter' USING ERRCODE = 'MH001';
  END IF;
  -- No lock on the retained enrollment: KEY SHARE from the FK is compatible
  -- with departure's NO KEY UPDATE. Counter precedes this fresh eligibility read.
  IF TG_OP='INSERT' OR NEW.allowed THEN
    IF NOT EXISTS (SELECT 1 FROM public.temple_membership_periods AS p
      JOIN public.temple_memberships AS g ON g.id=p.membership_id AND g.user_id=p.user_id AND g.temple_id=p.temple_id
      WHERE p.membership_id=NEW.membership_id AND p.user_id=NEW.user_id AND p.temple_id=NEW.temple_id AND p.left_at IS NULL) THEN
      RAISE EXCEPTION 'Consent needs current enrollment' USING ERRCODE = 'MH001';
    END IF;
  END IF;
  IF NOT NEW.allowed THEN
    PERFORM public.retire_temple_ceremony_member(NEW.membership_id,NEW.temple_id);
  END IF;
  RETURN NEW;
END
$consent$;
--> statement-breakpoint
CREATE FUNCTION public.retire_departed_temple_ceremonies() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $departure$
BEGIN
  IF TG_RELID <> 'public.temple_membership_periods'::regclass OR TG_OP <> 'UPDATE'
    OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'AFTER' OR OLD.left_at IS NOT NULL OR NEW.left_at IS NULL
    OR NEW.membership_id<>OLD.membership_id OR NEW.temple_id<>OLD.temple_id OR NEW.user_id<>OLD.user_id
    OR pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Invalid ceremony departure context' USING ERRCODE = 'MH001';
  END IF;
  -- Do not touch consent rows: that would invert raw consent->counter ordering.
  -- A retained consent fact for a closed enrollment is never effective permission.
  PERFORM public.retire_temple_ceremony_member(NEW.membership_id,NEW.temple_id);
  RETURN NULL;
END
$departure$;
--> statement-breakpoint
CREATE FUNCTION public.refuse_temple_ceremony_erase() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $refuse$
BEGIN
  RAISE EXCEPTION 'Ceremony record is retained' USING ERRCODE = 'MH001';
END
$refuse$;
--> statement-breakpoint
-- One exact-table guard for metadata and payload writes. No parent row locks:
-- the services already hold ritual before head, and retirement never locks head.
CREATE FUNCTION public.guard_temple_ceremony_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $record$
DECLARE ceremony uuid; claimed boolean; original_xid text; expected_hash text;
BEGIN
  IF TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE'
    OR TG_RELID NOT IN ('public.temple_ceremonies'::regclass,'public.temple_ceremony_revisions'::regclass,
      'public.temple_ceremony_payloads'::regclass,'public.temple_ceremony_lineage'::regclass)
    OR TG_OP NOT IN ('INSERT','UPDATE','DELETE') THEN
    RAISE EXCEPTION 'Invalid ceremony record context' USING ERRCODE = 'MH001';
  END IF;
  IF TG_RELID='public.temple_ceremonies'::regclass THEN
    IF TG_OP='INSERT' THEN
      IF NEW.head_version<>1 OR NEW.latest_revision<>0 THEN
        RAISE EXCEPTION 'Ceremony starts unpublished' USING ERRCODE = 'MH001';
      END IF;
      RETURN NEW;
    ELSIF TG_OP='UPDATE' THEN
      IF NEW.id<>OLD.id OR NEW.temple_id<>OLD.temple_id OR NEW.ritual_id<>OLD.ritual_id
        OR NEW.create_request_hash<>OLD.create_request_hash OR NEW.head_version::bigint<>OLD.head_version::bigint+1
        OR NEW.latest_revision NOT IN (OLD.latest_revision,OLD.latest_revision::bigint+1) THEN
        RAISE EXCEPTION 'Invalid ceremony head transition' USING ERRCODE = 'MH001';
      END IF;
      IF NEW.latest_revision<>OLD.latest_revision AND NOT EXISTS (
        SELECT 1 FROM public.temple_ceremony_revisions WHERE ceremony_id=OLD.id AND revision=NEW.latest_revision
          AND created_xid=pg_catalog.pg_current_xact_id()::text) THEN
        RAISE EXCEPTION 'Publication needs its new revision' USING ERRCODE = 'MH001';
      END IF;
      RETURN NEW;
    END IF;
    ceremony:=OLD.id;
  ELSE
    IF TG_OP='DELETE' THEN ceremony:=OLD.ceremony_id; ELSE ceremony:=NEW.ceremony_id; END IF;
  END IF;
  SELECT r.purge_started_at IS NOT NULL INTO claimed FROM public.temple_ceremonies AS h
    JOIN public.rituals AS r ON r.id=h.ritual_id WHERE h.id=ceremony;
  IF TG_OP='DELETE' THEN
    IF TG_RELID='public.temple_ceremony_lineage'::regclass THEN
      IF EXISTS (SELECT 1 FROM public.temple_ceremony_payloads WHERE ceremony_id=OLD.ceremony_id
        AND revision=OLD.revision AND source IS NULL) THEN RETURN OLD; END IF;
    END IF;
    IF claimed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Ceremony deletion requires ritual purge' USING ERRCODE = 'MH001';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_RELID='public.temple_ceremony_revisions'::regclass THEN
    IF TG_OP<>'INSERT' OR NEW.created_xid<>pg_catalog.pg_current_xact_id()::text
      OR NOT EXISTS (SELECT 1 FROM public.temple_ceremonies WHERE id=NEW.ceremony_id
        AND latest_revision::bigint+1=NEW.revision) THEN
      RAISE EXCEPTION 'Ceremony revision is immutable' USING ERRCODE = 'MH001';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF TG_RELID<>'public.temple_ceremony_payloads'::regclass OR NEW.ceremony_id<>OLD.ceremony_id
      OR NEW.revision<>OLD.revision OR OLD.source IS NULL OR NEW.source IS NOT NULL THEN
      RAISE EXCEPTION 'Ceremony payload can only be retired' USING ERRCODE = 'MH001';
    END IF;
    RETURN NEW;
  END IF;
  SELECT created_xid,payload_sha256 INTO original_xid,expected_hash FROM public.temple_ceremony_revisions
    WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision;
  IF original_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()::text THEN
    RAISE EXCEPTION 'Ceremony values require their original transaction' USING ERRCODE = 'MH001';
  END IF;
  IF TG_RELID='public.temple_ceremony_payloads'::regclass THEN
    IF NEW.source IS NULL OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(NEW.source,'UTF8')),'hex')<>expected_hash THEN
      RAISE EXCEPTION 'Ceremony payload hash mismatch' USING ERRCODE = 'MH001';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.temple_ceremony_payloads WHERE ceremony_id=NEW.ceremony_id
    AND revision=NEW.revision AND source IS NOT NULL) THEN
    RAISE EXCEPTION 'Lineage needs live ceremony values' USING ERRCODE = 'MH001';
  END IF;
  RETURN NEW;
END
$record$;
--> statement-breakpoint
CREATE FUNCTION public.clear_retired_temple_ceremony_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $lineage$
BEGIN
  IF TG_RELID <> 'public.temple_ceremony_payloads'::regclass OR TG_OP<>'UPDATE'
    OR TG_LEVEL<>'ROW' OR TG_WHEN<>'AFTER' OR NEW.source IS NOT NULL OR OLD.source IS NULL THEN
    RAISE EXCEPTION 'Invalid ceremony lineage retirement' USING ERRCODE = 'MH001';
  END IF;
  DELETE FROM public.temple_ceremony_lineage WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision;
  RETURN NULL;
END
$lineage$;
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_consent_guard BEFORE INSERT OR UPDATE ON public.temple_ceremony_consents FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_consent();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_consent_no_delete BEFORE DELETE ON public.temple_ceremony_consents FOR EACH ROW EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_departure AFTER UPDATE OF left_at ON public.temple_membership_periods FOR EACH ROW WHEN (OLD.left_at IS NULL AND NEW.left_at IS NOT NULL) EXECUTE FUNCTION public.retire_departed_temple_ceremonies();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_head_guard BEFORE INSERT OR UPDATE OR DELETE ON public.temple_ceremonies FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_record();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON public.temple_ceremony_revisions FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_record();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_payload_guard BEFORE INSERT OR UPDATE OR DELETE ON public.temple_ceremony_payloads FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_record();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_lineage_guard BEFORE INSERT OR UPDATE OR DELETE ON public.temple_ceremony_lineage FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_record();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_payload_retired AFTER UPDATE OF source ON public.temple_ceremony_payloads FOR EACH ROW EXECUTE FUNCTION public.clear_retired_temple_ceremony_lineage();
--> statement-breakpoint
CREATE TRIGGER temple_ceremonies_no_truncate BEFORE TRUNCATE ON public.temple_ceremonies FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_consents_no_truncate BEFORE TRUNCATE ON public.temple_ceremony_consents FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_revisions_no_truncate BEFORE TRUNCATE ON public.temple_ceremony_revisions FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_payloads_no_truncate BEFORE TRUNCATE ON public.temple_ceremony_payloads FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_lineage_no_truncate BEFORE TRUNCATE ON public.temple_ceremony_lineage FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_ceremonies,public.temple_ceremony_consents,public.temple_ceremony_revisions,public.temple_ceremony_payloads,public.temple_ceremony_lineage FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.retire_temple_ceremony_member(uuid,uuid),public.guard_temple_ceremony_consent(),public.retire_departed_temple_ceremonies(),public.refuse_temple_ceremony_erase(),public.guard_temple_ceremony_record(),public.clear_retired_temple_ceremony_lineage() FROM PUBLIC;
