BEGIN;

DROP TRIGGER IF EXISTS trigger_update_ot_booking_payment_status ON public.ot_payments;

CREATE FUNCTION public.reserve_ot_payment(
    p_booking_id uuid, p_user_id uuid, p_scheme text, p_order_id text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    booking public.ot_bookings;
    payment public.ot_payments;
    paid_amount numeric;
    balance numeric;
    charge numeric;
BEGIN
    IF p_scheme IS NULL OR p_scheme NOT IN ('dp', 'lunas') THEN
        RAISE EXCEPTION USING ERRCODE = 'PT400', MESSAGE = 'Skema pembayaran tidak valid';
    END IF;

    SELECT * INTO booking FROM public.ot_bookings WHERE id = p_booking_id FOR UPDATE;
    IF NOT FOUND OR booking.user_id IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION USING ERRCODE = 'PT404', MESSAGE = 'Booking tidak ditemukan';
    END IF;
    IF booking.booking_status NOT IN ('pending', 'confirmed') OR
       (booking.booking_status = 'pending' AND booking.expires_at <= now()) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Booking ini tidak dapat dibayar';
    END IF;

    SELECT COALESCE(sum(amount), 0) INTO paid_amount FROM public.ot_payments
    WHERE booking_id = booking.id AND status = 'completed';
    balance := round(booking.total_price) - paid_amount;

    IF balance <= 0 THEN
        IF round(booking.total_price) = 0 AND booking.payment_status = 'pending' THEN
            UPDATE public.ot_bookings SET payment_status = 'paid', booking_status = 'confirmed',
                confirmed_at = COALESCE(confirmed_at, now()), updated_at = now() WHERE id = booking.id;
            RETURN jsonb_build_object('kind', 'free');
        END IF;
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Booking ini sudah lunas';
    END IF;

    SELECT * INTO payment FROM public.ot_payments
    WHERE booking_id = booking.id AND status IN ('pending', 'processing')
    ORDER BY created_at DESC LIMIT 1;
    IF FOUND THEN
        IF payment.metadata->>'scheme' = p_scheme AND payment.gateway_response->>'token' IS NOT NULL THEN
            RETURN jsonb_build_object('kind', 'existing', 'payment', to_jsonb(payment));
        END IF;
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'Booking ini masih memiliki transaksi yang sedang diproses';
    END IF;

    IF p_scheme = 'dp' AND paid_amount > 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'DP sudah dibayar. Pilih pelunasan';
    END IF;
    charge := CASE WHEN p_scheme = 'dp' THEN LEAST(balance, round(booking.total_price * 0.5)) ELSE balance END;

    INSERT INTO public.ot_payments (booking_id, amount, net_amount, payment_method, payment_provider, transaction_id, metadata)
    VALUES (booking.id, charge, charge, 'midtrans', 'midtrans', p_order_id, jsonb_build_object('scheme', p_scheme))
    RETURNING * INTO payment;

    RETURN jsonb_build_object('kind', 'created', 'payment', to_jsonb(payment));
END;
$$;

CREATE FUNCTION public.apply_ot_payment_event(p_order_id text, p_status text, p_amount numeric, p_payment_type text)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    booking public.ot_bookings;
    payment public.ot_payments;
    payment_booking_id uuid;
    paid_amount numeric;
    next_booking_status text;
    next_payment_status text;
BEGIN
    IF p_status IS NULL OR p_status NOT IN ('pending', 'completed', 'failed', 'refunded') THEN
        RAISE EXCEPTION 'Status pembayaran Open Trip tidak valid';
    END IF;

    SELECT booking_id INTO payment_booking_id FROM public.ot_payments WHERE transaction_id = p_order_id;
    IF NOT FOUND THEN RETURN false; END IF;

    SELECT * INTO STRICT booking FROM public.ot_bookings WHERE id = payment_booking_id FOR UPDATE;
    SELECT * INTO STRICT payment FROM public.ot_payments WHERE transaction_id = p_order_id FOR UPDATE;
    IF p_amount IS DISTINCT FROM payment.amount THEN
        RAISE EXCEPTION 'Nominal notifikasi pembayaran Open Trip tidak cocok';
    END IF;

    IF payment.status = p_status OR payment.status = 'refunded' OR
       (payment.status = 'completed' AND p_status <> 'refunded') OR
       (payment.status IN ('failed', 'expired', 'cancelled') AND p_status = 'pending') THEN
        RETURN true;
    END IF;

    UPDATE public.ot_payments SET status = p_status, updated_at = now(),
        completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE completed_at END,
        failed_at = CASE WHEN p_status = 'failed' THEN now() ELSE failed_at END,
        refunded_at = CASE WHEN p_status = 'refunded' THEN now() ELSE refunded_at END,
        metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('midtrans_payment_type', p_payment_type))
    WHERE id = payment.id;

    IF p_status NOT IN ('completed', 'refunded') THEN RETURN true; END IF;

    SELECT COALESCE(sum(amount), 0) INTO paid_amount FROM public.ot_payments
    WHERE booking_id = booking.id AND status = 'completed';

    next_booking_status := booking.booking_status;
    IF paid_amount >= round(booking.total_price) THEN
        next_payment_status := 'paid';
    ELSIF paid_amount > 0 THEN
        next_payment_status := 'partial';
    ELSE
        next_payment_status := 'refunded';
        next_booking_status := 'refunded';
    END IF;

    IF p_status = 'completed' AND booking.booking_status = 'pending' THEN
        IF booking.expires_at <= now() THEN
            PERFORM 1 FROM public.ot_trips WHERE id = booking.trip_id FOR UPDATE;
            IF public.count_available_slots(booking.trip_id) < booking.total_participants THEN
                -- Preserve the settled money for reconciliation without reopening an unavailable seat.
                next_booking_status := 'expired';
            ELSE
                next_booking_status := 'confirmed';
            END IF;
        ELSE
            next_booking_status := 'confirmed';
        END IF;
    END IF;

    UPDATE public.ot_bookings SET payment_status = next_payment_status, booking_status = next_booking_status,
        confirmed_at = CASE WHEN next_booking_status = 'confirmed' THEN COALESCE(confirmed_at, now()) ELSE confirmed_at END,
        updated_at = now()
    WHERE id = booking.id;
    RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_ot_payment(uuid, uuid, text, text),
    public.apply_ot_payment_event(text, text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ot_payment(uuid, uuid, text, text),
    public.apply_ot_payment_event(text, text, numeric, text) TO service_role;

COMMIT;
