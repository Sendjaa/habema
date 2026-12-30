import { NextRequest, NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { branches, bundles, equipment } from '@/lib/db/schema'

export async function GET(request: NextRequest) {
  let db: ReturnType<typeof getDb>
  try {
    db = getDb()
  } catch (error) {
    console.error('[branches/availability] Database init failed:', error)
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  }

  try {
    const { searchParams } = request.nextUrl
    const productId = searchParams.get('productId')
    const bundleId = searchParams.get('bundleId')

    if (productId) {
      const product = await db.query.equipment.findFirst({
        columns: { isActive: true, isAvailable: true },
        where: eq(equipment.id, productId),
      })
      if (!product || product.isActive === false || product.isAvailable === false) {
        return NextResponse.json({ success: true, data: [] })
      }
    } else if (bundleId) {
      const bundle = await db.query.bundles.findFirst({
        columns: { isActive: true },
        where: eq(bundles.id, bundleId),
        with: {
          items: {
            columns: { equipmentId: true },
            with: { equipment: { columns: { isActive: true, isAvailable: true } } },
          },
        },
      })
      if (!bundle || bundle.isActive === false || bundle.items.some(({ equipment }) =>
        !equipment || equipment.isActive === false || equipment.isAvailable === false
      )) {
        return NextResponse.json({ success: true, data: [] })
      }
    }

    const rows = await db
      .select()
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))

    return NextResponse.json({
      success: true,
      data: rows.map((branch) => ({
        id: branch.id,
        name: branch.name,
        address: branch.address,
        city: branch.city,
        phone: branch.phone,
        operational_hours: branch.operationalHours,
        map_url: branch.mapUrl,
        is_active: branch.isActive,
        stock: null,
        ...(bundleId && !productId ? { packageStock: null } : {}),
        hasStockLink: false,
        unlimitedStock: true,
      })),
    })
  } catch (error) {
    console.error('[branches/availability] GET error:', error)
    return NextResponse.json({ error: 'Gagal memuat ketersediaan cabang' }, { status: 500 })
  }
}
