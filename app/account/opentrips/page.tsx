"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Mountain } from "lucide-react";
import { EmptyState } from "@/components/account/empty-state";
import { Button } from "@/components/ui/button";

type Booking = {
  id: string;
  booking_code: string;
  booking_status: string;
  payment_status: string;
  total_price: number;
  expires_at: string | null;
  trip: { title: string } | null;
  payments: { amount: number; status: string; scheme: "dp" | "lunas" | null }[];
};

const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export default function OpentripsHistoryPage() {
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [paying, setPaying] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/ot-bookings?page=${page}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Riwayat Open Trip gagal dimuat.");
        const result = await response.json();
        setBookings(result.data);
        setTotalPages(result.pagination.totalPages);
      } catch {
        if (!controller.signal.aborted) setLoadError("Riwayat Open Trip gagal dimuat.");
      }
    }
    void load();
    return () => controller.abort();
  }, [page]);

  async function startPayment(bookingId: string, method: "dp" | "lunas") {
    setPaying(bookingId);
    setPaymentError("");
    try {
      const response = await fetch("/api/ot-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, method }),
      });
      const result = await response.json();
      if (!response.ok || !result.redirect_url) throw new Error(result.error || "Pembayaran gagal dimulai.");
      window.location.assign(result.redirect_url);
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Pembayaran gagal dimulai.");
      setPaying(null);
    }
  }

  function showPage(nextPage: number) {
    setLoadError("");
    setBookings(null);
    setPage(nextPage);
  }
  return (
    <div className="min-h-screen bg-[#F7F7F5]">
      <div className="bg-white border-b border-stone-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
          <button
            onClick={() => router.push("/account")}
            className="flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-700 mb-3"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Akun
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-stone-900">Open Trip</h1>
          <p className="text-sm text-stone-500 mt-0.5">Riwayat pendaftaran open trip</p>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {loadError && <p role="alert">{loadError}</p>}
        {!loadError && !bookings && <p role="status">Memuat riwayat Open Trip…</p>}
        {paymentError && <p role="alert" className="mb-4 text-sm text-red-700">{paymentError}</p>}
        {bookings?.length === 0 && <div className="bg-white rounded-2xl border border-stone-100 shadow-sm">
          <EmptyState
            icon={Mountain}
            title="Belum ada riwayat open trip"
            desc="Booking Open Trip Anda akan tampil di sini."
            action={
              <button
                onClick={() => router.push("/opentrip")}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors"
              >
                Jelajahi Open Trip
              </button>
            }
          />
        </div>}
        <ul className="space-y-3">
          {bookings?.map((booking) => {
            const activePayment = booking.payments.find((payment) => ["pending", "processing"].includes(payment.status));
            const paid = booking.payments.filter((payment) => payment.status === "completed")
              .reduce((sum, payment) => sum + Number(payment.amount), 0);
            const balance = Math.max(0, Math.round(booking.total_price) - paid);
            const pending = booking.booking_status === "pending" && (!booking.expires_at || Date.parse(booking.expires_at) > Date.now());
            const canPay = ["pending", "failed", "partial"].includes(booking.payment_status) && (pending || booking.booking_status === "confirmed");
            const needsReview = ["expired", "cancelled"].includes(booking.booking_status) && paid > 0;
            return (
              <li key={booking.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-100 bg-white p-5 shadow-sm">
                <div>
                  <p className="text-xs text-stone-500">{booking.booking_code}</p>
                  <h2 className="font-semibold text-stone-900">{booking.trip?.title || "Open Trip"}</h2>
                  <p className="text-sm text-stone-600">
                    {needsReview ? "Pembayaran diterima. Hubungi admin untuk konfirmasi booking." :
                      booking.payment_status === "paid" ? "Lunas" :
                      booking.payment_status === "refunded" ? "Dana dikembalikan" :
                      canPay ? `Sisa tagihan ${rupiah.format(balance)}` : "Booking tidak aktif"}
                  </p>
                </div>
                {canPay && <div className="flex flex-wrap gap-2">
                  {!activePayment && paid === 0 && balance > 0 && (
                    <Button variant="outline" disabled={paying !== null} onClick={() => startPayment(booking.id, "dp")}>Bayar DP</Button>
                  )}
                  <Button disabled={paying !== null} onClick={() => startPayment(booking.id, activePayment?.scheme ?? "lunas")}>
                    {paying === booking.id ? "Membuka pembayaran…" : activePayment ? "Lanjutkan pembayaran" : balance === 0 ? "Konfirmasi booking" : "Bayar sisa tagihan"}
                  </Button>
                </div>}
              </li>
            );
          })}
        </ul>
        {totalPages > 1 && <nav aria-label="Halaman riwayat" className="mt-4 flex gap-2">
          <Button variant="outline" disabled={page <= 1} onClick={() => showPage(page - 1)}>Sebelumnya</Button>
          <Button variant="outline" disabled={page >= totalPages} onClick={() => showPage(page + 1)}>Berikutnya</Button>
        </nav>}
      </div>
    </div>
  );
}
