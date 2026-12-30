BEGIN;

-- These existing functions reference Open Trip tables without a schema qualifier.
ALTER FUNCTION public.count_available_slots(uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_ot_trip_participant_count() SET search_path TO public, pg_temp;
ALTER FUNCTION public.generate_ot_booking_code() SET search_path TO public, pg_temp;

-- The server must count every booking, regardless of the current customer's RLS visibility.
REVOKE EXECUTE ON FUNCTION public.count_available_slots(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.count_available_slots(uuid) TO service_role;

CREATE FUNCTION public.check_ot_booking_capacity()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    trip_status text;
BEGIN
    SELECT status INTO trip_status FROM public.ot_trips WHERE id = NEW.trip_id FOR UPDATE;
    IF trip_status IS DISTINCT FROM 'published' THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Trip tidak tersedia untuk booking';
    END IF;

    IF NEW.total_participants > public.count_available_slots(NEW.trip_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Kuota trip tidak mencukupi';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER check_ot_booking_capacity BEFORE INSERT ON public.ot_bookings
FOR EACH ROW EXECUTE FUNCTION public.check_ot_booking_capacity();

COMMIT;
