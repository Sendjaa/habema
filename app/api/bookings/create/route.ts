import { NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  try {
    let supabaseAdmin: any
    let ensureUserRecord: ((userId: string) => Promise<void>) | undefined
    try {
      const mod = await import('@/lib/supabaseAdmin')
      supabaseAdmin = mod.supabaseAdmin
      ensureUserRecord = mod.ensureUserRecord
    } catch (e: any) {
      console.error('Supabase admin init failed:', e.message)
      return NextResponse.json(
        { error: 'Database not configured' },
        { status: 503 }
      )
    }

    const body = await request.json()
    const { orderData, itemData, userEmail, bundle } = body as {
      orderData: any
      itemData?: any
      userEmail?: string | null
      bundle?: { bundle_id?: string; quantity?: number } | null
    }

    if (!orderData) {
      return NextResponse.json(
        { error: 'Missing required fields: orderData' },
        { status: 400 }
      )
    }

    // Normalize itemData to array (support single object or array).
    // Boleh kosong bila booking berupa paket (bundle) yang belum punya
    // komposisi — paket tetap dicatat di booking_bundle_items.
    let itemsArray: any[] = Array.isArray(itemData) ? itemData : itemData ? [itemData] : []

    // ===== Expand paket grup (bundle) menjadi item equipment =====
    // bundle = { bundle_id, quantity (jumlah paket) }.
    // Bila bundle punya bundle_items, catat setiap alat pada reservasi.
    // Harga booking tetap memakai orderData (bundle_price × hari × qty paket).
    let bundleRow: any = null
    let bundleQty = 1
    if (bundle?.bundle_id) {
      bundleQty = Number(bundle.quantity ?? 1)
      if (!Number.isInteger(bundleQty) || bundleQty < 1 || bundleQty > 2_147_483_647) {
        return NextResponse.json({ error: 'Jumlah paket tidak valid' }, { status: 400 })
      }
      const { data: bRow, error: bErr } = await supabaseAdmin
        .from('bundles')
        .select('id, name, bundle_price, is_active')
        .eq('id', bundle.bundle_id)
        .maybeSingle()
      if (bErr || !bRow || bRow.is_active === false) {
        return NextResponse.json(
          { error: 'Paket tidak ditemukan atau tidak aktif' },
          { status: 400 }
        )
      }
      bundleRow = bRow

      const { data: composition, error: compositionError } = await supabaseAdmin
        .from('bundle_items')
        .select('quantity, equipment_id, equipment:equipment(price_per_night)')
        .eq('bundle_id', bundle.bundle_id)

      if (compositionError) {
        return NextResponse.json({ error: 'Gagal memuat komposisi paket' }, { status: 500 })
      }

      if (composition?.length > 0) {
        const rentalDays = Math.max(1, Number(orderData.rental_days) || 1)
        itemsArray = composition
          .map((c: any) => {
            const perPackage = Math.max(1, Number(c.quantity) || 1)
            const qty = perPackage * bundleQty
            const unit = Number(c.equipment?.price_per_night) || 0
            return {
              equipment_id: c.equipment_id,
              quantity: qty,
              unit_price: unit,
              subtotal: unit * qty * rentalDays,
            }
          })
      } else {
        itemsArray = []
      }
    }

    if (itemsArray.length === 0 && !bundleRow) {
      return NextResponse.json(
        { error: 'itemData must contain at least one item' },
        { status: 400 }
      )
    }

    if (itemsArray.length > 0) {
      if (itemsArray.some((item) => {
        const quantity = Number(item?.quantity)
        return !item?.equipment_id || !Number.isInteger(quantity) || quantity < 1 || quantity > 2_147_483_647
      })) {
        return NextResponse.json({ error: 'Jumlah alat harus berupa bilangan bulat positif' }, { status: 400 })
      }

      const equipmentIds = [...new Set(itemsArray.map((item) => item.equipment_id))]
      const { data: equipmentRows, error: equipmentError } = await supabaseAdmin
        .from('equipment')
        .select('id, is_active, is_available')
        .in('id', equipmentIds)

      if (equipmentError) {
        return NextResponse.json({ error: 'Gagal memeriksa pilihan alat' }, { status: 500 })
      }
      if (equipmentRows?.length !== equipmentIds.length ||
        equipmentRows.some((item: any) => item.is_active === false || item.is_available === false)) {
        return NextResponse.json({ error: 'Ada alat rental yang tidak tersedia' }, { status: 400 })
      }
    }

    // Pastikan baris public.users ada. bookings.user_id -> public.users.id,
    // bila user login tidak punya baris users, INSERT gagal FK (23503).
    if (orderData?.user_id && ensureUserRecord) {
      await ensureUserRecord(orderData.user_id)
    }

    // Validasi cabang pengambilan dan pengembalian.
    if (orderData?.pickup_branch_id) {
      const branchIds = Array.from(
        new Set([
          orderData.pickup_branch_id,
          orderData.return_branch_id || orderData.pickup_branch_id,
        ])
      )

      const { data: branches, error: branchErr } = await supabaseAdmin
        .from('branches')
        .select('id, name, is_active')
        .in('id', branchIds)

      if (branchErr) {
        return NextResponse.json(
          { error: 'Failed to validate branch', detail: branchErr.message },
          { status: 500 }
        )
      }

      const pickupBranch = branches?.find(
        (b: any) => b.id === orderData.pickup_branch_id
      )
      if (!pickupBranch || pickupBranch.is_active === false) {
        return NextResponse.json(
          { error: 'Cabang pengambilan tidak ditemukan atau tidak aktif' },
          { status: 400 }
        )
      }
      const returnBranch = branches?.find(
        (b: any) => b.id === (orderData.return_branch_id || orderData.pickup_branch_id)
      )

      if (!returnBranch || returnBranch.is_active === false) {
        return NextResponse.json(
          { error: 'Cabang pengembalian tidak ditemukan atau tidak aktif' },
          { status: 400 }
        )
      }

      // Snapshot nama cabang untuk tampilan admin/WhatsApp
      orderData.pickup_branch_name = pickupBranch.name
      orderData.return_branch_name = returnBranch?.name || pickupBranch.name
    }

    // Insert booking
    const { data: newBooking, error: bookingError } = await supabaseAdmin
      .from('bookings')
      .insert(orderData)
      .select()
      .single()

    if (bookingError) {
      console.error('Error creating booking:', bookingError)
      return NextResponse.json(
        {
          error: 'Failed to create booking',
          detail: bookingError.message,
          code: bookingError.code,
          hint: bookingError.hint ?? null,
        },
        { status: 500 }
      )
    }

    // Insert all booking items (dilewati bila paket tanpa komposisi).
    if (itemsArray.length > 0) {
      const bookingItems = itemsArray.map((item: any) => ({
        ...item,
        booking_id: newBooking.id,
      }))

      const { error: itemError } = await supabaseAdmin
        .from('booking_items')
        .insert(bookingItems)

      if (itemError) {
        console.error('Error creating booking items:', itemError)
        // Rollback: hapus booking yatim agar tidak tertinggal di DB
        await supabaseAdmin
          .from('bookings')
          .delete()
          .eq('id', newBooking.id)
          .maybeSingle()
        return NextResponse.json(
          {
            error: 'Failed to create booking items',
            detail: itemError.message,
            code: itemError.code,
            hint: itemError.hint ?? null,
          },
          { status: 500 }
        )
      }
    }

    // Catat paket grup bila ada (snapshot harga paket per malam × hari × qty).
    if (bundleRow) {
      try {
        const unitBundle = Number(bundleRow.bundle_price) || Number(orderData.subtotal) || 0
        const rentalDays = Math.max(1, Number(orderData.rental_days) || 1)
        const bundleSubtotal = orderData.subtotal != null
          ? Number(orderData.subtotal)
          : unitBundle * rentalDays * bundleQty
        await supabaseAdmin.from('booking_bundle_items').insert({
          booking_id: newBooking.id,
          bundle_id: bundleRow.id,
          quantity: bundleQty,
          bundle_price: unitBundle,
          subtotal: bundleSubtotal,
        })
      } catch (bundleInsErr) {
        console.error('Error creating booking bundle item:', bundleInsErr)
      }
    }

    // Create admin notification (hanya bila ada user_id; kolom notifications.user_id NOT NULL)
    try {
      if (orderData.user_id) {
        const label = bundleRow
          ? `Paket ${bundleRow.name} ×${bundleQty}`
          : `Pesanan baru (${itemsArray.length} item)`
        await supabaseAdmin
          .from('notifications')
          .insert({
            user_id: orderData.user_id,
            booking_id: newBooking.id,
            title: 'Pesanan Baru',
            message: `${label} ${userEmail ? ` dari ${userEmail}` : ' (Guest User)'}`,
            notification_type: 'new_booking',
            is_read: false,
          })
      }
    } catch (notifErr) {
      console.error('Error creating notification:', notifErr)
    }

    return NextResponse.json({ success: true, data: newBooking })
  } catch (error) {
    console.error('Booking create API error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}
