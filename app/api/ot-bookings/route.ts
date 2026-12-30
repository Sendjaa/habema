import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabaseServer'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { calculateOpenTripDiscount, isOpenTripDiscount } from '@/lib/opentrip-discounts'
import type { OtBooking, PaginatedResponse } from '@/lib/opentrip-types'

export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient()
    const searchParams = request.nextUrl.searchParams

    // Check auth
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
    }

    // Parse filters
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 10)))
    const status = searchParams.get('status') || undefined
    const from = (page - 1) * limit
    const to = from + limit - 1

    let query = (supabase as any)
      .from('ot_bookings')
      .select(`
        *,
        trip:ot_trips(id, title, slug, featured_image, final_price, departure_date, return_date, destination),
        payments:ot_payments(amount, status, scheme:metadata->>scheme)
      `, { count: 'exact' })
      .eq('user_id', user.id)
      .range(from, to)
      .order('created_at', { ascending: false })

    if (status) {
      query = query.eq('booking_status', status)
    }

    const { data, error, count } = await query

    if (error) throw new Error(error.message)

    return NextResponse.json<PaginatedResponse<OtBooking>>({
      data: (data || []) as OtBooking[],
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    })
  } catch (error) {
    console.error('Error fetching bookings:', error)
    return NextResponse.json(
      { success: false, error: 'Gagal memuat data booking' },
      { status: 500 }
    )
  }
}

// POST - Create new booking
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient()

    // Check auth
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const {
      trip_id,
      total_participants,
      adult_count,
      child_count,
      infant_count,
      special_requests,
      participant_details,
      contact_person_name,
      contact_person_email,
      contact_person_phone,
      meeting_point_id,
      rental_addon_ids,
      coupon_code,
    } = body

    // Validation
    if (!trip_id || !Number.isSafeInteger(total_participants) || total_participants <= 0) {
      return NextResponse.json(
        { success: false, error: 'Trip ID dan jumlah peserta wajib diisi' },
        { status: 400 }
      )
    }

    // Get trip details
    const { data: trip, error: tripError } = await (supabase as any)
      .from('ot_trips')
      .select('id, final_price, max_participants, current_participants, status, min_participants, title, departure_date')
      .eq('id', trip_id)
      .single()

    if (tripError || !trip) {
      return NextResponse.json(
        { success: false, error: 'Trip tidak ditemukan' },
        { status: 404 }
      )
    }

    if (trip.status !== 'published') {
      return NextResponse.json(
        { success: false, error: 'Trip tidak tersedia untuk booking' },
        { status: 400 }
      )
    }

    if (total_participants < (trip.min_participants || 1)) {
      return NextResponse.json(
        { success: false, error: `Minimal peserta: ${trip.min_participants || 1}` },
        { status: 400 }
      )
    }

    // Use DB function to count available slots (includes pending slot locks)
    const { data: availableSlots, error: slotsError } = await (supabaseAdmin as any)
      .rpc('count_available_slots', { p_trip_id: trip.id })
    if (slotsError || !Number.isInteger(availableSlots)) {
      throw new Error(slotsError?.message || 'Respons kuota trip tidak valid')
    }

    if (total_participants > availableSlots) {
      return NextResponse.json(
        { success: false, error: `Hanya tersisa ${availableSlots} slot. Hubungi CS jika butuh bantuan.` },
        { status: 400 }
      )
    }

    // Meeting point price adjustment
    let meetingPointAdjustment = 0
    if (meeting_point_id) {
      const { data: mp } = await (supabase as any)
        .from('ot_meeting_points')
        .select('price_adjustment')
        .eq('id', meeting_point_id)
        .eq('trip_id', trip.id)
        .eq('is_active', true)
        .maybeSingle()
      if (!mp) {
        return NextResponse.json({ success: false, error: 'Titik kumpul tidak tersedia untuk trip ini' }, { status: 400 })
      }
      meetingPointAdjustment = Number(mp.price_adjustment)
    }

    // Rental add-ons total
    let rentalAddonsPayload: any[] = []
    let addonsTotal = 0
    if (Array.isArray(rental_addon_ids) && rental_addon_ids.length > 0) {
      const addonIds = [...new Set(rental_addon_ids)]
      const { data: addons, error: addonError } = await (supabase as any)
        .from('ot_rental_addons')
        .select('id, equipment_id, quantity, price_per_unit')
        .eq('trip_id', trip.id)
        .eq('is_active', true)
        .in('id', addonIds)
      if (addonError) throw addonError
      if (addons?.length !== addonIds.length) {
        return NextResponse.json({ success: false, error: 'Add-on tidak tersedia untuk trip ini' }, { status: 400 })
      }
      rentalAddonsPayload = addons
        .map((a: any) => ({
          addon_id: a.id,
          equipment_id: a.equipment_id,
          quantity: a.quantity,
          price: a.price_per_unit,
        }))
      addonsTotal = rentalAddonsPayload.reduce((sum: number, a: any) => sum + a.price * a.quantity, 0)
    }

    // Calculate pricing
    const basePrice = Number(trip.final_price) + meetingPointAdjustment
    const subtotal_price = basePrice * total_participants + addonsTotal
    const tax_amount = 0 // Can be calculated based on tax rules
    let discount_amount = 0
    let discountId: string | undefined

    const normalizedCode = typeof coupon_code === 'string' ? coupon_code.trim() : ''
    if (normalizedCode) {
      const { data: coupon, error: couponError } = await supabase
        .from('discounts')
        .select('*')
        .eq('code', normalizedCode)
        .eq('is_active', true)
        .maybeSingle()

      if (couponError) throw new Error(couponError.message)
      if (!coupon || !isOpenTripDiscount(coupon) || subtotal_price < Number(coupon.min_purchase ?? 0)) {
        return NextResponse.json(
          { success: false, error: 'Kupon tidak valid atau tidak memenuhi syarat transaksi' },
          { status: 400 }
        )
      }

      discount_amount = calculateOpenTripDiscount(
        subtotal_price,
        coupon.discount_type,
        Number(coupon.discount_value),
        coupon.max_discount === null ? null : Number(coupon.max_discount),
      )
      discountId = coupon.id
    }

    const total_price = Math.max(0, subtotal_price + tax_amount - discount_amount)

    // Generate booking code
    const booking_code = 'OT-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.floor(Math.random() * 10000).toString().padStart(4, '0')

    // Slot lock: expires in 30 minutes for pending payment
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()

    const insertData = {
      user_id: user.id,
      trip_id,
      booking_code,
      total_participants,
      adult_count: adult_count || total_participants,
      child_count: child_count || 0,
      infant_count: infant_count || 0,
      subtotal_price,
      tax_amount,
      discount_amount,
      ...(discountId && { discount_id: discountId }),
      total_price,
      currency: 'IDR',
      booking_status: 'pending',
      payment_status: 'pending',
      special_requests,
      participant_details: participant_details || [],
      contact_person_name: contact_person_name || null,
      contact_person_email: contact_person_email || null,
      contact_person_phone: contact_person_phone || null,
      meeting_point_id: meeting_point_id || null,
      rental_addons: rentalAddonsPayload,
      expires_at: expiresAt,
    }

    const { data, error } = await (supabaseAdmin as any)
      .from('ot_bookings')
      .insert(insertData)
      .select()
      .single()

    if (error?.code === 'PT409') {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 })
    }
    if (error) throw new Error(error.message)

    return NextResponse.json({ success: true, data }, { status: 201 })
  } catch (error: any) {
    console.error('Error creating booking:', error)
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal membuat booking' },
      { status: 500 }
    )
  }
}
