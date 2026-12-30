BEGIN;

ALTER TABLE public.ot_bookings
    ADD COLUMN discount_id uuid REFERENCES public.discounts(id) ON DELETE SET NULL;

CREATE INDEX idx_ot_bookings_discount_id ON public.ot_bookings(discount_id)
    WHERE discount_id IS NOT NULL;

CREATE FUNCTION public.record_ot_discount_usage()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    -- The update locks the discount row and commits with the booking.
    UPDATE public.discounts d
    SET usage_count = d.usage_count + 1
    WHERE d.id = NEW.discount_id
      AND d.is_active
      AND d.voucher_type IN ('all', 'opentrip')
      AND d.applies_to = 'all'
      AND (d.start_date IS NULL OR d.start_date <= now())
      AND (d.end_date IS NULL OR d.end_date >= now())
      AND (d.usage_limit IS NULL OR d.usage_count < d.usage_limit)
      AND NEW.subtotal_price >= COALESCE(d.min_purchase, 0)
      AND NEW.discount_amount = GREATEST(0, LEAST(
          CASE WHEN d.discount_type = 'percentage'
               THEN round(NEW.subtotal_price * d.discount_value / 100)
               ELSE d.discount_value
          END,
          COALESCE(d.max_discount, NEW.subtotal_price),
          NEW.subtotal_price
      ));

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409',
            MESSAGE = 'Kupon sudah habis atau ketentuannya berubah. Pilih ulang kupon.';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_ot_discount_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ot_discount_usage() TO service_role;

CREATE TRIGGER record_ot_discount_usage AFTER INSERT ON public.ot_bookings
FOR EACH ROW WHEN (NEW.discount_id IS NOT NULL)
EXECUTE FUNCTION public.record_ot_discount_usage();

COMMIT;
