"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Bluetooth, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import {
  connectBluetoothPrinter,
  isBluetoothSupported,
  loadCashierSettings,
  printTestBluetooth,
  saveCashierSettings,
  type CashierSettings,
  type ReceiptData,
} from "@/lib/cashier-print";
import { ReceiptPreview } from "@/components/admin/cashier-receipt";

const SAMPLE_RECEIPT: ReceiptData = {
  booking: { id: "contoh-struk" },
  items: [
    { equipment_id: "contoh-1", name: "Tenda Kapasitas 4 Orang", quantity: 2, unit_price: 35000, subtotal: 140000 },
    { equipment_id: "contoh-2", name: "Carrier 60L", quantity: 1, unit_price: 25000, subtotal: 50000 },
  ],
  rental_days: 2,
  subtotal: 380000,
  discount_amount: 20000,
  deposit_amount: 72000,
  bill_total: 432000,
  amount_paid: 500000,
  change: 68000,
  customer_name: "Contoh Pelanggan",
  payment_label: "Tunai",
  created_at: new Date().toISOString(),
  start_date: new Date().toISOString(),
  end_date: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
};

const tabClass = (active: boolean) =>
  active
    ? "bg-emerald-800 text-white px-3 py-1.5 rounded-md text-sm font-medium min-h-9 inline-flex items-center"
    : "text-stone-600 hover:text-stone-900 hover:bg-stone-100 px-3 py-1.5 rounded-md text-sm min-h-9 inline-flex items-center";

export default function CashierSettingsPage() {
  const [settings, setSettings] = useState<CashierSettings>(loadCashierSettings());
  const [btSupported, setBtSupported] = useState(false);
  const [btBusy, setBtBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);

  useEffect(() => {
    setBtSupported(isBluetoothSupported());
  }, []);

  const update = (patch: Partial<CashierSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveCashierSettings(next);
  };

  const handleConnect = async () => {
    try {
      setBtBusy(true);
      const device = await connectBluetoothPrinter(settings);
      update({ bluetooth_device_id: device.id, bluetooth_device_name: device.name });
      toast.success(`Printer terhubung: ${device.name}`);
    } catch (e: any) {
      if (e?.name !== "NotFoundError") toast.error(e?.message || "Gagal menghubungkan printer Bluetooth");
    } finally {
      setBtBusy(false);
    }
  };

  const handleTestPrint = async () => {
    try {
      setTestBusy(true);
      await printTestBluetooth(loadCashierSettings());
      toast.success("Struk tes terkirim ke printer Bluetooth");
    } catch (e: any) {
      toast.error(e?.message || "Gagal mencetak tes ke printer Bluetooth");
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F1EFE8]">
      <header className="bg-white border-b border-stone-200 sticky top-0 z-30">
        <div className="px-4 sm:px-6 py-3">
          <h1 className="text-base sm:text-lg text-stone-900 font-semibold tracking-tight">Pengaturan Kasir</h1>
          <p className="text-[10px] text-stone-400 hidden sm:block">Printer, tampilan struk, dan rekening transfer perangkat ini</p>
        </div>
      </header>

      <main className="px-4 sm:px-6 py-6 max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white border border-stone-200 p-1 w-fit mb-6" role="tablist" aria-label="Bagian kasir">
          <Link href="/admin/cashier" role="tab" aria-selected="false" className={tabClass(false)}>Kasir</Link>
          <Link href="/admin/cashier/recap" role="tab" aria-selected="false" className={tabClass(false)}>Rekap Kasir</Link>
          <Link href="/admin/cashier/settings" role="tab" aria-selected="true" className={tabClass(true)}>Pengaturan</Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-5 items-start">
          <div className="lg:col-span-3 space-y-6 min-w-0">
            <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
              <h2 className="text-sm font-semibold text-stone-900">Printer Bluetooth (ESC/POS)</h2>
              <p className="mt-1 text-xs text-stone-500">
                Cetak langsung dari web tanpa dialog browser lewat Web Bluetooth. Butuh Chrome/Edge dan koneksi HTTPS (atau localhost).
                Printer thermal BLE yang umum memakai service FF00 atau SPP.
              </p>
              {!btSupported && (
                <p role="alert" className="mt-3 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome/Edge untuk cetak Bluetooth, atau tetap pakai tombol Cetak lewat dialog browser.
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={handleConnect} disabled={!btSupported || btBusy} className="border-stone-200 text-stone-700 min-h-11">
                  {btBusy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" aria-hidden="true" /> : <Bluetooth className="w-4 h-4 mr-1.5" aria-hidden="true" />}
                  {btBusy ? "Menghubungkan..." : "Hubungkan Printer"}
                </Button>
                <Button type="button" variant="outline" onClick={handleTestPrint} disabled={!btSupported || testBusy} className="border-stone-200 text-stone-700 min-h-11">
                  {testBusy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" aria-hidden="true" /> : <Printer className="w-4 h-4 mr-1.5" aria-hidden="true" />}
                  {testBusy ? "Mencetak..." : "Cetak Tes"}
                </Button>
              </div>
              <p className="mt-2 text-xs text-stone-500">
                Printer tersimpan: <span className="font-medium text-stone-800">{settings.bluetooth_device_name || "Belum ada, hubungkan dulu"}</span>
              </p>

              <div className="mt-4 space-y-1.5">
                <span className="block text-xs font-medium text-stone-600">Ukuran kertas thermal</span>
                <div className="flex gap-2" role="group" aria-label="Ukuran kertas thermal">
                  {(["80", "58"] as const).map((size) => (
                    <Button key={size} type="button" size="sm" variant={settings.paper === size ? "default" : "outline"} aria-pressed={settings.paper === size} onClick={() => update({ paper: size })} className={settings.paper === size ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-9" : "border-stone-200 text-stone-700 min-h-9"}>
                      {size}mm
                    </Button>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex items-start gap-2.5">
                <input id="auto-print" type="checkbox" checked={settings.auto_print} onChange={(e) => update({ auto_print: e.target.checked })} className="mt-0.5 h-4 w-4 accent-emerald-800 cursor-pointer" />
                <div>
                  <Label htmlFor="auto-print" className="text-xs font-medium text-stone-700 cursor-pointer">Cetak otomatis setelah transaksi tersimpan</Label>
                  <p className="text-[11px] text-stone-400">Memakai printer Bluetooth tersimpan bila ada, selain itu dialog cetak browser.</p>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <Label htmlFor="default-rental-days" className="text-xs font-medium text-stone-600">Hari sewa bawaan untuk transaksi baru</Label>
                <div className="flex items-center gap-2">
                  <Input id="default-rental-days" type="number" min={1} value={settings.default_rental_days} onChange={(e) => { const v = parseInt(e.target.value, 10); update({ default_rental_days: Number.isFinite(v) ? Math.max(1, v) : 1 }); }} className="border-stone-200 w-24" />
                  <span className="text-xs text-stone-500">hari. Tanggal kembali awal dihitung dari tanggal mulai + jumlah ini, kasir tetap bisa mengubahnya per transaksi.</span>
                </div>
              </div>
            </Card>

            <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
              <h2 className="text-sm font-semibold text-stone-900">Tampilan Struk</h2>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="print-shop-name" className="text-xs font-medium text-stone-600">Header struk (nama toko)</Label>
                  <Input id="print-shop-name" value={settings.shop_name} onChange={(e) => update({ shop_name: e.target.value })} className="border-stone-200" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="print-shop-sub" className="text-xs font-medium text-stone-600">Baris bawah header</Label>
                  <Input id="print-shop-sub" value={settings.shop_sub} onChange={(e) => update({ shop_sub: e.target.value })} className="border-stone-200" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="print-shop-address" className="text-xs font-medium text-stone-600">Alamat toko (tampil di struk)</Label>
                  <Input id="print-shop-address" value={settings.shop_address} onChange={(e) => update({ shop_address: e.target.value })} placeholder="Contoh: Jl. Raya Cimahi No. 123" className="border-stone-200" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="print-footer" className="text-xs font-medium text-stone-600">Footer struk</Label>
                  <Input id="print-footer" value={settings.footer} onChange={(e) => update({ footer: e.target.value })} className="border-stone-200" />
                </div>
              </div>
            </Card>

            <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
              <h2 className="text-sm font-semibold text-stone-900">Rekening Transfer</h2>
              <p className="mt-1 text-xs text-stone-500">Ditampilkan di kasir saat pelanggan membayar lewat transfer, agar kasir tinggal menyalin nomornya.</p>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="transfer-bank" className="text-xs font-medium text-stone-600">Nama bank</Label>
                  <Input id="transfer-bank" value={settings.transfer_bank} onChange={(e) => update({ transfer_bank: e.target.value })} placeholder="Contoh: BCA" className="border-stone-200" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="transfer-number" className="text-xs font-medium text-stone-600">Nomor rekening</Label>
                  <Input id="transfer-number" inputMode="numeric" value={settings.transfer_account_number} onChange={(e) => update({ transfer_account_number: e.target.value })} placeholder="1234567890" className="border-stone-200" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="transfer-name" className="text-xs font-medium text-stone-600">Atas nama</Label>
                  <Input id="transfer-name" value={settings.transfer_account_name} onChange={(e) => update({ transfer_account_name: e.target.value })} placeholder="Nama pemilik rekening" className="border-stone-200" />
                </div>
              </div>
            </Card>
          </div>

          <div className="lg:col-span-2 min-w-0">
            <div className="lg:sticky lg:top-24">
              <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                <h2 className="text-sm font-semibold text-stone-900">Preview Struk</h2>
                <p className="mt-1 text-[11px] text-stone-400">Contoh tampilan dengan pengaturan saat ini ({settings.paper}mm). Logo Habema tampil di struk cetak browser dan dicetak sebagai raster hitam putih pada Bluetooth.</p>
                <div className="mt-3 rounded-lg bg-stone-50 border border-stone-100 p-3 overflow-x-auto">
                  <ReceiptPreview receipt={SAMPLE_RECEIPT} settings={settings} />
                </div>
              </Card>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
