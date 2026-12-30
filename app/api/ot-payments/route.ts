import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabaseServer'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import {
  createMidtransTransaction,
  generateOrderId,
  isMidtransConfigured,
} from '@/lib/midtrans'

const isProduction = process.env.MIDTRANS_PRODUCTION === 'true'
const allowMock = !isProduction && process.env.MIDTRANS_ALLOW_MOCK === 'true'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient()
    const {
      data: { user },
    } = await (supabase as any).auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const proto = request.headers.get('x-forwarded-proto') || 'http'
    const host = request.headers.get('host') || 'localhost:3000'
    const baseUrl = `${proto}://${host}`

    const body = await request.json().catch(() => ({}))
    const bookingId = String(body?.bookingId ?? '').trim()
    const method = String(body?.method ?? 'dp').toString().toLowerCase()
    const fullName = String(body?.fullName ?? '').trim()
    const whatsapp = String(body?.whatsapp ?? '').trim()

    if (!['dp', 'lunas'].includes(method)) {
      return NextResponse.json({ error: 'Invalid method' }, { status: 400 })
    }
    if (!bookingId) {
      return NextResponse.json({ error: 'bookingId wajib dikirim' }, { status: 400 })
    }

    // Muat booking & detail trip dari DB sebagai sumber kebenaran
    const { data: booking, error: findError } = await (supabaseAdmin as any)
      .from('ot_bookings')
      .select(
        'id, user_id, trip_id, booking_code, total_price, total_participants, payment_status, booking_status, contact_person_name, contact_person_email, contact_person_phone, trip:ot_trips(title)'
      )
      .eq('id', bookingId)
      .single()

    if (findError || !booking) {
      return NextResponse.json({ error: 'Booking tidak ditemukan' }, { status: 404 })
    }
    if (booking.user_id !== user.id) {
      return NextResponse.json(
        { error: 'Unauthorized: Bukan pemilik booking ini' },
        { status: 403 }
      )
    }

    const isFull = method === 'lunas'
    const configured = isMidtransConfigured()
    if (!configured && !allowMock && Number(booking.total_price) > 0) {
      return NextResponse.json({ error: 'Payment system not configured.' }, { status: 500 })
    }

    const { error: payError, data: reservation } = await (supabaseAdmin as any).rpc('reserve_ot_payment', {
      p_booking_id: booking.id,
      p_user_id: user.id,
      p_scheme: method,
      p_order_id: generateOrderId('OT'),
    })

    if (payError) {
      if (['PT400', 'PT404', 'PT409'].includes(payError.code)) {
        return NextResponse.json({ error: payError.message }, { status: Number(payError.code.slice(2)) })
      }
      console.error('[ot-payments] insert error:', payError.message, payError.details)
      return NextResponse.json(
        { error: 'Gagal menyimpan data pembayaran' },
        { status: 500 }
      )
    }

    if (reservation.kind === 'free') {
      return NextResponse.json({
        success: true,
        redirect_url: `${baseUrl}/payment/finish?ot_booking_id=${booking.id}`,
        data: { bookingId, method, amount: 0, status: 'paid' },
      })
    }

    const payment = reservation.payment
    const orderId = payment.transaction_id
    const grossAmount = Number(payment.amount)
    const data = { bookingId, method, amount: grossAmount, status: payment.status }

    if (reservation.kind === 'existing') {
      return NextResponse.json({ success: true, orderId, ...payment.gateway_response, data })
    }

    const customerName = fullName || booking.contact_person_name || 'Peserta Open Trip'
    const nameParts = customerName.split(' ')
    const firstName = nameParts[0] || 'Peserta'
    const lastName = nameParts.slice(1).join(' ')
    const tripTitle = booking.trip?.title || 'Open Trip Habema'

    const transactionData = {
      transaction_details: {
        order_id: orderId,
        gross_amount: grossAmount,
      },
      item_details: [
        {
          id: String(booking.trip_id),
          name: `${isFull ? 'Pelunasan' : 'DP 50%'} - ${tripTitle} (${booking.total_participants} org)`.slice(0, 50),
          price: grossAmount,
          quantity: 1,
          category: 'Open Trip',
        },
      ],
      customer_details: {
        first_name: firstName,
        last_name: lastName,
        email: booking.contact_person_email || user.email || 'noemail@habema.local',
        phone: whatsapp || booking.contact_person_phone || '',
      },
      callbacks: {
        finish: `${baseUrl}/payment/finish`,
        error: `${baseUrl}/payment/error`,
        pending: `${baseUrl}/payment/pending`,
      },
    }

    const result = configured
      ? await createMidtransTransaction(transactionData)
      : { success: true, token: `mock-token-${orderId}`, redirect_url: `${baseUrl}/payment/finish?order_id=${orderId}`, mock: true }

    if (!result.success) {
      // Release the reservation only when the gateway confirmed it rejected the request.
      if ('httpStatusCode' in result && [400, 401, 403, 422].includes(Number(result.httpStatusCode))) {
        const { error } = await (supabaseAdmin as any).rpc('apply_ot_payment_event', {
          p_order_id: orderId,
          p_status: 'failed',
          p_amount: grossAmount,
          p_payment_type: null,
        })
        if (error) console.error('[ot-payments] failed to release reservation:', error.message)
      }
      return NextResponse.json(
        { error: 'Payment processing failed. Please try again.' },
        { status: 500 }
      )
    }

    const checkout = { token: result.token, redirect_url: result.redirect_url, mock: 'mock' in result && result.mock }
    const { error: saveError } = await (supabaseAdmin as any)
      .from('ot_payments')
      .update({ gateway_response: checkout })
      .eq('id', payment.id)
    if (saveError) console.error('[ot-payments] failed to save Snap checkout:', saveError.message)

    return NextResponse.json({
      success: true,
      orderId,
      ...checkout,
      data,
    })
  } catch (error: any) {
    console.error('[ot-payments] error:', error?.message || error)
    return NextResponse.json(
      { error: error?.message || 'Internal server error' },
      { status: 500 }
    )
  }
}
