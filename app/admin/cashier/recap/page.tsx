"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Bluetooth, Loader2, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  formatCashierRentalDate,
  loadCashierSettings,
  parseCashierBookingNote,
  printReceiptBluetooth,
  type CashierSettings,
} from "@/lib/cashier-print";
import { ReceiptPreview } from "@/components/admin/cashier-receipt";

interface RecapTransaction {
  id: string;
  customer_full_name?: string | null;
  total_cost: number | null;
  subtotal?: number | null;
  deposit_amount: number | null;
  discount_amount?: number | null;
  rental_days?: number | null;
  notes?: string | null;
  customer_note?: string | null;
  payment_method?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  payment_status?: string | null;
  status?: string | null;
  created_at: string;
  booking_items: Array<{
    id: string;
    quantity: number;
    unit_price?: number | null;
    subtotal?: number | null;
    equipment?: { id: string; name: string } | null;
  }>;
}

interface Receipt {
  booking: { id: string };
  items: Array<{ equipment_id: string; name: string; quantity: number; unit_price?: number; subtotal: number }>;
  rental_days: number;
  subtotal: number;
  discount_amount: number;
  deposit_amount: number;
  bill_total: number;
  amount_paid: number;
  change: number;
  customer_name: string;
  payment_label: string;
  notes?: string;
  created_at?: string;
  start_date?: string;
  end_date?: string;
}

const formatRp = (n: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n || 0);

const todayJakarta = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());

const payBadge = (s?: string | null) => {
  if (s === "paid") return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (s === "partial") return "bg-amber-50 text-amber-700 border border-amber-200";
  return "bg-stone-50 text-stone-600 border border-stone-200";
};

const payText = (s?: string | null) => {
  if (s === "paid") return "Sudah Dibayar";
  if (s === "partial") return "Sebagian";
  if (s === "pending") return "Belum bayar";
  return s || "-";
};

export default function CashierRecapPage() {
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [recapDate, setRecapDate] = useState(todayJakarta());
  const [recapBranch, setRecapBranch] = useState("all");
  const [transactions, setTransactions] = useState<RecapTransaction[]>([]);
  const [summary, setSummary] = useState<{ count: number; rental: number; deposit: number; received: number; byMethod: Array<{ method: string; count: number; rental: number; deposit: number; received: number }> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printReceipt, setPrintReceipt] = useState<Receipt | null>(null);
  const [settings, setSettings] = useState<CashierSettings>(loadCashierSettings());

  useEffect(() => {
    setSettings(loadCashierSettings());
  }, []);

  const fetchRecap = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({ date: recapDate });
      if (recapBranch !== "all") params.set("branchId", recapBranch);
      const res = await fetch(`/api/admin/cashier?${params}`);
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) throw new Error(result.error || `HTTP ${res.status}`);
      setTransactions(result.data.transactions || []);
      setSummary(result.data.summary || null);
    } catch (e: any) {
      setError(e?.message || "Gagal memuat rekap kasir");
      setTransactions([]);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [recapDate, recapBranch]);

  useEffect(() => {
    fetchRecap();
  }, [fetchRecap]);

  useEffect(() => {
    const loadBranches = async () => {
      try {
        const res = await fetch("/api/admin/branches");
        const result = await res.json().catch(() => ({}));
        if (res.ok && result.success) setBranches(result.data || []);
      } catch {
        setBranches([]);
      }
    };
    loadBranches();
  }, []);

  const receiptFromTransaction = (t: RecapTransaction): Receipt => {
    const { metadata, notes } = parseCashierBookingNote(t.customer_note || t.notes || "");
    const paidMatch = metadata.match(/dibayar Rp([\d.]+)/);
    const amountPaid = paidMatch ? parseInt(paidMatch[1].replace(/\./g, ""), 10) || 0 : 0;
    const rentalTotal = Number(t.total_cost) || 0;
    const depositAmount = Number(t.deposit_amount) || 0;
    // Kolom discount_amount tidak ada di skema bookings, kasir mencatatnya di customer_note.
    const discountMatch = metadata.match(/diskon Rp([\d.]+)/);
    const discountAmount = discountMatch
      ? parseInt(discountMatch[1].replace(/\./g, ""), 10) || 0
      : Number(t.discount_amount) || 0;
    return {
      booking: { id: t.id },
      items: (t.booking_items || []).map((i) => ({
        equipment_id: i.equipment?.id || i.id,
        name: i.equipment?.name || "Produk",
        quantity: i.quantity,
        unit_price: Number(i.unit_price) || 0,
        subtotal: Number(i.subtotal) || 0,
      })),
      rental_days: Number(t.rental_days) || 1,
      subtotal: Number(t.subtotal) || rentalTotal + discountAmount,
      discount_amount: discountAmount,
      deposit_amount: depositAmount,
      bill_total: rentalTotal + depositAmount,
      amount_paid: amountPaid,
      change: Math.max(0, amountPaid - (rentalTotal + depositAmount)),
      customer_name: t.customer_full_name || "Pelanggan kasir",
      payment_label: (t.payment_method || "Kasir").replace(/^Kasir /, ""),
      notes,
      created_at: t.created_at,
      start_date: t.start_date || undefined,
      end_date: t.end_date || undefined,
    };
  };

  // Struk yang sudah dicetak berarti transaksi dianggap sudah dibayar.
  // Pembayaran sebagian (partial) tidak diubah agar tetap terbaca Sebagian.
  const markPrintedPaid = async (t: RecapTransaction) => {
    if (t.payment_status === "paid" || t.payment_status === "partial") return;
    try {
      const res = await fetch(`/api/admin/bookings/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_status: "paid" }),
      });
      if (!res.ok) throw new Error("Gagal update status bayar");
      setTransactions((prev) =>
        prev.map((x) => (x.id === t.id ? { ...x, payment_status: "paid" } : x)),
      );
    } catch {
      toast.error("Struk tercetak, status bayar gagal diubah ke Sudah Dibayar");
    }
  };

  const doPrint = (t: RecapTransaction) => {
    setPrintReceipt(receiptFromTransaction(t));
    void markPrintedPaid(t);
    window.setTimeout(() => window.print(), 80);
  };

  const btPrint = async (t: RecapTransaction) => {
    try {
      await printReceiptBluetooth(receiptFromTransaction(t), settings);
      await markPrintedPaid(t);
      toast.success("Struk terkirim ke printer Bluetooth");
    } catch (e: any) {
      toast.error(e?.message || "Gagal mencetak lewat Bluetooth");
    }
  };

  const tabClass = (active: boolean) =>
    active
      ? "bg-emerald-800 text-white px-3 py-1.5 rounded-md text-sm font-medium min-h-9 inline-flex items-center"
      : "text-stone-600 hover:text-stone-900 hover:bg-stone-100 px-3 py-1.5 rounded-md text-sm min-h-9 inline-flex items-center";

  return (
    <div className="min-h-screen bg-[#F1EFE8]">
      <header className="bg-white border-b border-stone-200 sticky top-0 z-30 print:hidden">
        <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg text-stone-900 font-semibold tracking-tight">Rekap Kasir</h1>
            <p className="text-[10px] text-stone-400 hidden sm:block">Ringkasan transaksi kasir per hari</p>
          </div>
          <Button type="button" variant="outline" size="icon" onClick={fetchRecap} className="border-stone-200 text-stone-600" aria-label="Muat ulang rekap">
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      <main className="px-4 sm:px-6 py-6 max-w-7xl mx-auto print:hidden">
        <div className="flex items-center gap-1 rounded-lg bg-white border border-stone-200 p-1 w-fit mb-6" role="tablist" aria-label="Bagian kasir">
          <Link href="/admin/cashier" role="tab" aria-selected="false" className={tabClass(false)}>Kasir</Link>
          <Link href="/admin/cashier/recap" role="tab" aria-selected="true" className={tabClass(true)}>Rekap Kasir</Link>
          <Link href="/admin/cashier/settings" role="tab" aria-selected="false" className={tabClass(false)}>Pengaturan</Link>
        </div>

        <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
          <div className="grid grid-cols-2 gap-3 max-w-xl">
            <div className="space-y-1.5">
              <Label htmlFor="recap-date" className="text-xs font-medium text-stone-600">Tanggal</Label>
              <Input id="recap-date" type="date" value={recapDate} onChange={(e) => setRecapDate(e.target.value)} className="border-stone-200" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recap-branch" className="text-xs font-medium text-stone-600">Cabang</Label>
              <Select value={recapBranch} onValueChange={setRecapBranch}>
                <SelectTrigger id="recap-branch" className="border-stone-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua cabang</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center text-stone-500 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Memuat rekap...
            </div>
          ) : error ? (
            <div className="py-8 text-center" role="alert">
              <p className="text-sm text-red-600">{error}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3 border-stone-200" onClick={fetchRecap}>Coba Lagi</Button>
            </div>
          ) : (
            <>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-center max-w-2xl">
                <div className="rounded-lg bg-stone-50 px-2 py-3">
                  <dd className="text-base font-bold text-stone-900">{summary?.count ?? 0}</dd>
                  <dt className="text-[10px] text-stone-500 mt-0.5">Transaksi</dt>
                </div>
                <div className="rounded-lg bg-stone-50 px-2 py-3">
                  <dd className="text-base font-bold text-stone-900">{formatRp(summary?.rental ?? 0)}</dd>
                  <dt className="text-[10px] text-stone-500 mt-0.5">Total Sewa</dt>
                </div>
                <div className="rounded-lg bg-emerald-50 px-2 py-3">
                  <dd className="text-base font-bold text-emerald-800">{formatRp(summary?.received ?? 0)}</dd>
                  <dt className="text-[10px] text-emerald-700 mt-0.5">Uang Diterima</dt>
                </div>
              </dl>
              <p className="mt-1.5 text-[11px] text-stone-400">Uang diterima = sewa + deposit. Transaksi batal tidak dihitung.</p>

              {summary && summary.byMethod.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm max-w-2xl">
                  {summary.byMethod.map((m) => (
                    <li key={m.method} className="flex items-center justify-between gap-3 rounded-lg border border-stone-100 px-3 py-2">
                      <span className="text-stone-700">{m.method.replace(/^Kasir /, "")} <span className="text-stone-400">({m.count}x)</span></span>
                      <span className="font-medium text-stone-900">{formatRp(m.received)}</span>
                    </li>
                  ))}
                </ul>
              )}

              {transactions.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">Belum ada transaksi kasir pada tanggal ini.</p>
              ) : (
                <ul className="mt-4 divide-y divide-stone-100">
                  {transactions.map((t) => (
                    <li key={t.id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-stone-900 truncate">
                            {t.customer_full_name || "Pelanggan kasir"}
                            <span className="ml-2 text-xs font-normal text-stone-400">
                              {new Date(t.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </p>
                          <p className="text-xs text-stone-500 truncate">
                            {(t.booking_items || []).map((i) => `${i.equipment?.name || "Produk"} x${i.quantity}`).join(", ") || "-"}
                          </p>
                          {(t.start_date || t.end_date) && (
                            <p className="text-[11px] text-stone-400">
                              Sewa {t.start_date ? formatCashierRentalDate(t.start_date, "short") : "-"}
                              {" s/d "}
                              {t.end_date ? formatCashierRentalDate(t.end_date, "short") : "-"}
                            </p>
                          )}
                          <p className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge className="bg-stone-50 text-stone-700 border border-stone-200">{(t.payment_method || "Kasir").replace(/^Kasir /, "")}</Badge>
                            <Badge className={payBadge(t.payment_status)}>{payText(t.payment_status)}</Badge>
                            {t.status === "cancelled" && <Badge className="bg-red-50 text-red-700 border border-red-200">Batal</Badge>}
                            <Link href={`/admin/bookings/${t.id}`} className="text-xs text-emerald-800 font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm">Detail</Link>
                            <button type="button" onClick={() => doPrint(t)} className="inline-flex items-center gap-1 text-xs text-emerald-800 font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm cursor-pointer" aria-label={`Cetak struk ${t.customer_full_name || "transaksi ini"}`}>
                              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Cetak
                            </button>
                            <button type="button" onClick={() => btPrint(t)} className="inline-flex items-center gap-1 text-xs text-emerald-800 font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded-sm cursor-pointer" aria-label={`Cetak Bluetooth struk ${t.customer_full_name || "transaksi ini"}`}>
                              <Bluetooth className="w-3.5 h-3.5" aria-hidden="true" /> Bluetooth
                            </button>
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-semibold text-stone-900">{formatRp(Number(t.total_cost) || 0)}</p>
                          {(Number(t.deposit_amount) || 0) > 0 && (
                            <p className="text-[11px] text-stone-400">+ deposit {formatRp(Number(t.deposit_amount) || 0)}</p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </main>

      {printReceipt && (
        <div className="hidden print:block">
          <ReceiptPreview receipt={printReceipt} settings={settings} />
        </div>
      )}
</div>
  );
}
