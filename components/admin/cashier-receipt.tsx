"use client";

import { formatCashierRentalDate, formatRp, type CashierSettings, type ReceiptData } from "@/lib/cashier-print";

// Preview struk kasir sekaligus area cetak browser. Lebar mengikuti
// pengaturan kertas (58mm/80mm) dan @page diatur per ukuran terpilih.
export function ReceiptPreview({
  receipt,
  settings,
}: {
  receipt: ReceiptData;
  settings: CashierSettings;
}) {
  const paperMm = settings.paper === "58" ? 58 : 80;
  const notes = receipt.notes?.trim();
  const dateText = receipt.created_at
    ? new Date(receipt.created_at).toLocaleString("id-ID", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <div
      className="mx-auto bg-white text-black font-mono text-xs"
      style={{ width: `${paperMm}mm`, maxWidth: "100%", padding: "3mm" }}
    >
      <style>{`@media print { @page { size: ${paperMm}mm auto; margin: 0; } }`}</style>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/habema_logo_orange.png"
        alt="Habema"
        width={348}
        height={136}
        className="mx-auto h-10 w-auto grayscale"
      />
      <p className="text-center text-sm font-bold mt-1">{settings.shop_name.trim() || "HABEMA"}</p>
      <p className="text-center">{settings.shop_sub.trim() || "Rental Alat Outdoor"}</p>
      {settings.shop_address && settings.shop_address.trim() && (
        <p className="text-center">{settings.shop_address.trim()}</p>
      )}
      <p className="mt-1">
        No. {receipt.booking.id.slice(0, 8)}
        {dateText ? <span className="float-right">{dateText}</span> : null}
      </p>
      <p>Pelanggan: {receipt.customer_name}</p>
      <p>Bayar: {receipt.payment_label}</p>
      {receipt.start_date && (
        <p>Tanggal Sewa: {formatCashierRentalDate(receipt.start_date)}</p>
      )}
      {receipt.end_date && (
        <p>Tanggal Pengembalian: {formatCashierRentalDate(receipt.end_date)}</p>
      )}

      <div className="border-t border-dashed border-black my-2" />
      {receipt.items.map((it) => {
        const unit = it.unit_price || (it.quantity > 0 ? Math.round(it.subtotal / it.quantity) : 0);
        return (
          <div key={it.equipment_id} className="mb-1">
            <p className="font-bold">{it.name}</p>
            <div className="flex justify-between gap-2">
              <span>{it.quantity} x {formatRp(unit)}</span>
              <span>{formatRp(it.subtotal)}</span>
            </div>
          </div>
        );
      })}

      <div className="border-t border-dashed border-black my-2" />
      <div className="flex justify-between"><span>Sewa {receipt.rental_days} hari</span><span>{formatRp(receipt.subtotal)}</span></div>
      {receipt.discount_amount > 0 && (
        <div className="flex justify-between"><span>Diskon</span><span>- {formatRp(receipt.discount_amount)}</span></div>
      )}
      <div className="flex justify-between"><span>Deposit</span><span>{formatRp(receipt.deposit_amount)}</span></div>
      <div className="flex justify-between font-bold"><span>TOTAL</span><span>{formatRp(receipt.bill_total)}</span></div>
      <div className="flex justify-between"><span>Dibayar</span><span>{formatRp(receipt.amount_paid)}</span></div>
      <div className="flex justify-between"><span>Kembalian</span><span>{formatRp(receipt.change)}</span></div>

      <div className="border-t border-dashed border-black my-2" />
      {notes && (
        <>
          <p className="whitespace-pre-wrap break-words">Catatan: {notes}</p>
          <div className="border-t border-dashed border-black my-2" />
        </>
      )}
      <p className="text-center">{settings.footer.trim() || "Terima kasih sudah menyewa di Habema."}</p>
      <p className="text-center">Mohon kembalikan alat sesuai tanggal sewa.</p>
    </div>
  );
}
