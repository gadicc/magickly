ALTER TABLE "public"."temple_officer_histories" ADD COLUMN "context_withdrawal_generation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "public"."temple_officer_histories" ADD CONSTRAINT "temple_officer_histories_withdrawal_safe" CHECK ("temple_officer_histories"."context_withdrawal_generation" between 0 and 2147483647);
--> statement-breakpoint
-- Copy retirement is independent of immutable officer facts. Preserve the old
-- event-backed revision path and allow only one monotonic withdrawal step.
CREATE OR REPLACE FUNCTION public.guard_temple_officer_counter() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $counter$
BEGIN
  IF TG_RELID <> 'public.temple_officer_histories'::regclass OR
     TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' THEN
    RAISE EXCEPTION 'Invalid officer counter trigger' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision <> 0 OR NEW.context_withdrawal_generation <> 0 THEN
      RAISE EXCEPTION 'Officer counters start at zero' USING ERRCODE = 'MH001';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
    IF NEW.context_withdrawal_generation IS DISTINCT FROM OLD.context_withdrawal_generation THEN
      IF NEW.context_withdrawal_generation::bigint <> OLD.context_withdrawal_generation::bigint + 1
        OR (pg_catalog.to_jsonb(NEW) - 'context_withdrawal_generation') IS DISTINCT FROM
           (pg_catalog.to_jsonb(OLD) - 'context_withdrawal_generation') THEN
        RAISE EXCEPTION 'Context withdrawal requires its next generation only' USING ERRCODE = 'MH001';
      END IF;
    ELSIF NEW.temple_id <> OLD.temple_id OR NEW.revision <> OLD.revision + 1 OR NOT EXISTS (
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
REVOKE ALL ON FUNCTION public.guard_temple_officer_counter() FROM PUBLIC;
--> statement-breakpoint
COMMENT ON COLUMN public.temple_officer_histories.context_withdrawal_generation IS
  'Monotonic superseded-copy retirement boundary; never changes officer facts or grants access.';
