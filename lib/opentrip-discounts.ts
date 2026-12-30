import type { Database } from '@/types/supabase'

export type OpenTripDiscountRow = Database['public']['Tables']['discounts']['Row']

export function isOpenTripDiscount(coupon: OpenTripDiscountRow, now = Date.now()) {
  return coupon.is_active &&
    (coupon.voucher_type === 'all' || coupon.voucher_type === 'opentrip') &&
    coupon.applies_to === 'all' &&
    (!coupon.start_date || new Date(coupon.start_date).getTime() <= now) &&
    (!coupon.end_date || new Date(coupon.end_date).getTime() >= now) &&
    (coupon.usage_limit === null || coupon.usage_count < coupon.usage_limit)
}

export function calculateOpenTripDiscount(
  subtotal: number,
  type: string,
  value: number,
  maxDiscount: number | null,
) {
  const discount = type === 'percentage' ? Math.round(subtotal * value / 100) : value
  return Math.max(0, Math.min(discount, maxDiscount ?? subtotal, subtotal))
}
