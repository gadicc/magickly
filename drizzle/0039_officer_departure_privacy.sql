-- Install with history capture in a single migration transaction.
-- 0035 rejects attempts to change a closed label. Run last among BEFORE
-- triggers so the only possible subsequent change is irreversible erasure.
CREATE FUNCTION public.retain_served_officer_labels() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $retain$
BEGIN
  IF TG_RELID <> 'public.temple_membership_periods'::regclass OR
     TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE' OR TG_OP NOT IN ('INSERT', 'UPDATE') THEN
    RAISE EXCEPTION 'Invalid label retention trigger' USING ERRCODE = 'MH001';
  END IF;

  -- Same grant -> period -> counter order as 0034. Take the counter
  -- before deciding, even when a correction affects only a past term.
  PERFORM 1 FROM public.temple_officer_histories
    WHERE temple_id = NEW.temple_id FOR UPDATE;

  -- Require positive overlap with this enrollment. Unknown imported entry
  -- dates put no lower bound on service. Never infer service from admin status.
  IF NOT EXISTS (
    SELECT 1 FROM public.temple_officer_appointments AS ap
    JOIN public.temple_officer_terms AS term
      ON term.id = ap.term_id AND term.temple_id = ap.temple_id
    WHERE ap.membership_id = NEW.membership_id AND ap.temple_id = NEW.temple_id
      AND ap.user_id = NEW.user_id AND ap.cancelled_at IS NULL
      AND ap.voided_at IS NULL AND term.voided_at IS NULL
      AND GREATEST(NEW.entered_at, term.starts_at, ap.starts_at)
        < LEAST(NEW.left_at, term.ends_at, ap.ends_at)
  ) THEN
    NEW.motto := NULL;
    NEW.departure_display_name := NULL;
  END IF;
  RETURN NEW;
END
$retain$;
--> statement-breakpoint
CREATE TRIGGER temple_membership_retain_officer_labels
BEFORE INSERT OR UPDATE ON public.temple_membership_periods
FOR EACH ROW WHEN (NEW.left_at IS NOT NULL AND
  (NEW.motto IS NOT NULL OR NEW.departure_display_name IS NOT NULL))
EXECUTE FUNCTION public.retain_served_officer_labels();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.retain_served_officer_labels() FROM PUBLIC;
--> statement-breakpoint
-- Re-evaluate the final facts of a correction, including changes to inherited
-- term bounds. An unchanged assignment passes 0035's immutability check and
-- runs the same retention filter. Never reopen a period or consult live names.
CREATE FUNCTION public.recheck_departed_officer_labels() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $recheck$
BEGIN
  IF TG_LEVEL <> 'ROW' OR TG_WHEN <> 'AFTER' OR TG_OP <> 'UPDATE' OR
     TG_RELID NOT IN ('public.temple_officer_terms'::regclass,
                      'public.temple_officer_appointments'::regclass) THEN
    RAISE EXCEPTION 'Invalid label correction trigger' USING ERRCODE = 'MH001';
  END IF;

  UPDATE public.temple_membership_periods AS period SET motto = period.motto
    WHERE period.temple_id = NEW.temple_id AND period.left_at IS NOT NULL
      AND (period.motto IS NOT NULL OR period.departure_display_name IS NOT NULL)
      AND period.membership_id IN (
        SELECT ap.membership_id FROM public.temple_officer_appointments AS ap
        WHERE ap.temple_id = NEW.temple_id AND
          ((TG_RELID = 'public.temple_officer_appointments'::regclass AND ap.id = NEW.id) OR
           (TG_RELID = 'public.temple_officer_terms'::regclass AND ap.term_id = NEW.id))
      );
  RETURN NULL;
END
$recheck$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.recheck_departed_officer_labels() FROM PUBLIC;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER temple_recheck_appointment_labels
AFTER UPDATE ON public.temple_officer_appointments DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW)
EXECUTE FUNCTION public.recheck_departed_officer_labels();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER temple_recheck_term_labels
AFTER UPDATE ON public.temple_officer_terms DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW)
EXECUTE FUNCTION public.recheck_departed_officer_labels();
--> statement-breakpoint
UPDATE public.temple_membership_periods SET motto = motto
WHERE left_at IS NOT NULL AND (motto IS NOT NULL OR departure_display_name IS NOT NULL);
--> statement-breakpoint
COMMENT ON COLUMN public.temple_membership_periods.departure_display_name IS
  'Frozen departure label for actual officers only. NULL for unrecorded or erased names. Never reconstruct from current profiles.';
