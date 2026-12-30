import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { CASHIER_RECEIPT_NOTES_MARKER } from '@/lib/cashier-print'

// =====================================================================
// Kasir admin: transaksi walk-in + rekap harian.
//
// shortcut: tidak ada tabel kasir baru. Transaksi kasir adalah baris
// `bookings` dengan payment_method "Kasir Tunai|QRIS|Transfer", jadi
// tampil di Booking Rental dan ikut terhitung di statistik yang ada.
// Uang dibayar/kembalian/diskon tidak punya kolom, dicatat di `customer_note`.
// Naikkan ke tabel khusus bila butuh audit uang per kasir/shift.
// =====================================================================

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Kasir Tunai',
  qris: 'Kasir QRIS',
  transfer: 'Kasir Transfer',
}

async function getAdmin() {
  try {
    const mod = await import('@/lib/supabaseAdmin')
    return mod.supabaseAdmin
  } catch {
    return null
  }
}

function unitPriceOf(eq: any): number {
  // Alur publik memakai price_per_night; price_per_day hanya cadangan
  // untuk produk lama yang harga malamnya kosong.
  return Number(eq.price_per_night) || Number(eq.price_per_day) || 0
}

// Rentang satu hari kalender WIB (UTC+7, Indonesia tidak ada DST).
function jakartaDayRange(dateStr: string) {
  const start = new Date(`${dateStr}T00:00:00+07:00`)
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000)
  return { start: start.toISOString(), end: end.toISOString() }
}

function todayJakarta(): string {
  // 'sv-SE' menghasilkan YYYY-MM-DD sesuai zona waktu yang diminta.
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date())
}

// GET ?catalog=1&branchId=...  -> katalog POS dengan stok cabang
// GET ?date=YYYY-MM-DD&branchId=... -> rekap transaksi kasir tanggal itu
export async function GET(request: NextRequest) {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  const supabaseAdmin = await getAdmin()
  if (!supabaseAdmin) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { searchParams } = new URL(request.url)
  const branchId = searchParams.get('branchId') || ''

  try {
    if (searchParams.get('catalog') === '1') {
      const { data, error } = await supabaseAdmin
        .from('equipment')
        .select('id, name, brand, description, capacity, weight_kg, dimensions, material, weather_rating, specifications, image_url, price_per_night, price_per_day, stock_quantity, is_available, is_active, category_id')
        .or('is_active.is.null,is_active.eq.true')
        .order('name', { ascending: true })

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })

      const { data: categories } = await supabaseAdmin
        .from('equipment_categories')
        .select('id, name')
      const categoryNameById = new Map<string, string>(
        (categories || []).map((c: any) => [c.id, c.name]),
      )

      // Stok per cabang bila baris branch_inventory ada; selain itu
      // fallback ke stock_quantity global (cabang belum diinventaris).
      let branchStock = new Map<string, number>()
      if (branchId) {
        const { data: inv } = await supabaseAdmin
          .from('branch_inventory')
          .select('equipment_id, quantity')
          .eq('branch_id', branchId)
        branchStock = new Map((inv || []).map((r: any) => [r.equipment_id, Number(r.quantity) || 0]))
      }

      const catalog = (data || []).map((eq: any) => ({
        id: eq.id,
        name: eq.name,
        brand: eq.brand || null,
        description: eq.description || null,
        capacity: eq.capacity || null,
        weight_kg: eq.weight_kg ?? null,
        dimensions: eq.dimensions || null,
        material: eq.material || null,
        weather_rating: eq.weather_rating || null,
        specifications: eq.specifications || null,
        category_name: eq.category_id ? categoryNameById.get(eq.category_id) || null : null,
        image_url: eq.image_url,
        unit_price: unitPriceOf(eq),
        stock: branchId && branchStock.has(eq.id) ? branchStock.get(eq.id)! : Number(eq.stock_quantity) || 0,
        is_available: eq.is_available !== false,
      }))

      return NextResponse.json({ success: true, data: catalog })
    }

    const date = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get('date') || '')
      ? (searchParams.get('date') as string)
      : todayJakarta()
    const { start, end } = jakartaDayRange(date)

    let query = supabaseAdmin
      .from('bookings')
      .select('*')
      .like('payment_method', 'Kasir %')
      .gte('created_at', start)
      .lt('created_at', end)
      .order('created_at', { ascending: false })

    if (branchId) query = query.eq('pickup_branch_id', branchId)

    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const bookingIds = (data || []).map((b: any) => b.id)
    let itemsByBooking: Record<string, any[]> = {}
    if (bookingIds.length > 0) {
      const { data: items } = await supabaseAdmin
        .from('booking_items')
        .select('id, booking_id, equipment_id, quantity, unit_price, subtotal, equipment!inner(id, name)')
        .in('booking_id', bookingIds)
      if (items) {
        for (const item of items) {
          ;(itemsByBooking[item.booking_id] ||= []).push(item)
        }
      }
    }

    const transactions = (data || []).map((b: any) => ({
      ...b,
      booking_items: itemsByBooking[b.id] || [],
    }))

    // Transaksi batal tidak masuk uang kasir.
    const counted = transactions.filter((b: any) => b.status !== 'cancelled')
    const byMethodMap = new Map<string, { method: string; count: number; rental: number; deposit: number; received: number }>()
    for (const b of counted) {
      const key = String(b.payment_method || 'Kasir Tunai')
      const row = byMethodMap.get(key) || { method: key, count: 0, rental: 0, deposit: 0, received: 0 }
      row.count += 1
      row.rental += Number(b.total_cost) || 0
      row.deposit += Number(b.deposit_amount) || 0
      row.received += (Number(b.total_cost) || 0) + (Number(b.deposit_amount) || 0)
      byMethodMap.set(key, row)
    }

    return NextResponse.json({
      success: true,
      data: {
        date,
        transactions,
        summary: {
          count: counted.length,
          rental: counted.reduce((s: number, b: any) => s + (Number(b.total_cost) || 0), 0),
          deposit: counted.reduce((s: number, b: any) => s + (Number(b.deposit_amount) || 0), 0),
          received: counted.reduce((s: number, b: any) => s + (Number(b.total_cost) || 0) + (Number(b.deposit_amount) || 0), 0),
          byMethod: [...byMethodMap.values()].sort((a, b) => b.received - a.received),
        },
      },
    })
  } catch (e: any) {
    console.error('[admin/cashier] GET error:', e)
    return NextResponse.json({ error: e.message || 'Internal server error' }, { status: 500 })
  }
}

// POST transaksi walk-in. Harga selalu dihitung ulang dari DB.
export async function POST(request: NextRequest) {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  const supabaseAdmin = await getAdmin()
  if (!supabaseAdmin) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  try {
    const body = await request.json()
    const customerName = String(body.customer_name || '').trim()
    const customerPhone = String(body.customer_phone || '').trim()
    const branchId = body.branch_id ? String(body.branch_id) : null
    const paymentMethod = PAYMENT_LABELS[String(body.payment_method || '')] || null
    const itemsIn = Array.isArray(body.items) ? body.items : []

    if (!customerName) return NextResponse.json({ error: 'Nama pelanggan wajib diisi' }, { status: 400 })
    if (!paymentMethod) return NextResponse.json({ error: 'Metode pembayaran kasir tidak valid' }, { status: 400 })
    if (itemsIn.length === 0) return NextResponse.json({ error: 'Pilih minimal satu produk' }, { status: 400 })

    const startDate = new Date(body.start_date)
    const endDate = new Date(body.end_date)
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || endDate < startDate) {
      return NextResponse.json({ error: 'Tanggal sewa tidak valid' }, { status: 400 })
    }
    // Sama seperti calculateDaysBetween di alur publik: beda hari, minimal 1.
    const rentalDays = Math.max(1, Math.ceil(Math.abs(endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)))

    // Gabung item duplikat, validasi jumlah.
    const qtyById = new Map<string, number>()
    const noteById = new Map<string, string>()
    for (const it of itemsIn) {
      const qty = Math.round(Number(it.quantity) || 0)
      if (!it.equipment_id || qty < 1) {
        return NextResponse.json({ error: 'Jumlah item tidak valid' }, { status: 400 })
      }
      qtyById.set(String(it.equipment_id), (qtyById.get(String(it.equipment_id)) || 0) + qty)
      const itemNote = String(it.note || '').trim()
      if (itemNote) noteById.set(String(it.equipment_id), itemNote)
    }

    // Ambil harga dan stok terbaru dari DB, abaikan harga dari klien.
    const ids = [...qtyById.keys()]
    const { data: equipments, error: eqErr } = await supabaseAdmin
      .from('equipment')
      .select('id, name, price_per_night, price_per_day, stock_quantity, is_available, is_active')
      .in('id', ids)
    if (eqErr) return NextResponse.json({ error: eqErr.message }, { status: 500 })
    if (!equipments || equipments.length !== ids.length) {
      return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 400 })
    }

    let branchStock = new Map<string, { id: string; quantity: number }>()
    if (branchId) {
      const { data: inv } = await supabaseAdmin
        .from('branch_inventory')
        .select('id, equipment_id, quantity')
        .eq('branch_id', branchId)
        .in('equipment_id', ids)
      branchStock = new Map((inv || []).map((r: any) => [r.equipment_id, r]))
    }

    const items: any[] = []
    let subtotal = 0
    for (const eq of equipments) {
      if (eq.is_active === false || eq.is_available === false) {
        return NextResponse.json({ error: `Produk ${eq.name} tidak tersedia` }, { status: 400 })
      }
      const qty = qtyById.get(eq.id)!
      const branchRow = branchStock.get(eq.id)
      const available = branchRow ? Number(branchRow.quantity) || 0 : Number(eq.stock_quantity) || 0
      if (qty > available) {
        return NextResponse.json(
          { error: `Stok ${eq.name} tidak mencukupi`, detail: `Butuh ${qty} unit, tersedia ${available} unit` },
          { status: 400 },
        )
      }
      const unitPrice = unitPriceOf(eq)
      const lineSubtotal = unitPrice * qty * rentalDays
      subtotal += lineSubtotal
      items.push({ equipment_id: eq.id, name: eq.name, quantity: qty, unit_price: unitPrice, subtotal: lineSubtotal, note: noteById.get(eq.id) || '' })
    }

    let branchName: string | null = null
    if (branchId) {
      const { data: branch } = await supabaseAdmin
        .from('branches')
        .select('id, name, is_active')
        .eq('id', branchId)
        .maybeSingle()
      if (!branch || branch.is_active === false) {
        return NextResponse.json({ error: 'Cabang tidak ditemukan atau tidak aktif' }, { status: 400 })
      }
      branchName = branch.name
    }

    const depositAmount = Math.max(0, Math.round(Number(body.deposit_amount) || 0))
    const amountPaid = Math.max(0, Math.round(Number(body.amount_paid) || 0))
    // Diskon manual kasir (nominal Rp, sudah dihitung klien dari % bila perlu).
    const discountAmount = Math.min(subtotal, Math.max(0, Math.round(Number(body.discount_amount) || 0)))
    const rentalTotal = subtotal - discountAmount
    const billTotal = rentalTotal + depositAmount
    const change = Math.max(0, amountPaid - billTotal)
    const paymentStatus = amountPaid >= billTotal && billTotal > 0 ? 'paid' : amountPaid > 0 ? 'partial' : 'pending'
    const isStarted = startDate.getTime() <= Date.now()

    const itemNoteText = items
      .filter((it: any) => it.note)
      .map((it: any) => `${it.name}: ${it.note}`)
      .join('; ')
    const receiptNotes = [
      String(body.notes || '').trim(),
      itemNoteText ? `Catatan item: ${itemNoteText}` : '',
    ].filter(Boolean).join('\n')
    const refNumber = String(body.ref_number || '').trim()
    const notesParts = [
      `[KASIR] ${paymentMethod}, dibayar Rp${amountPaid.toLocaleString('id-ID')}`,
      change > 0 ? `kembalian Rp${change.toLocaleString('id-ID')}` : null,
      // Kolom discount_amount dan notes tidak ada di skema bookings yang
      // terpasang (tidak ada migrasinya), jadi diskon dan catatan kasir
      // dicatat di customer_note. total_cost tetap sudah setelah diskon.
      discountAmount > 0 ? `diskon Rp${discountAmount.toLocaleString('id-ID')}` : null,
      refNumber ? `ref ${refNumber}` : null,
    ].filter(Boolean)

    const orderData = {
      user_id: null,
      start_date: startDate.toISOString(),
      end_date: endDate.toISOString(),
      status: isStarted ? 'picked_up' : 'confirmed',
      delivery_option: 'pickup',
      rental_days: rentalDays,
      subtotal,
      total_cost: rentalTotal,
      deposit_amount: depositAmount,
      payment_method: paymentMethod,
      payment_status: paymentStatus,
      customer_full_name: customerName,
      customer_phone: customerPhone || null,
      customer_id_type: body.customer_id_type ? String(body.customer_id_type) : null,
      customer_id_number: body.customer_id_number ? String(body.customer_id_number).trim() || null : null,
      customer_note: notesParts.join('; ') + (receiptNotes ? CASHIER_RECEIPT_NOTES_MARKER + receiptNotes : ''),
      pickup_branch_id: branchId,
      pickup_branch_name: branchName,
      return_branch_id: branchId,
      return_branch_name: branchName,
    }

    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .insert(orderData)
      .select()
      .single()
    if (bookingErr) return NextResponse.json({ error: bookingErr.message }, { status: 500 })

    const { error: itemsErr } = await supabaseAdmin.from('booking_items').insert(
      items.map((it) => ({
        booking_id: booking.id,
        equipment_id: it.equipment_id,
        quantity: it.quantity,
        unit_price: it.unit_price,
        subtotal: it.subtotal,
      })),
    )
    if (itemsErr) {
      // Rollback booking yatim, sama seperti /api/bookings/create.
      await supabaseAdmin.from('bookings').delete().eq('id', booking.id)
      return NextResponse.json({ error: itemsErr.message }, { status: 500 })
    }

    // Kurangi stok: baris cabang bila ada, selain itu stok global.
    for (const it of items) {
      const branchRow = branchStock.get(it.equipment_id)
      if (branchRow) {
        await supabaseAdmin
          .from('branch_inventory')
          .update({ quantity: Math.max(0, Number(branchRow.quantity) - it.quantity), updated_at: new Date().toISOString() })
          .eq('id', branchRow.id)
      } else {
        const eq = equipments.find((e: any) => e.id === it.equipment_id)
        if (!eq) continue
        await supabaseAdmin
          .from('equipment')
          .update({ stock_quantity: Math.max(0, (Number(eq.stock_quantity) || 0) - it.quantity) })
          .eq('id', it.equipment_id)
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        booking,
        items,
        rental_days: rentalDays,
        subtotal,
        discount_amount: discountAmount,
        deposit_amount: depositAmount,
        bill_total: billTotal,
        amount_paid: amountPaid,
        change,
        payment_status: paymentStatus,
        notes: receiptNotes || undefined,
      },
    })
  } catch (e: any) {
    console.error('[admin/cashier] POST error:', e)
    return NextResponse.json({ error: e.message || 'Internal server error' }, { status: 500 })
  }
}
