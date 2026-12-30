CREATE TABLE public."temple_ceremony_entered_lineage" (
	"ceremony_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"role" text NOT NULL,
	"role_key" text GENERATED ALWAYS AS (case when "role" ~ '^[A-Za-z][A-Za-z0-9]*$' then pg_catalog.encode(pg_catalog.sha256("role"::bytea), 'hex') else '' end) STORED NOT NULL,
	"entry_id" uuid NOT NULL,
	CONSTRAINT "temple_ceremony_entered_lineage_role_key_pk" PRIMARY KEY("ceremony_id","revision","role_key"),
	CONSTRAINT "temple_ceremony_entered_lineage_entry_v7" CHECK (substring("temple_ceremony_entered_lineage"."entry_id"::text from 15 for 1) = '7' and substring("temple_ceremony_entered_lineage"."entry_id"::text from 20 for 1) in ('8','9','a','b')),
	CONSTRAINT "temple_ceremony_entered_lineage_role" CHECK ("temple_ceremony_entered_lineage"."role" ~ '^[A-Za-z][A-Za-z0-9]*$')
);
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" DROP CONSTRAINT "temple_ceremonies_bindings";
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" ADD COLUMN "entered_forms" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE public."temple_ceremony_entered_lineage" ADD CONSTRAINT "temple_ceremony_entered_lineage_payload_fk" FOREIGN KEY ("ceremony_id","revision") REFERENCES "public"."temple_ceremony_payloads"("ceremony_id","revision") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "temple_ceremony_entered_lineage_entry_idx" ON public."temple_ceremony_entered_lineage" USING btree ("ceremony_id","entry_id");
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_entered_forms" CHECK (jsonb_typeof("temple_ceremonies"."entered_forms") = 'object' and jsonb_array_length(jsonb_path_query_array("temple_ceremonies"."entered_forms", '$.*')) <= 64 and octet_length("temple_ceremonies"."entered_forms"::text) <= 1048576);
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_privacy_capacity" CHECK ("temple_ceremonies"."head_version"::bigint + jsonb_array_length(jsonb_path_query_array("temple_ceremonies"."entered_forms", '$.*'))::bigint <= 2147483647);
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_entered_correspondence" CHECK (case when jsonb_typeof("temple_ceremonies"."entered_forms") = 'object' then jsonb_path_query_array("temple_ceremonies"."bindings", '$[*] ? (@.kind=="entered").entryId') @> jsonb_path_query_array("temple_ceremonies"."entered_forms", '$.keyvalue().key') and jsonb_path_query_array("temple_ceremonies"."entered_forms", '$.keyvalue().key') @> jsonb_path_query_array("temple_ceremonies"."bindings", '$[*] ? (@.kind=="entered").entryId') else false end);
--> statement-breakpoint
ALTER TABLE public."temple_ceremonies" ADD CONSTRAINT "temple_ceremonies_bindings" CHECK (jsonb_typeof("temple_ceremonies"."bindings") = 'array' and jsonb_array_length("temple_ceremonies"."bindings") <= 64 and octet_length("temple_ceremonies"."bindings"::text) <= 8388608);
--> statement-breakpoint
-- Offline suffix: head ALTERs above precede the existing lineage rewrite.
ALTER TABLE public."temple_ceremony_lineage"
  ADD COLUMN "role_key" text GENERATED ALWAYS AS (case when "role" ~ '^[A-Za-z][A-Za-z0-9]*$' then pg_catalog.encode(pg_catalog.sha256("role"::bytea), 'hex') else '' end) STORED NOT NULL,
  DROP CONSTRAINT "temple_ceremony_lineage_ceremony_id_revision_role_pk",
  ADD CONSTRAINT "temple_ceremony_lineage_role_key_pk" PRIMARY KEY("ceremony_id","revision","role_key");
--> statement-breakpoint
REVOKE ALL ON public.temple_ceremony_entered_lineage FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_ceremony_entered_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $entered$
DECLARE original_xid text; claimed boolean;
BEGIN
  IF TG_LEVEL<>'ROW' OR TG_WHEN<>'BEFORE'
    OR TG_RELID<>'public.temple_ceremony_entered_lineage'::regclass
    OR TG_OP NOT IN ('INSERT','UPDATE','DELETE') THEN
    RAISE EXCEPTION 'Invalid entered lineage context' USING ERRCODE='MH001';
  END IF;
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION 'Entered lineage is immutable' USING ERRCODE='MH001';
  END IF;
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.temple_ceremony_payloads
      WHERE ceremony_id=OLD.ceremony_id AND revision=OLD.revision AND source IS NULL) THEN
      RETURN OLD;
    END IF;
    SELECT r.purge_started_at IS NOT NULL INTO claimed
      FROM public.temple_ceremonies AS h JOIN public.rituals AS r ON r.id=h.ritual_id
      WHERE h.id=OLD.ceremony_id;
    IF claimed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Entered lineage deletion requires retirement' USING ERRCODE='MH001';
    END IF;
    RETURN OLD;
  END IF;
  SELECT r.created_xid INTO original_xid FROM public.temple_ceremony_revisions AS r
    JOIN public.temple_ceremony_payloads AS p ON p.ceremony_id=r.ceremony_id AND p.revision=r.revision
    WHERE r.ceremony_id=NEW.ceremony_id AND r.revision=NEW.revision AND p.source IS NOT NULL;
  IF original_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()::text THEN
    RAISE EXCEPTION 'Entered lineage needs its original live publication' USING ERRCODE='MH001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.temple_ceremony_lineage
    WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision AND role=NEW.role) THEN
    RAISE EXCEPTION 'Ceremony role has one value source' USING ERRCODE='MH001';
  END IF;
  RETURN NEW;
END
$entered$;
--> statement-breakpoint
CREATE FUNCTION public.guard_temple_ceremony_member_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $source$
BEGIN
  IF TG_LEVEL<>'ROW' OR TG_WHEN<>'BEFORE' OR TG_OP<>'INSERT'
    OR TG_RELID<>'public.temple_ceremony_lineage'::regclass THEN
    RAISE EXCEPTION 'Invalid ceremony source context' USING ERRCODE='MH001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.temple_ceremony_entered_lineage
    WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision AND role=NEW.role) THEN
    RAISE EXCEPTION 'Ceremony role has one value source' USING ERRCODE='MH001';
  END IF;
  RETURN NEW;
END
$source$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.clear_retired_temple_ceremony_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $lineage$
BEGIN
  IF TG_RELID<>'public.temple_ceremony_payloads'::regclass OR TG_OP<>'UPDATE'
    OR TG_LEVEL<>'ROW' OR TG_WHEN<>'AFTER' OR NEW.source IS NOT NULL OR OLD.source IS NULL THEN
    RAISE EXCEPTION 'Invalid ceremony lineage retirement' USING ERRCODE='MH001';
  END IF;
  DELETE FROM public.temple_ceremony_lineage WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision;
  DELETE FROM public.temple_ceremony_entered_lineage WHERE ceremony_id=NEW.ceremony_id AND revision=NEW.revision;
  RETURN NULL;
END
$lineage$;
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_entered_lineage_guard BEFORE INSERT OR UPDATE OR DELETE
ON public.temple_ceremony_entered_lineage FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_entered_lineage();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_member_source_guard BEFORE INSERT
ON public.temple_ceremony_lineage FOR EACH ROW EXECUTE FUNCTION public.guard_temple_ceremony_member_source();
--> statement-breakpoint
CREATE TRIGGER temple_ceremony_entered_lineage_no_truncate BEFORE TRUNCATE
ON public.temple_ceremony_entered_lineage FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_ceremony_erase();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_ceremony_entered_lineage() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_temple_ceremony_member_source() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.clear_retired_temple_ceremony_lineage() FROM PUBLIC;
