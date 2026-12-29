ALTER TABLE "public"."temple_membership_periods" ADD COLUMN "departure_display_name" text;--> statement-breakpoint
ALTER TABLE "public"."temple_membership_periods" ADD CONSTRAINT "temple_membership_periods_departure_label_closed" CHECK ("temple_membership_periods"."departure_display_name" is null or "temple_membership_periods"."left_at" is not null);
--> statement-breakpoint
DO $departure_encoding$
BEGIN
  IF pg_catalog.current_setting('server_encoding') <> 'UTF8' THEN
    RAISE EXCEPTION 'Departure labels require UTF8' USING ERRCODE = 'MH001';
  END IF;
END
$departure_encoding$;
--> statement-breakpoint
-- Capture only future departures. Existing NULLs mean no historical name was
-- recorded; never reconstruct them from a person's current profile.
CREATE FUNCTION public.capture_temple_departure_label() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $capture$
DECLARE
  -- ECMAScript String.trim whitespace, independent of database locale. Store
  -- only the resolved visible label, not both profile and account names.
  trim_chars constant text := pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(11) || pg_catalog.chr(12) || pg_catalog.chr(13) || pg_catalog.chr(32) || pg_catalog.chr(160) || pg_catalog.chr(5760) || pg_catalog.chr(8192) || pg_catalog.chr(8193) || pg_catalog.chr(8194) || pg_catalog.chr(8195) || pg_catalog.chr(8196) || pg_catalog.chr(8197) || pg_catalog.chr(8198) || pg_catalog.chr(8199) || pg_catalog.chr(8200) || pg_catalog.chr(8201) || pg_catalog.chr(8202) || pg_catalog.chr(8232) || pg_catalog.chr(8233) || pg_catalog.chr(8239) || pg_catalog.chr(8287) || pg_catalog.chr(12288) || pg_catalog.chr(65279);
  captured_name text;
BEGIN
  IF TG_RELID <> 'public.temple_membership_periods'::regclass
     OR TG_LEVEL <> 'ROW' OR TG_WHEN <> 'BEFORE'
     OR TG_OP NOT IN ('INSERT', 'UPDATE') THEN
    RAISE EXCEPTION 'Invalid departure label capture' USING ERRCODE = 'MH001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.departure_display_name IS NOT NULL THEN
      RAISE EXCEPTION 'Departure label must be captured' USING ERRCODE = 'MH001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.departure_display_name IS DISTINCT FROM OLD.departure_display_name THEN
    RAISE EXCEPTION 'Departure label is immutable' USING ERRCODE = 'MH001';
  END IF;
  IF OLD.left_at IS NOT NULL THEN
    IF NEW.left_at IS NULL OR NEW.motto IS DISTINCT FROM OLD.motto THEN
      RAISE EXCEPTION 'Departed enrollment label is immutable' USING ERRCODE = 'MH001';
    END IF;
  ELSIF NEW.left_at IS NOT NULL THEN
    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.display_name, trim_chars), ''),
                    pg_catalog.btrim(u.name, trim_chars), '')
    INTO captured_name
    FROM public.auth_user AS u
    LEFT JOIN public.user_profile AS p ON p.user_id = u.id
    WHERE u.id = NEW.user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Missing departure identity' USING ERRCODE = 'MH001';
    END IF;
    NEW.departure_display_name := captured_name;
  END IF;
  RETURN NEW;
END
$capture$;
--> statement-breakpoint
CREATE TRIGGER temple_membership_departure_label
BEFORE INSERT OR UPDATE ON public.temple_membership_periods
FOR EACH ROW EXECUTE FUNCTION public.capture_temple_departure_label();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.capture_temple_departure_label() FROM PUBLIC;
--> statement-breakpoint
COMMENT ON COLUMN public.temple_membership_periods.departure_display_name IS
  'Visible profile/auth name frozen at future membership departure. NULL is unknown for older departures; never backfill from live names. Empty string is a captured blank label.';
