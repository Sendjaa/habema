"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, X, CheckCircle, Clock, User, CreditCard, IdCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/lib/supabaseClient";
import { toast } from "sonner";

interface Notification {
  id: string;
  user_id: string | null;
  booking_id: string | null;
  title: string;
  message: string;
  notification_type: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

const POLL_MS = 30000;
const FETCH_TIMEOUT_MS = 15000;
// Setelah N gagal jaringan beruntun, tampilkan 1 peringatan (lalu diam sampai pulih).
const WARN_AFTER_FAILURES = 3;

const isNetworkError = (e: any) =>
  e instanceof TypeError ||
  e?.name === "AbortError" ||
  /failed to fetch|networkerror|load failed|network request failed/i.test(String(e?.message || ""));

export function NotificationsPanel() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const knownIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);
  const inFlight = useRef(false);
  const failures = useRef(0);
  const warned = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const applyPayload = useCallback((data: Notification[], unread: number) => {
    // Toast untuk notifikasi yang benar-benar baru (lewati load pertama).
    if (!firstLoad.current) {
      const fresh = data.filter((n) => !knownIds.current.has(n.id));
      for (const n of fresh.slice(0, 3)) {
        toast.info(n.title, { description: n.message.slice(0, 120) });
      }
    }
    knownIds.current = new Set(data.map((n) => n.id));
    setNotifications(data);
    setUnreadCount(unread);
    firstLoad.current = false;
  }, []);

  const sessionExpired = useCallback((response: Response) => {
    if (response.status !== 401) return false;
    if (mounted.current) router.replace("/admin/login");
    return true;
  }, [router]);

  const fetchNotifications = useCallback(async (silent = false) => {
    // Jangan tumpuk request: polling 30 dtk + refetch realtime/focus bisa
    // berbarengan, apalagi saat dev server (Turbopack) sedang recompile.
    if (inFlight.current) return;
    inFlight.current = true;
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      if (!silent && mounted.current) setLoading(true);
      const res = await fetch("/api/admin/notifications?limit=30", {
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (sessionExpired(res)) return;
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) throw new Error(result?.error || `HTTP ${res.status}`);
      failures.current = 0;
      warned.current = false;
      if (mounted.current) applyPayload(result.data || [], result.unreadCount ?? 0);
    } catch (error: any) {
      if (error?.name === "AbortError") return; // timeout / dibatalkan, abaikan
      if (isNetworkError(error)) {
        // Gagal jaringan sesaat (dev server restart, koneksi putus): jangan
        // banjiri console setiap 30 detik. Peringatkan sekali saja.
        failures.current += 1;
        if (failures.current >= WARN_AFTER_FAILURES && !warned.current) {
          warned.current = true;
          console.warn(
            `[notifications] tidak dapat menjangkau server (${failures.current}x gagal beruntun). ` +
              "Polling tetap berjalan dan akan pulih otomatis.",
          );
        }
        return;
      }
      console.error("[notifications] fetch failed:", error);
    } finally {
      clearTimeout(timeout);
      inFlight.current = false;
      if (!silent && mounted.current) setLoading(false);
    }
  }, [applyPayload, sessionExpired]);

  useEffect(() => {
    fetchNotifications();

    // Realtime: INSERT baru di tabel notifications.
    // Bila tabel belum masuk publikasi realtime, tidak ada event masuk
    // dan polling di bawah tetap menjaga data segar.
    let channel: any = null;
    try {
      channel = supabase
        .channel("admin-notifications")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notifications" },
          () => fetchNotifications(true),
        )
        .subscribe();
    } catch (e) {
      console.warn("[notifications] realtime unavailable, memakai polling:", e);
    }

    const timer = setInterval(() => fetchNotifications(true), POLL_MS);
    const onFocus = () => fetchNotifications(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      if (channel) supabase.removeChannel(channel);
    };
  }, [fetchNotifications]);

  // Close notification panel when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (isOpen &&
          event.target instanceof Element &&
          !event.target.closest('.notification-panel')) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const markAsRead = async (notificationId: string, bookingId?: string | null) => {
    // Optimistic update
    setNotifications(prev =>
      prev.map(n =>
        n.id === notificationId
          ? { ...n, is_read: true, read_at: new Date().toISOString() }
          : n
      )
    );
    setUnreadCount(prev => Math.max(0, prev - 1));
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: notificationId }),
      });
      if (sessionExpired(response)) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (!isNetworkError(error)) console.error("[notifications] mark read failed:", error);
    }
    if (bookingId) {
      setIsOpen(false);
      router.push(`/admin/bookings/${bookingId}`);
    }
  };

  const markAllAsRead = async () => {
    if (unreadCount === 0) return;
    setNotifications(prev =>
      prev.map(n => ({ ...n, is_read: true, read_at: new Date().toISOString() }))
    );
    setUnreadCount(0);
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (sessionExpired(response)) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      toast.success("Semua notifikasi ditandai sebagai dibaca");
    } catch (error) {
      if (!isNetworkError(error)) console.error("[notifications] mark all failed:", error);
    }
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return "-";
    const date = new Date(dateString);
    const now = new Date();
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));

    if (diffInMinutes < 1) return "Baru saja";
    if (diffInMinutes < 60) return `${diffInMinutes} menit lalu`;
    if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)} jam lalu`;
    return date.toLocaleDateString("id-ID");
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case "payment_proof":
        return <CreditCard className="w-4 h-4 text-amber-500" />;
      case "id_verification":
        return <IdCard className="w-4 h-4 text-blue-500" />;
      case "new_booking":
        return <CheckCircle className="w-4 h-4 text-emerald-500" />;
      case "anonymous_booking":
        return <User className="w-4 h-4 text-amber-500" />;
      default:
        return <Bell className="w-4 h-4 text-blue-500" />;
    }
  };

  const getNotificationColor = (notification: Notification) => {
    if (!notification.is_read) return "bg-amber-50 border-amber-200";
    return "bg-white border-gray-200";
  };

  if (loading) {
    return (
      <div className="relative">
        <Button variant="ghost" size="sm" className="relative">
          <Bell className="w-5 h-5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="relative z-50">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setIsOpen(!isOpen)}
        className="relative hover:bg-gray-100 transition-colors"
        aria-label={`Notifications ${unreadCount > 0 ? `(${unreadCount} unread)` : 'No notifications'}`}
      >
        {unreadCount > 0 ? (
          <BellRing className="w-5 h-5 text-amber-600 animate-pulse" />
        ) : (
          <Bell className="w-5 h-5 text-gray-500" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 bg-amber-600 text-white text-xs rounded-full min-w-5 h-5 px-1 flex items-center justify-center">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {isOpen && (
        <Card className="notification-panel absolute right-0 top-12 w-96 max-w-[calc(100vw-2rem)] max-h-96 overflow-hidden shadow-lg border z-[60]">
          <div className="p-4 border-b bg-gray-50">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900">Notifikasi</h3>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={markAllAsRead}
                    className="text-xs"
                  >
                    Tandai semua dibaca
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsOpen(false)}
                  className="h-6 w-6 p-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          <div className="overflow-y-auto max-h-80">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                <Bell className="w-12 h-12 mx-auto mb-2 text-gray-300" />
                <p>Belum ada notifikasi</p>
              </div>
            ) : (
              <div className="divide-y">
                {notifications.map((notification) => (
                  <div
                    key={notification.id}
                    className={`p-4 cursor-pointer transition-colors ${getNotificationColor(notification)}`}
                    onClick={() => !notification.is_read && markAsRead(notification.id, notification.booking_id)}
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-1">
                        {getNotificationIcon(notification.notification_type || '')}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <p className="font-medium text-gray-900 text-sm truncate">
                            {notification.title}
                          </p>
                          {!notification.is_read && (
                            <div className="w-2 h-2 bg-amber-500 rounded-full flex-shrink-0" />
                          )}
                        </div>
                        <p className="text-gray-600 text-sm mb-2">
                          {notification.message}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <Clock className="w-3 h-3" />
                          <span>{formatDate(notification.created_at)}</span>
                          {notification.booking_id && (
                            <>
                              <span>•</span>
                              <span className="font-mono">
                                #{notification.booking_id.slice(0, 8)}
                              </span>
                            </>
                          )}
                        </div>
                        {notification.booking_id && (
                          <Badge
                            variant="outline"
                            className="mt-2 text-[10px] cursor-pointer hover:bg-emerald-50"
                            onClick={(e) => {
                              e.stopPropagation();
                              markAsRead(notification.id, notification.booking_id);
                            }}
                          >
                            Buka booking →
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
