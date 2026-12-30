"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Bluetooth, Copy, Loader2, Minus, Pause, Play, Plus, Printer, QrCode, Search, Settings, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  formatCashierRentalDate,
  loadCashierSettings,
  printReceiptBluetooth,
  type CashierSettings,
} from "@/lib/cashier-print";
import { ReceiptPreview } from "@/components/admin/cashier-receipt";

interface CatalogItem {
  id: string;
  name: string;
  brand?: string | null;
  description?: string | null;
  capacity?: string | null;
  weight_kg?: number | null;
  dimensions?: string | null;
  material?: string | null;
  weather_rating?: string | null;
  specifications?: string | Record<string, unknown> | null;
  category_name?: string | null;
  image_url?: string | null;
  unit_price: number;
  stock: number;
  is_available: boolean;
}

const DEFAULT_SETTINGS: CashierSettings = loadCashierSettings();

const PAYMENT_OPTIONS = [
  { value: "cash", label: "Tunai" },
  { value: "qris", label: "QRIS" },
  { value: "transfer", label: "Transfer" },
] as const;

type PaymentValue = (typeof PAYMENT_OPTIONS)[number]["value"];

const paymentLabel = (v: PaymentValue) => PAYMENT_OPTIONS.find((o) => o.value === v)?.label || v;

const formatRp = (n: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n || 0);

const todayJakarta = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());

const addDays = (dateStr: string, days: number) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const parseAmount = (s: string) => {
  const n = parseInt(s.replace(/[^\d]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
};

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

interface ParkedTransaction {
  id: string;
  saved_at: string;
  customer_name: string;
  customer_phone: string;
  branch_id: string;
  start_date: string;
  end_date: string;
  cart: Record<string, number>;
  payment_method: PaymentValue;
  discount_mode: "nominal" | "percent";
  discount_str: string;
  deposit_manual: string | null;
  paid_str: string;
  ref_number: string;
  notes: string;
}

interface Receipt {
  booking: { id: string; start_date?: string; end_date?: string };
  start_date?: string;
  end_date?: string;
  items: Array<{ equipment_id: string; name: string; quantity: number; unit_price: number; subtotal: number }>;
  rental_days: number;
  subtotal: number;
  discount_amount: number;
  deposit_amount: number;
  bill_total: number;
  amount_paid: number;
  change: number;
  payment_status: string;
  customer_name: string;
  payment_label: string;
  notes?: string;
  created_at?: string;
}

// Detail produk dari judul. Popover terkontrol dipakai, bukan Tooltip,
// karena Tooltip Radix langsung menutup pada sentuhan tablet. Klik/tap
// mengunci detail tetap terbuka (pinned), hover di laptop membuka
// sementara, klik di luar atau Escape menutup.
function ProductTitleDetail({ item, soldOut }: { item: CatalogItem; soldOut: boolean }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const scheduleClose = () => {
    if (pinned) return;
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 200);
  };

  const specEntries =
    item.specifications && typeof item.specifications === "object"
      ? Object.entries(item.specifications)
          .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
          .slice(0, 4)
      : [];
  const specText = typeof item.specifications === "string" ? item.specifications.trim() : "";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setOpen(false);
          setPinned(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="block w-full text-left cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          aria-label={`Detail ${item.name}`}
          aria-expanded={open}
          onClick={() => {
            cancelClose();
            if (pinned) {
              setPinned(false);
              setOpen(false);
            } else {
              setPinned(true);
              setOpen(true);
            }
          }}
          onMouseEnter={() => {
            cancelClose();
            if (!pinned) setOpen(true);
          }}
          onMouseLeave={scheduleClose}
          onFocus={() => {
            cancelClose();
            if (!pinned) setOpen(true);
          }}
        >
          <span className="block text-sm font-medium text-stone-900 truncate underline decoration-dotted decoration-stone-300 underline-offset-2">{item.name}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="bg-white text-stone-800 border-stone-200 shadow-xl w-60 sm:w-64 max-w-[85vw] p-2"
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {item.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image_url} alt={item.name} width={240} height={240} className="w-full aspect-square object-cover rounded-md mb-2" />
        ) : (
          <div className="w-full aspect-square rounded-md bg-stone-100 flex items-center justify-center text-[11px] text-stone-400 mb-2">Tidak ada foto</div>
        )}
        <p className="text-sm font-semibold text-stone-900">{item.name}</p>
        {item.brand && <p className="text-[11px] text-stone-500">{item.brand}</p>}
        <dl className="mt-2 space-y-1 text-xs">
          <div className="flex justify-between gap-3"><dt className="text-stone-400">Harga</dt><dd className="font-medium text-right">{formatRp(item.unit_price)} / malam</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-stone-400">Stok</dt><dd className="font-medium text-right">{soldOut ? "Habis" : `${item.stock} unit`}</dd></div>
          {item.category_name && <div className="flex justify-between gap-3"><dt className="text-stone-400">Kategori</dt><dd className="font-medium text-right">{item.category_name}</dd></div>}
          {item.capacity && <div className="flex justify-between gap-3"><dt className="text-stone-400">Kapasitas</dt><dd className="font-medium text-right">{item.capacity}</dd></div>}
          {!!item.weight_kg && <div className="flex justify-between gap-3"><dt className="text-stone-400">Berat</dt><dd className="font-medium text-right">{item.weight_kg} kg</dd></div>}
          {item.dimensions && <div className="flex justify-between gap-3"><dt className="text-stone-400">Dimensi</dt><dd className="font-medium text-right">{item.dimensions}</dd></div>}
          {item.material && <div className="flex justify-between gap-3"><dt className="text-stone-400">Material</dt><dd className="font-medium text-right">{item.material}</dd></div>}
          {item.weather_rating && <div className="flex justify-between gap-3"><dt className="text-stone-400">Tahan cuaca</dt><dd className="font-medium text-right">{item.weather_rating}</dd></div>}
          {specEntries.map(([key, value]) => (
            <div key={key} className="flex justify-between gap-3"><dt className="text-stone-400">{key}</dt><dd className="font-medium text-right">{String(value)}</dd></div>
          ))}
          {specText && <div><dt className="text-stone-400">Spesifikasi</dt><dd className="whitespace-pre-wrap break-words">{specText}</dd></div>}
        </dl>
        {item.description && (
          <p className="mt-2 text-[11px] leading-relaxed text-stone-600 [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical] overflow-hidden">{item.description}</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

export default function CashierPage() {
  const [branches, setBranches] = useState<Array<{ id: string; name: string; is_active?: boolean }>>([]);
  const [branchId, setBranchId] = useState("none");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");

  const [startDate, setStartDate] = useState(todayJakarta());
  const [endDate, setEndDate] = useState(() =>
    addDays(todayJakarta(), Math.max(1, loadCashierSettings().default_rental_days || 1)),
  );

  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [catalogReload, setCatalogReload] = useState(0);
  const [cart, setCart] = useState<Record<string, number>>({});

  const [paymentMethod, setPaymentMethod] = useState<PaymentValue>("cash");
  const [discountMode, setDiscountMode] = useState<"nominal" | "percent">("nominal");
  const [discountStr, setDiscountStr] = useState("");
  const [refNumber, setRefNumber] = useState("");
  const [depositManual, setDepositManual] = useState<string | null>(null);
  const [paidStr, setPaidStr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const [parked, setParked] = useState<ParkedTransaction[]>([]);
  const [printReceipt, setPrintReceipt] = useState<Receipt | null>(null);
  const [settings, setSettings] = useState<CashierSettings>(DEFAULT_SETTINGS);
  const [qrisImage, setQrisImage] = useState<string | null>(null);
  const [qrisForAmount, setQrisForAmount] = useState<number | null>(null);
  const [qrisLoading, setQrisLoading] = useState(false);
  const [qrisError, setQrisError] = useState<string | null>(null);
  const [qrisFallback, setQrisFallback] = useState(false);

  const saveParkedList = (list: ParkedTransaction[]) => {
    setParked(list);
    try {
      localStorage.setItem("habema-cashier-parked-v1", JSON.stringify(list));
    } catch {}
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem("habema-cashier-parked-v1");
      if (raw) setParked(JSON.parse(raw) as ParkedTransaction[]);
      setSettings(loadCashierSettings());
    } catch {}
  }, []);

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

  useEffect(() => {
    const loadCatalog = async () => {
      try {
        setCatalogLoading(true);
        setCatalogError(null);
        const params = new URLSearchParams({ catalog: "1" });
        if (branchId !== "none") params.set("branchId", branchId);
        const res = await fetch(`/api/admin/cashier?${params}`);
        const result = await res.json().catch(() => ({}));
        if (!res.ok || !result.success) throw new Error(result.error || `HTTP ${res.status}`);
        setCatalog(result.data || []);
      } catch (e: any) {
        setCatalogError(e?.message || "Gagal memuat katalog produk");
        setCatalog([]);
      } finally {
        setCatalogLoading(false);
      }
    };
    loadCatalog();
  }, [branchId, catalogReload]);

  const rentalDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    const diff = new Date(`${endDate}T00:00:00`).getTime() - new Date(`${startDate}T00:00:00`).getTime();
    return Math.max(1, Math.ceil(diff / (1000 * 60 * 60 * 24)) || 1);
  }, [startDate, endDate]);

  const setQty = (id: string, qty: number) => {
    setCart((prev) => {
      const next = { ...prev };
      if (qty <= 0) delete next[id];
      else next[id] = qty;
      return next;
    });
  };

  const cartLines = useMemo(
    () =>
      catalog
        .filter((item) => (cart[item.id] || 0) > 0)
        .map((item) => ({
          ...item,
          quantity: cart[item.id],
          subtotal: item.unit_price * cart[item.id] * rentalDays,
        })),
    [catalog, cart, rentalDays],
  );

  const subtotal = cartLines.reduce((s, l) => s + l.subtotal, 0);
  const discountAmount =
    discountMode === "percent"
      ? Math.min(subtotal, Math.round((subtotal * Math.min(100, Math.max(0, parseFloat(discountStr.replace(",", ".")) || 0))) / 100))
      : Math.min(subtotal, parseAmount(discountStr));
  const rentalTotal = subtotal - discountAmount;
  const defaultDeposit = Math.round(rentalTotal * 0.2);
  const deposit = depositManual === null ? defaultDeposit : parseAmount(depositManual);
  const billTotal = rentalTotal + deposit;
  const amountPaid = parseAmount(paidStr);
  const change = Math.max(0, amountPaid - billTotal);
  const shortBy = Math.max(0, billTotal - amountPaid);

  const categories = useMemo(() => {
    const names = new Set<string>();
    for (const item of catalog) if (item.category_name) names.add(item.category_name);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((i) => {
      if (category !== "all" && i.category_name !== category) return false;
      return !q || i.name.toLowerCase().includes(q);
    });
  }, [catalog, search, category]);

  // Scanner barcode bekerja sebagai keyboard yang mengetik lalu Enter:
  // Enter menambahkan hasil pertama yang tersedia ke keranjang.
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const target = filteredCatalog.find((i) => i.is_available && i.stock > 0 && (cart[i.id] || 0) < i.stock);
    if (target) {
      setQty(target.id, (cart[target.id] || 0) + 1);
      setSearch("");
    }
  };

  const clearCart = () => {
    setCart({});
    setDiscountStr("");
    setDepositManual(null);
    setPaidStr("");
    setRefNumber("");
  };

  const resetPos = () => {
    clearCart();
    setCustomerName("");
    setCustomerPhone("");
    setNotes("");
    setFormError(null);
    setReceipt(null);
    setStartDate(todayJakarta());
    setEndDate(addDays(todayJakarta(), Math.max(1, settings.default_rental_days || 1)));
  };

  const holdTransaction = () => {
    if (cartLines.length === 0) {
      toast.error("Keranjang kosong, tidak ada yang ditunda");
      return;
    }
    const entry: ParkedTransaction = {
      id: `${Date.now()}`,
      saved_at: new Date().toISOString(),
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      branch_id: branchId,
      start_date: startDate,
      end_date: endDate,
      cart: { ...cart },
      payment_method: paymentMethod,
      discount_mode: discountMode,
      discount_str: discountStr,
      deposit_manual: depositManual,
      paid_str: paidStr,
      ref_number: refNumber,
      notes,
    };
    saveParkedList([entry, ...parked]);
    resetPos();
    toast.success("Transaksi ditunda");
  };

  const resumeParked = (entry: ParkedTransaction) => {
    if (cartLines.length > 0 && !window.confirm("Keranjang saat ini akan diganti dengan transaksi yang ditunda. Lanjutkan?")) return;
    setCustomerName(entry.customer_name || "");
    setCustomerPhone(entry.customer_phone || "");
    setBranchId(entry.branch_id || "none");
    setStartDate(entry.start_date || todayJakarta());
    setEndDate(entry.end_date || addDays(todayJakarta(), 1));
    setCart(entry.cart || {});
    setPaymentMethod(entry.payment_method || "cash");
    setDiscountMode(entry.discount_mode || "nominal");
    setDiscountStr(entry.discount_str || "");
    setDepositManual(entry.deposit_manual ?? null);
    setPaidStr(entry.paid_str || "");
    setRefNumber(entry.ref_number || "");
    setNotes(entry.notes || "");
    setFormError(null);
    setReceipt(null);
    saveParkedList(parked.filter((p) => p.id !== entry.id));
  };

  // Struk yang sudah dicetak berarti transaksi dianggap sudah dibayar.
  // Pembayaran sebagian (partial) tidak diubah agar tetap terbaca Sebagian.
  const markPrintedPaid = async (bookingId: string, currentStatus?: string) => {
    if (currentStatus === "paid" || currentStatus === "partial") return;
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_status: "paid" }),
      });
      if (!res.ok) throw new Error("Gagal update status bayar");
      setReceipt((prev) =>
        prev && prev.booking.id === bookingId ? { ...prev, payment_status: "paid" } : prev,
      );
    } catch {
      toast.error("Struk tercetak, status bayar gagal diubah ke Sudah Dibayar");
    }
  };

  const doPrint = (source: Receipt) => {
    setPrintReceipt(source);
    void markPrintedPaid(source.booking.id, source.payment_status);
    window.setTimeout(() => window.print(), 80);
  };

  const btPrint = async (source: Receipt) => {
    try {
      await printReceiptBluetooth(source, settings);
      await markPrintedPaid(source.booking.id, source.payment_status);
      toast.success("Struk terkirim ke printer Bluetooth");
    } catch (e: any) {
      toast.error(e?.message || "Gagal mencetak lewat Bluetooth");
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} disalin`);
    } catch {
      toast.error("Gagal menyalin, pilih teksnya manual");
    }
  };

  const generateQris = async () => {
    if (billTotal <= 0) {
      setQrisError("Tagihan masih Rp0, buat QRIS setelah produk dipilih.");
      return;
    }
    try {
      setQrisLoading(true);
      setQrisError(null);
      setQrisFallback(false);
      const res = await fetch("/api/qris/dynamic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Math.round(billTotal), includeImage: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        const message = data.error || "Gagal generate QRIS dinamis";
        if (/QRIS_STATIC_PAYLOAD|belum dikonfigurasi/i.test(message)) {
          setQrisFallback(true);
          return;
        }
        throw new Error(message);
      }
      if (!data.imageUrl) throw new Error("Gambar QRIS gagal dibuat. Silakan coba lagi.");
      setQrisImage(data.imageUrl);
      setQrisForAmount(Math.round(billTotal));
      toast.success("QRIS dinamis berhasil dibuat");
    } catch (e: any) {
      setQrisError(e?.message || "Gagal generate QRIS dinamis");
    } finally {
      setQrisLoading(false);
    }
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!customerName.trim()) return setFormError("Nama pelanggan wajib diisi.");
    if (cartLines.length === 0) return setFormError("Pilih minimal satu produk dulu.");
    if (endDate < startDate) return setFormError("Tanggal kembali harus sama atau setelah tanggal mulai.");

    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/cashier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim() || null,
          notes: notes.trim() || null,
          branch_id: branchId === "none" ? null : branchId,
          start_date: `${startDate}T00:00:00+07:00`,
          end_date: `${endDate}T00:00:00+07:00`,
          items: cartLines.map((l) => ({ equipment_id: l.id, quantity: l.quantity })),
          payment_method: paymentMethod,
          discount_amount: discountAmount,
          ref_number: refNumber.trim() || null,
          deposit_amount: deposit,
          amount_paid: amountPaid,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.detail ? `${result.error}: ${result.detail}` : result.error || `HTTP ${res.status}`);
      }
      const savedReceipt: Receipt = {
        ...result.data,
        customer_name: customerName.trim(),
        payment_label: paymentLabel(paymentMethod),
        created_at: result.data.booking?.created_at,
        start_date: result.data.booking?.start_date,
        end_date: result.data.booking?.end_date,
      };
      setReceipt(savedReceipt);
      if (settings.auto_print) {
        if (settings.bluetooth_device_id) {
          printReceiptBluetooth(savedReceipt, settings)
            .then(() => void markPrintedPaid(savedReceipt.booking.id, savedReceipt.payment_status))
            .catch(() => doPrint(savedReceipt));
        } else {
          doPrint(savedReceipt);
        }
      }
      toast.success("Transaksi kasir tersimpan");
    } catch (e: any) {
      setFormError(e?.message || "Gagal menyimpan transaksi");
    } finally {
      setSubmitting(false);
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
            <h1 className="text-base sm:text-lg text-stone-900 font-semibold tracking-tight">Kasir</h1>
            <p className="text-[10px] text-stone-400 hidden sm:block">Transaksi walk-in dan rekap harian</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            asChild
            aria-label="Pengaturan kasir"
            className="border-stone-200 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <Link href="/admin/cashier/settings">
              <Settings className="w-4 h-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="px-4 sm:px-6 py-6 max-w-7xl mx-auto print:hidden">
        <div className="flex items-center gap-1 rounded-lg bg-white border border-stone-200 p-1 w-fit mb-6" role="tablist" aria-label="Bagian kasir">
          <Link href="/admin/cashier" role="tab" aria-selected="true" className={tabClass(true)}>Kasir</Link>
          <Link href="/admin/cashier/recap" role="tab" aria-selected="false" className={tabClass(false)}>Rekap Kasir</Link>
          <Link href="/admin/cashier/settings" role="tab" aria-selected="false" className={tabClass(false)}>Pengaturan</Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-5 items-start">
          {/* Kiri: pelanggan, produk, review */}
          <div className="lg:col-span-3 space-y-6 min-w-0">
            {receipt ? (
              <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-900">Transaksi tersimpan</h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      No. {receipt.booking.id.slice(0, 8)} atas nama {receipt.customer_name}
                    </p>
                  </div>
                  <Badge className={payBadge(receipt.payment_status)}>{payText(receipt.payment_status)}</Badge>
                </div>
                <dl className="mt-4 space-y-1.5 text-sm">
                  {receipt.items.map((it) => (
                    <div key={it.equipment_id} className="flex justify-between gap-3">
                      <dt className="text-stone-600">
                        {it.name}
                        <span className="block text-[11px] text-stone-400">{it.quantity} x {formatRp(it.unit_price)} x {receipt.rental_days} hari</span>
                      </dt>
                      <dd className="text-stone-900">{formatRp(it.subtotal)}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 pt-2 border-t border-stone-100">
                    <dt className="text-stone-600">Sewa {receipt.rental_days} hari</dt>
                    <dd className="text-stone-900">{formatRp(receipt.subtotal)}</dd>
                  </div>
                  {receipt.start_date && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-600">Tanggal Sewa</dt>
                      <dd className="text-stone-900">{formatCashierRentalDate(receipt.start_date, "short")}</dd>
                    </div>
                  )}
                  {receipt.end_date && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-600">Tanggal Pengembalian</dt>
                      <dd className="text-stone-900">{formatCashierRentalDate(receipt.end_date, "short")}</dd>
                    </div>
                  )}
                  {receipt.discount_amount > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-600">Diskon</dt>
                      <dd className="text-emerald-700">- {formatRp(receipt.discount_amount)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Deposit</dt>
                    <dd className="text-stone-900">{formatRp(receipt.deposit_amount)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 font-semibold">
                    <dt className="text-stone-900">Tagihan ({receipt.payment_label})</dt>
                    <dd className="text-stone-900">{formatRp(receipt.bill_total)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Dibayar</dt>
                    <dd className="text-stone-900">{formatRp(receipt.amount_paid)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-stone-600">Kembalian</dt>
                    <dd className="text-emerald-700 font-medium">{formatRp(receipt.change)}</dd>
                  </div>
                </dl>

                <div className="mt-4">
                  <h3 className="text-xs font-semibold text-stone-700 mb-2">Preview Struk</h3>
                  <div className="rounded-lg bg-stone-50 border border-stone-100 p-3 overflow-x-auto">
                    <ReceiptPreview receipt={receipt} settings={settings} />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button type="button" onClick={resetPos} className="bg-emerald-800 hover:bg-emerald-900 text-white">
                    Transaksi Baru
                  </Button>
                  <Button type="button" variant="outline" asChild className="border-stone-200">
                    <Link href={`/admin/bookings/${receipt.booking.id}`}>Buka Detail Booking</Link>
                  </Button>
                  <Button type="button" variant="outline" onClick={() => doPrint(receipt)} className="border-stone-200 text-stone-700">
                    <Printer className="w-4 h-4 mr-1.5" aria-hidden="true" /> Cetak Struk
                  </Button>
                  <Button type="button" variant="outline" onClick={() => btPrint(receipt)} className="border-stone-200 text-stone-700">
                    <Bluetooth className="w-4 h-4 mr-1.5" aria-hidden="true" /> Cetak Bluetooth
                  </Button>
                </div>
              </Card>
            ) : (
              <>
                <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                  <h2 className="text-sm font-semibold text-stone-900">Pelanggan</h2>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="customer-name" className="text-xs font-medium text-stone-600">Nama pelanggan</Label>
                      <Input id="customer-name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nama lengkap" className="border-stone-200" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="customer-phone" className="text-xs font-medium text-stone-600">Nomor HP (opsional)</Label>
                      <Input id="customer-phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="08xxxxxxxxxx" inputMode="tel" className="border-stone-200" />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="cashier-notes" className="text-xs font-medium text-stone-600">Catatan (opsional)</Label>
                      <Input id="cashier-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contoh: jaminan dititip di kasir" className="border-stone-200" />
                    </div>
                  </div>
                </Card>

                <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                  <h2 className="text-sm font-semibold text-stone-900">Sewa dan Produk</h2>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="branch" className="text-xs font-medium text-stone-600">Cabang pengambilan</Label>
                      <Select value={branchId} onValueChange={(v) => { setBranchId(v); setCart({}); }}>
                        <SelectTrigger id="branch" className="border-stone-200"><SelectValue placeholder="Pilih cabang" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Tanpa cabang</SelectItem>
                          {branches.filter((b) => b.is_active !== false).map((b) => (
                            <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="start-date" className="text-xs font-medium text-stone-600">Tanggal Sewa</Label>
                      <Input id="start-date" type="date" value={startDate} onChange={(e) => { const v = e.target.value; setStartDate(v); if (v) setEndDate(addDays(v, rentalDays)); }} className="border-stone-200" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="end-date" className="text-xs font-medium text-stone-600">Tanggal Pengembalian</Label>
                      <Input id="end-date" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} className="border-stone-200" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rental-days" className="text-xs font-medium text-stone-600">Jumlah hari sewa</Label>
                      <Input id="rental-days" type="number" min={1} value={rentalDays} onChange={(e) => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v) && v >= 1 && startDate) setEndDate(addDays(startDate, v)); }} className="border-stone-200" />
                      <p className="text-[11px] text-stone-400">Mengubah jumlah hari langsung mengatur tanggal kembali.</p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-stone-500">Durasi sewa: {rentalDays} hari. Harga per malam dikali durasi dan jumlah unit.</p>

                  <div className="mt-4 space-y-1.5">
                    <Label htmlFor="product-search" className="text-xs font-medium text-stone-600">Cari produk</Label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 w-4 h-4" aria-hidden="true" />
                      <Input id="product-search" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={handleSearchKeyDown} placeholder="Ketik nama produk atau scan barcode" className="pl-10 border-stone-200" />
                    </div>
                    <p className="text-[11px] text-stone-400">Tekan Enter setelah scan atau ketik untuk menambahkan produk pertama ke keranjang.</p>
                  </div>

                  {categories.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Kategori produk">
                      <Button type="button" size="sm" variant={category === "all" ? "default" : "outline"} aria-pressed={category === "all"} onClick={() => setCategory("all")} className={category === "all" ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-9" : "border-stone-200 text-stone-700 min-h-9"}>
                        Semua
                      </Button>
                      {categories.map((c) => (
                        <Button key={c} type="button" size="sm" variant={category === c ? "default" : "outline"} aria-pressed={category === c} onClick={() => setCategory(c)} className={category === c ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-9" : "border-stone-200 text-stone-700 min-h-9"}>
                          {c}
                        </Button>
                      ))}
                    </div>
                  )}

                  {catalogLoading ? (
                    <div className="py-10 flex items-center justify-center text-stone-500 text-sm gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Memuat produk...
                    </div>
                  ) : catalogError ? (
                    <div className="py-8 text-center" role="alert">
                      <p className="text-sm text-red-600">{catalogError}</p>
                      <Button type="button" variant="outline" size="sm" className="mt-3 border-stone-200" onClick={() => setCatalogReload((n) => n + 1)}>
                        Coba Lagi
                      </Button>
                    </div>
                  ) : filteredCatalog.length === 0 ? (
                    <p className="py-8 text-center text-sm text-stone-500">Tidak ada produk yang cocok.</p>
                  ) : (
                    <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {filteredCatalog.map((item) => {
                        const qty = cart[item.id] || 0;
                        const soldOut = item.stock <= 0 || !item.is_available;
                        return (
                          <li key={item.id} className="rounded-lg border border-stone-100 px-3 py-3 flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                              <ProductTitleDetail item={item} soldOut={soldOut} />
                              <p className="text-xs text-stone-500">{formatRp(item.unit_price)} / malam</p>
                            </div>
                            <Badge className={soldOut ? "bg-red-50 text-red-700 border border-red-200" : item.stock <= 3 ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"}>
                              {soldOut ? "Habis" : `${item.stock} unit`}
                            </Badge>
                            {qty === 0 ? (
                              <Button type="button" variant="outline" size="sm" disabled={soldOut} onClick={() => setQty(item.id, 1)} className="border-stone-200 text-stone-700 min-h-11 sm:min-h-9" aria-label={`Tambah ${item.name}`}>
                                <Plus className="w-4 h-4" aria-hidden="true" /> Tambah
                              </Button>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <Button type="button" variant="outline" size="icon" onClick={() => setQty(item.id, qty - 1)} className="border-stone-200 min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label={`Kurangi ${item.name}`}>
                                  <Minus className="w-4 h-4" aria-hidden="true" />
                                </Button>
                                <label className="sr-only" htmlFor={`qty-${item.id}`}>Jumlah {item.name}</label>
                                <Input id={`qty-${item.id}`} type="number" min={1} max={item.stock} value={qty} onChange={(e) => { const v = parseInt(e.target.value, 10); setQty(item.id, Number.isFinite(v) ? Math.min(item.stock, Math.max(1, v)) : 0); }} className="w-14 text-center border-stone-200" />
                                <Button type="button" variant="outline" size="icon" disabled={qty >= item.stock} onClick={() => setQty(item.id, qty + 1)} className="border-stone-200 min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label={`Tambah ${item.name}`}>
                                  <Plus className="w-4 h-4" aria-hidden="true" />
                                </Button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>

                
              </>
            )}

            {parked.length > 0 && (
              <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                <h2 className="text-sm font-semibold text-stone-900">Transaksi Ditunda ({parked.length})</h2>
                <ul className="mt-3 divide-y divide-stone-100">
                  {parked.map((entry) => (
                    <li key={entry.id} className="py-3 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-stone-900 truncate">{entry.customer_name || "Tanpa nama"}</p>
                        <p className="text-xs text-stone-500">
                          {Object.values(entry.cart || {}).reduce((s, q) => s + (Number(q) || 0), 0)} item, ditunda{" "}
                          {new Date(entry.saved_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                      <Button type="button" variant="outline" size="sm" onClick={() => resumeParked(entry)} className="border-stone-200 text-emerald-800 min-h-9" aria-label={`Lanjutkan transaksi ${entry.customer_name || "tertunda"}`}>
                        <Play className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Lanjutkan
                      </Button>
                      <Button type="button" variant="outline" size="icon" onClick={() => saveParkedList(parked.filter((p) => p.id !== entry.id))} className="border-stone-200 text-red-600 min-h-9 min-w-9" aria-label="Hapus transaksi tertunda">
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          {/* Kanan: pembayaran */}
          {!receipt && (
            <div className="lg:col-span-2 min-w-0">
              <div className="space-y-6 lg:sticky lg:top-24">
                <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-stone-900">Review Produk</h2>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={holdTransaction} disabled={cartLines.length === 0} className="border-stone-200 text-stone-700 min-h-9" aria-label="Tunda transaksi ini">
                        <Pause className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Tunda
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={clearCart} disabled={cartLines.length === 0} className="border-stone-200 text-red-600 hover:text-red-700 min-h-9" aria-label="Bersihkan keranjang">
                        <Trash2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Bersihkan
                      </Button>
                    </div>
                  </div>
                  {cartLines.length === 0 ? (
                    <p className="mt-2 text-sm text-stone-500">Belum ada produk dipilih.</p>
                  ) : (
                    <dl className="mt-3 space-y-2 text-sm">
                      {cartLines.map((l) => (
                        <div key={l.id} className="flex items-center justify-between gap-3">
                          <dt className="text-stone-600 min-w-0">
                            <span className="block truncate">{l.name}</span>
                            <span className="block text-[11px] text-stone-400">{l.quantity} x {formatRp(l.unit_price)} x {rentalDays} hari</span>
                          </dt>
                          <dd className="flex items-center gap-2 shrink-0">
                            <span className="text-stone-900">{formatRp(l.subtotal)}</span>
                            <Button type="button" variant="outline" size="icon" onClick={() => setQty(l.id, 0)} className="border-stone-200 text-red-600 min-h-9 min-w-9" aria-label={`Hapus ${l.name} dari keranjang`}>
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </Card>

                <Card className="bg-white border border-stone-200 rounded-xl shadow-none p-5">
                  <h2 className="text-sm font-semibold text-stone-900">Pembayaran</h2>

                  <div className="mt-4 space-y-1.5">
                    <span className="block text-xs font-medium text-stone-600">Metode pembayaran</span>
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Metode pembayaran">
                      {PAYMENT_OPTIONS.map((o) => (
                        <Button
                          key={o.value}
                          type="button"
                          variant={paymentMethod === o.value ? "default" : "outline"}
                          aria-pressed={paymentMethod === o.value}
                          onClick={() => setPaymentMethod(o.value)}
                          className={paymentMethod === o.value ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-11" : "border-stone-200 text-stone-700 min-h-11"}
                        >
                          {o.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {paymentMethod === "qris" && (
                    <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-3">
                      {qrisImage ? (
                        <div className="flex flex-col items-center gap-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={qrisImage} alt={`QRIS dinamis ${formatRp(qrisForAmount || billTotal)}`} width={400} height={400} className="w-44 h-44 object-contain bg-white p-1 rounded-lg ring-1 ring-stone-200" />
                          <p className="text-xs text-stone-600 text-center">
                            QRIS dinamis {formatRp(qrisForAmount || billTotal)}
                            {qrisForAmount !== null && qrisForAmount !== Math.round(billTotal) ? ". Tagihan berubah, buat ulang agar nominal sesuai." : ". Nominal sudah sesuai tagihan."}
                          </p>
                          <Button type="button" variant="outline" size="sm" onClick={() => setPaidStr(String(billTotal))} className="border-stone-200 text-emerald-800 min-h-9">
                            Tandai Sudah Dibayar
                          </Button>
                        </div>
                      ) : qrisFallback ? (
                        <div className="flex flex-col items-center gap-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src="/images/qris-habema.png" alt="QRIS Habema" width={400} height={400} className="w-44 h-44 object-contain bg-white p-1 rounded-lg ring-1 ring-stone-200" />
                          <p className="text-xs text-amber-700 text-center">QRIS dinamis belum dikonfigurasi di server, pakai QRIS statis dan isi nominal {formatRp(billTotal)} manual.</p>
                          <div className="flex flex-wrap justify-center gap-2">
                            <Button type="button" variant="outline" size="sm" onClick={() => copyText(String(billTotal), "Nominal")} className="border-stone-200 text-stone-700 min-h-9">
                              <Copy className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Salin Nominal
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => setPaidStr(String(billTotal))} className="border-stone-200 text-emerald-800 min-h-9">
                              Tandai Sudah Dibayar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2">
                          <Button type="button" onClick={generateQris} disabled={qrisLoading || billTotal <= 0} className="bg-emerald-800 hover:bg-emerald-900 text-white min-h-11">
                            {qrisLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" /> : <QrCode className="w-4 h-4 mr-2" aria-hidden="true" />}
                            {qrisLoading ? "Membuat QRIS..." : `Buat QRIS Dinamis ${billTotal > 0 ? formatRp(billTotal) : ""}`}
                          </Button>
                          <p className="text-[11px] text-stone-400 text-center">Pelanggan scan kode ini dengan e-wallet atau m-banking apa pun.</p>
                        </div>
                      )}
                      {qrisError && <p role="alert" className="mt-2 text-xs text-red-600 text-center">{qrisError}</p>}
                    </div>
                  )}

                  {paymentMethod === "transfer" && (
                    <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-3">
                      {settings.transfer_account_number ? (
                        <div>
                          <p className="text-xs text-stone-500">Transfer ke {settings.transfer_bank || "rekening"} a.n. {settings.transfer_account_name || "Habema"}</p>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <p className="text-base font-bold tracking-wide text-stone-900">{settings.transfer_account_number}</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => copyText(settings.transfer_account_number, "Nomor rekening")} className="border-stone-200 text-stone-700 min-h-9 shrink-0">
                              <Copy className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Salin
                            </Button>
                          </div>
                          <p className="mt-1 text-[11px] text-stone-400">Setelah pelanggan transfer, catat nomor referensi di bawah bila ada.</p>
                        </div>
                      ) : (
                        <p className="text-xs text-stone-500">
                          Nomor rekening belum diatur.{" "}
                          <Link href="/admin/cashier/settings" className="text-emerald-800 font-medium underline underline-offset-2">Atur di Pengaturan Kasir</Link>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="mt-4 space-y-1.5">
                    <Label htmlFor="discount" className="text-xs font-medium text-stone-600">Diskon manual (opsional)</Label>
                    <div className="flex gap-2">
                      <div className="flex gap-1 shrink-0" role="group" aria-label="Jenis diskon">
                        <Button type="button" size="sm" variant={discountMode === "nominal" ? "default" : "outline"} aria-pressed={discountMode === "nominal"} onClick={() => setDiscountMode("nominal")} className={discountMode === "nominal" ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-9" : "border-stone-200 text-stone-700 min-h-9"}>Rp</Button>
                        <Button type="button" size="sm" variant={discountMode === "percent" ? "default" : "outline"} aria-pressed={discountMode === "percent"} onClick={() => setDiscountMode("percent")} className={discountMode === "percent" ? "bg-emerald-800 hover:bg-emerald-900 text-white min-h-9" : "border-stone-200 text-stone-700 min-h-9"}>%</Button>
                      </div>
                      <Input id="discount" inputMode="decimal" value={discountStr} onChange={(e) => setDiscountStr(e.target.value)} placeholder={discountMode === "percent" ? "Contoh: 10" : "Contoh: 25000"} className="border-stone-200" />
                    </div>
                    {discountAmount > 0 && <p className="text-xs text-emerald-700">Potongan: {formatRp(discountAmount)}</p>}
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="deposit" className="text-xs font-medium text-stone-600">Deposit (Rp, bawaan 20% dari sewa)</Label>
                      <Input id="deposit" inputMode="numeric" value={depositManual ?? String(deposit)} onChange={(e) => setDepositManual(e.target.value)} className="border-stone-200" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="amount-paid" className="text-xs font-medium text-stone-600">Uang dibayar (Rp)</Label>
                      <div className="flex gap-2">
                        <Input id="amount-paid" inputMode="numeric" value={paidStr} onChange={(e) => setPaidStr(e.target.value)} placeholder="0" className="border-stone-200" />
                        <Button type="button" variant="outline" onClick={() => setPaidStr(String(billTotal))} className="border-stone-200 text-stone-700 shrink-0" disabled={billTotal <= 0}>
                          Uang Pas
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pecahan uang cepat">
                        {[50000, 100000, 200000].map((amount) => (
                          <Button key={amount} type="button" variant="outline" size="sm" onClick={() => setPaidStr(String(amount))} className="border-stone-200 text-stone-700 min-h-9">
                            {formatRp(amount)}
                          </Button>
                        ))}
                      </div>
                    </div>
                    {paymentMethod !== "cash" && (
                      <div className="space-y-1.5">
                        <Label htmlFor="ref-number" className="text-xs font-medium text-stone-600">Nomor referensi (opsional)</Label>
                        <Input id="ref-number" value={refNumber} onChange={(e) => setRefNumber(e.target.value)} placeholder="Nomor transaksi QRIS/transfer" className="border-stone-200" />
                      </div>
                    )}
                  </div>

                  <dl className="mt-4 space-y-1.5 text-sm border-t border-stone-100 pt-3">
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-600">Total sewa</dt>
                      <dd className="text-stone-900">{formatRp(subtotal)}</dd>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-stone-600">Diskon</dt>
                        <dd className="text-emerald-700">- {formatRp(discountAmount)}</dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-3">
                      <dt className="text-stone-600">Deposit</dt>
                      <dd className="text-stone-900">{formatRp(deposit)}</dd>
                    </div>
                    <div className="flex justify-between gap-3 font-semibold">
                      <dt className="text-stone-900">Total tagihan</dt>
                      <dd className="text-stone-900">{formatRp(billTotal)}</dd>
                    </div>
                    {amountPaid > 0 && change > 0 && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-stone-600">Kembalian</dt>
                        <dd className="text-emerald-700 font-medium">{formatRp(change)}</dd>
                      </div>
                    )}
                    {amountPaid > 0 && shortBy > 0 && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-stone-600">Kurang bayar</dt>
                        <dd className="text-amber-700 font-medium">{formatRp(shortBy)}</dd>
                      </div>
                    )}
                  </dl>

                  {formError && (
                    <p role="alert" className="mt-3 text-sm text-red-600">{formError}</p>
                  )}

                  <Button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting || cartLines.length === 0}
                    className="mt-4 w-full bg-emerald-800 hover:bg-emerald-900 text-white min-h-11"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" /> : null}
                    {submitting ? "Menyimpan..." : "Simpan Transaksi"}
                  </Button>
                  <p className="mt-2 text-xs text-stone-400">Kurang bayar tetap bisa disimpan sebagai pembayaran sebagian.</p>
                </Card>
              </div>
            </div>
          )}
        </div>
      </main>

      {printReceipt && (
        <div className="hidden print:block">
          <ReceiptPreview receipt={printReceipt} settings={settings} />
        </div>
      )}
</div>
  );
}
