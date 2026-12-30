BEGIN;

DROP POLICY IF EXISTS "Users can create own bookings" ON public.ot_bookings;
DROP POLICY IF EXISTS "Users can cancel own pending bookings" ON public.ot_bookings;
DROP POLICY IF EXISTS "Users can create payments for own bookings" ON public.ot_payments;

REVOKE INSERT, UPDATE, DELETE ON public.ot_bookings, public.ot_payments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ot_bookings, public.ot_payments TO service_role;

-- Profile writes must not be able to grant admin access to payment routes.
CREATE FUNCTION public.protect_user_admin_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.role IS DISTINCT FROM 'customer' OR NEW.is_vendor IS DISTINCT FROM false OR NEW.branch_id IS NOT NULL THEN
            RAISE insufficient_privilege USING MESSAGE = 'Atribut admin profil hanya dapat diubah oleh server';
        END IF;
    ELSIF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_vendor IS DISTINCT FROM OLD.is_vendor
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
        RAISE insufficient_privilege USING MESSAGE = 'Atribut admin profil hanya dapat diubah oleh server';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER protect_user_admin_fields BEFORE INSERT OR UPDATE ON public.users
FOR EACH ROW WHEN (current_user IN ('anon', 'authenticated'))
EXECUTE FUNCTION public.protect_user_admin_fields();

CREATE FUNCTION public.cancel_pending_ot_booking(p_booking_id uuid, p_user_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    booking public.ot_bookings;
BEGIN
    SELECT * INTO booking FROM public.ot_bookings
    WHERE id = p_booking_id AND user_id = p_user_id FOR UPDATE;

    IF NOT FOUND OR booking.booking_status <> 'pending' OR booking.payment_status <> 'pending'
       OR EXISTS (SELECT 1 FROM public.ot_payments WHERE booking_id = p_booking_id
                  AND status IN ('pending', 'processing', 'completed')) THEN
        RETURN NULL;
    END IF;

    UPDATE public.ot_bookings
    SET booking_status = 'cancelled', cancelled_at = now(), updated_at = now(),
        cancelled_reason = COALESCE(NULLIF(p_reason, ''), 'Dibatalkan oleh user')
    WHERE id = p_booking_id RETURNING * INTO booking;
    RETURN to_jsonb(booking);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_pending_ot_booking(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_pending_ot_booking(uuid, uuid, text) TO service_role;

COMMIT;
