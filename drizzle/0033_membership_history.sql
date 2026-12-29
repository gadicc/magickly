CREATE TABLE "public"."temple_membership_periods" (
	"membership_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"temple_id" uuid NOT NULL,
	"entered_at" timestamp with time zone,
	"left_at" timestamp with time zone,
	"recorded_at" timestamp with time zone NOT NULL,
	"grade" integer NOT NULL,
	"admin" boolean NOT NULL,
	"motto" text,
	"added_at" timestamp with time zone NOT NULL,
	"member_since" timestamp with time zone,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	"legacy_sync_updated_at_milliseconds" bigint,
	CONSTRAINT "temple_membership_periods_id_v7" CHECK (substring("temple_membership_periods"."membership_id"::text from 15 for 1) = '7' and substring("temple_membership_periods"."membership_id"::text from 20 for 1) in ('8', '9', 'a', 'b')),
	CONSTRAINT "temple_membership_periods_grade_nonnegative" CHECK ("temple_membership_periods"."grade" >= 0),
	CONSTRAINT "temple_membership_periods_dates" CHECK (pg_catalog.isfinite("temple_membership_periods"."recorded_at")
        and ("temple_membership_periods"."entered_at" is null or (pg_catalog.isfinite("temple_membership_periods"."entered_at") and "temple_membership_periods"."entered_at" <= "temple_membership_periods"."recorded_at"))
        and ("temple_membership_periods"."left_at" is null or (pg_catalog.isfinite("temple_membership_periods"."left_at") and "temple_membership_periods"."recorded_at" <= "temple_membership_periods"."left_at")))
);
--> statement-breakpoint
ALTER TABLE "public"."temple_membership_periods" ADD CONSTRAINT "temple_membership_periods_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."temple_membership_periods" ADD CONSTRAINT "temple_membership_periods_temple_id_temples_id_fk" FOREIGN KEY ("temple_id") REFERENCES "public"."temples"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "temple_membership_periods_open_unique" ON "public"."temple_membership_periods" USING btree ("user_id","temple_id") WHERE "temple_membership_periods"."left_at" is null;--> statement-breakpoint
CREATE INDEX "temple_membership_periods_temple_idx" ON "public"."temple_membership_periods" USING btree ("temple_id","left_at");--> statement-breakpoint
CREATE INDEX "temple_membership_periods_user_idx" ON "public"."temple_membership_periods" USING btree ("user_id");
--> statement-breakpoint
-- Generated parent/FK DDL comes first: preserve the existing parent-before-grant
-- lock order. Capture and backfill share this write-conflicting lock/transaction.
LOCK TABLE public.temple_memberships IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DO $history_isolation$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Membership history requires read committed migration'
      USING ERRCODE = 'MH001';
  END IF;
END
$history_isolation$;
--> statement-breakpoint
CREATE FUNCTION public.capture_temple_membership_period() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $capture$
DECLARE
  member_row public.temple_memberships%ROWTYPE;
  observed_at timestamptz;
  changed_rows bigint;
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
      AND period.temple_id = member_row.temple_id AND period.left_at IS NULL;
    GET DIAGNOSTICS changed_rows = ROW_COUNT;
    IF changed_rows <> 1 THEN
      RAISE EXCEPTION 'Membership history is inconsistent' USING ERRCODE = 'MH001';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid membership history operation' USING ERRCODE = 'MH001';
  END IF;
  RETURN NULL;
END
$capture$;
--> statement-breakpoint
CREATE FUNCTION public.refuse_temple_membership_truncate() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $refuse$
BEGIN
  RAISE EXCEPTION 'Membership history cannot be truncated' USING ERRCODE = 'MH001';
END
$refuse$;
--> statement-breakpoint
CREATE TRIGGER temple_membership_period_capture
AFTER INSERT OR UPDATE OR DELETE ON public.temple_memberships
FOR EACH ROW EXECUTE FUNCTION public.capture_temple_membership_period();
--> statement-breakpoint
CREATE TRIGGER temple_membership_grants_no_truncate
BEFORE TRUNCATE ON public.temple_memberships
FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_membership_truncate();
--> statement-breakpoint
CREATE TRIGGER temple_membership_periods_no_truncate
BEFORE TRUNCATE ON public.temple_membership_periods
FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_temple_membership_truncate();
--> statement-breakpoint
-- Existing declared dates stay metadata. None prove actual entry. One sampled
-- observation time avoids inventing a separate date for each preexisting row.
WITH observation AS MATERIALIZED (
  SELECT pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()) AS at
)
INSERT INTO public.temple_membership_periods (
  membership_id, user_id, temple_id, entered_at, left_at, recorded_at,
  grade, admin, motto, added_at, member_since, created_at, updated_at,
  legacy_sync_updated_at_milliseconds
)
SELECT member.id, member.user_id, member.temple_id, NULL, NULL, observation.at,
  member.grade, member.admin, member.motto, member.added_at, member.member_since,
  member.created_at, member.updated_at, member.legacy_sync_updated_at_milliseconds
FROM public.temple_memberships AS member CROSS JOIN observation;
--> statement-breakpoint
DO $history_backfill$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.temple_memberships) <>
     (SELECT pg_catalog.count(*) FROM public.temple_membership_periods WHERE left_at IS NULL) THEN
    RAISE EXCEPTION 'Membership history backfill is inconsistent' USING ERRCODE = 'MH001';
  END IF;
END
$history_backfill$;
--> statement-breakpoint
REVOKE ALL ON TABLE public.temple_membership_periods FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.capture_temple_membership_period() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.refuse_temple_membership_truncate() FROM PUBLIC;
--> statement-breakpoint
COMMENT ON TABLE public.temple_membership_periods IS
  'Retained enrollment facts and last-known grant metadata; never authorizes access. Legacy import completes on the reviewed frozen prefix before capture is installed.';
--> statement-breakpoint
COMMENT ON COLUMN public.temple_membership_periods.entered_at IS
  'NULL for preexisting enrollments with unknown actual entry; new joins use per-row trigger-execution wall clock, not declared member_since.';
--> statement-breakpoint
COMMENT ON COLUMN public.temple_membership_periods.left_at IS
  'Actual departure observation, clamped to recorded/known entry after a clock reversal; not scheduled expiry. NULL is not an authorization grant.';
