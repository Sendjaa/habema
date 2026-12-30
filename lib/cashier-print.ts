// Pengaturan struk kasir + pencetakan Bluetooth (ESC/POS).
// Pengaturan disimpan per perangkat di localStorage, bukan di database:
// printer dan rekening kasir memang melekat pada meja kasir tertentu.

export interface CashierSettings {
  paper: "80" | "58";
  auto_print: boolean;
  shop_name: string;
  shop_sub: string;
  shop_address: string;
  default_rental_days: number;
  footer: string;
  transfer_bank: string;
  transfer_account_number: string;
  transfer_account_name: string;
  bluetooth_device_id: string;
  bluetooth_device_name: string;
}

export const DEFAULT_CASHIER_SETTINGS: CashierSettings = {
  paper: "80",
  auto_print: false,
  shop_name: "HABEMA",
  shop_sub: "Rental Alat Outdoor",
  shop_address: "",
  default_rental_days: 1,
  footer: "Terima kasih sudah menyewa di Habema.",
  transfer_bank: "",
  transfer_account_number: "",
  transfer_account_name: "",
  bluetooth_device_id: "",
  bluetooth_device_name: "",
};

const SETTINGS_KEY = "habema-cashier-settings-v1";

export function loadCashierSettings(): CashierSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_CASHIER_SETTINGS };
    return { ...DEFAULT_CASHIER_SETTINGS, ...(JSON.parse(raw) as Partial<CashierSettings>) };
  } catch {
    return { ...DEFAULT_CASHIER_SETTINGS };
  }
}

export function saveCashierSettings(settings: CashierSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

export interface ReceiptData {
  booking: { id: string };
  items: Array<{
    equipment_id: string;
    name: string;
    quantity: number;
    unit_price?: number;
    subtotal: number;
  }>;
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

export const formatRp = (n: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n || 0);

export const CASHIER_RECEIPT_NOTES_MARKER = "\nCatatan struk: ";

export function parseCashierBookingNote(value: string) {
  const markerIndex = value.indexOf(CASHIER_RECEIPT_NOTES_MARKER);
  if (markerIndex >= 0) {
    return {
      metadata: value.slice(0, markerIndex),
      notes: value.slice(markerIndex + CASHIER_RECEIPT_NOTES_MARKER.length).trim(),
    };
  }

  // Struk lama menyimpan catatan langsung setelah info pembayaran dan referensi.
  const metadata = value.match(/^\[KASIR\] [^;\n]+?, dibayar Rp[\d.]+(?:; kembalian Rp[\d.]+(?=; |$))?(?:; diskon Rp[\d.]+(?=; |$))?(?:; ref [^;\n]+)?(?=; |$)/)?.[0] || "";
  return { metadata, notes: value.slice(metadata.length).replace(/^; /, "").trim() };
}

export function formatCashierRentalDate(value: string, month: "2-digit" | "short" = "2-digit") {
  return new Date(value).toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: month === "short" ? "numeric" : "2-digit",
    month,
    year: "numeric",
  });
}

// =====================================================================
// ESC/POS (Bluetooth direct)
// =====================================================================

const ESC = 0x1b;
const GS = 0x1d;

function asciiBytes(text: string): number[] {
  const clean = text.replace(/[^\x20-\x7E\x0A]/g, "");
  return Array.from(clean).map((c) => c.charCodeAt(0));
}

function wrapText(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > width) {
      if (current) lines.push(current);
      for (let i = 0; i < word.length; i += width) lines.push(word.slice(i, i + width));
      current = "";
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function rowBytes(label: string, value: string, width: number): number[] {
  const gap = Math.max(1, width - label.length - value.length);
  return asciiBytes(`${label}${" ".repeat(gap)}${value}\n`);
}

// Logo Habema sebagai raster GS v 0 (hitam putih) untuk printer thermal.
// Digambar di canvas lalu di-threshold, dipusatkan dengan padding byte
// kiri/kanan selebar halaman printer (58mm = 384 titik, 80mm = 576 titik).
async function loadLogoRaster(paper: "80" | "58"): Promise<number[] | null> {
  try {
    if (typeof document === "undefined") return null;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Logo gagal dimuat"));
      img.src = "/images/habema_logo_orange.png";
    });
    if (!img.naturalWidth || !img.naturalHeight) return null;

    const targetWidth = paper === "58" ? 240 : 320;
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = Math.max(1, Math.round((targetWidth * img.naturalHeight) / img.naturalWidth));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

    const printerBytesPerRow = paper === "58" ? 48 : 72;
    const logoBytesPerRow = Math.ceil(targetWidth / 8);
    const leftPad = Math.max(0, Math.floor((printerBytesPerRow - logoBytesPerRow) / 2));
    const rightPad = Math.max(0, printerBytesPerRow - logoBytesPerRow - leftPad);

    const out: number[] = [
      GS, 0x76, 0x30, 0x00,
      printerBytesPerRow & 0xff, (printerBytesPerRow >> 8) & 0xff,
      canvas.height & 0xff, (canvas.height >> 8) & 0xff,
    ];
    for (let y = 0; y < canvas.height; y++) {
      for (let p = 0; p < leftPad; p++) out.push(0);
      for (let byteIdx = 0; byteIdx < logoBytesPerRow; byteIdx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = byteIdx * 8 + bit;
          if (x >= canvas.width) break;
          const i = (y * canvas.width + x) * 4;
          const alpha = pixels[i + 3];
          const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
          if (alpha > 100 && lum < 210) byte |= 0x80 >> bit;
        }
        out.push(byte);
      }
      for (let p = 0; p < rightPad; p++) out.push(0);
    }
    return out;
  } catch {
    return null;
  }
}

export function buildEscPosBytes(
  receipt: ReceiptData,
  settings: CashierSettings,
  logoRaster?: number[] | null,
): Uint8Array {
  const width = settings.paper === "58" ? 32 : 48;
  const bytes: number[] = [];
  const push = (...b: number[]) => bytes.push(...b);
  const text = (s: string) => push(...asciiBytes(s));

  push(ESC, 0x40); // init printer
  push(ESC, 0x61, 1); // align center
  if (logoRaster && logoRaster.length > 0) push(...logoRaster);
  push(ESC, 0x45, 1); // bold on
  text(`${(settings.shop_name || "HABEMA").toUpperCase()}\n`);
  push(ESC, 0x45, 0); // bold off
  text(`${settings.shop_sub || "Rental Alat Outdoor"}\n`);
  if (settings.shop_address && settings.shop_address.trim()) {
    for (const line of wrapText(settings.shop_address.trim(), width)) text(`${line}\n`);
  }
  push(ESC, 0x61, 0); // align left
  text(`${"-".repeat(width)}\n`);
  const dateText = receipt.created_at
    ? new Date(receipt.created_at).toLocaleString("id-ID", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  text(`No. ${receipt.booking.id.slice(0, 8)}${dateText ? `  ${dateText}` : ""}\n`);
  text(`Pelanggan: ${receipt.customer_name}\n`);
  text(`Bayar: ${receipt.payment_label}\n`);
  if (receipt.start_date) push(...rowBytes("Sewa", formatCashierRentalDate(receipt.start_date), width));
  if (receipt.end_date) push(...rowBytes("Pengembalian", formatCashierRentalDate(receipt.end_date), width));
  text(`${"-".repeat(width)}\n`);

  for (const item of receipt.items) {
    for (const line of wrapText(item.name, width)) text(`${line}\n`);
    const unit = item.unit_price || (item.quantity > 0 ? Math.round(item.subtotal / item.quantity) : 0);
    push(...rowBytes(`${item.quantity} x ${formatRp(unit)}`, formatRp(item.subtotal), width));
  }

  text(`${"-".repeat(width)}\n`);
  push(...rowBytes(`Sewa ${receipt.rental_days} hari`, "", width));
  push(...rowBytes("Subtotal", formatRp(receipt.subtotal), width));
  if (receipt.discount_amount > 0) push(...rowBytes("Diskon", `- ${formatRp(receipt.discount_amount)}`, width));
  push(...rowBytes("Deposit", formatRp(receipt.deposit_amount), width));
  push(ESC, 0x45, 1);
  push(...rowBytes("TOTAL", formatRp(receipt.bill_total), width));
  push(ESC, 0x45, 0);
  push(...rowBytes("Dibayar", formatRp(receipt.amount_paid), width));
  push(...rowBytes("Kembalian", formatRp(receipt.change), width));
  text(`${"-".repeat(width)}\n`);

  const notes = receipt.notes?.trim();
  if (notes) {
    text("Catatan:\n");
    for (const paragraph of notes.split(/\r?\n/)) {
      for (const line of wrapText(paragraph, width)) text(`${line}\n`);
    }
    text(`${"-".repeat(width)}\n`);
  }

  push(ESC, 0x61, 1); // align center for footer
  for (const line of wrapText(settings.footer || "Terima kasih sudah menyewa di Habema.", width)) text(`${line}\n`);
  text(`Mohon kembalikan alat sesuai tanggal sewa.\n`);
  push(ESC, 0x61, 0);

  text("\n\n\n");
  push(GS, 0x56, 66, 0); // feed + cut (umum di printer thermal modern)
  return new Uint8Array(bytes);
}

const BLE_SERVICE_CANDIDATES = [
  "0000ff00-0000-1000-8000-00805f9b34fb", // modul BLE umum printer thermal
  "00001101-0000-1000-8000-00805f9b34fb", // SPP
];
const BLE_CHAR_PREFERENCE = ["0000ff02-0000-1000-8000-00805f9b34fb"];

type BluetoothLike = {
  requestDevice: (options: Record<string, unknown>) => Promise<any>;
  getDevices?: () => Promise<any[]>;
};

function bluetoothApi(): BluetoothLike {
  const nav = navigator as unknown as { bluetooth?: BluetoothLike };
  if (!nav.bluetooth) {
    throw new Error("Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome/Edge dengan HTTPS atau localhost.");
  }
  return nav.bluetooth;
}

export function isBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

// Koneksi persisten dalam satu sesi halaman: setelah printer dipilih
// sekali, perangkat dan karakteristik tulisnya dipakai ulang untuk semua
// cetak berikutnya tanpa dialog pilih perangkat lagi. Cache hanya hidup
// selama halaman terbuka, itu batas keamanan Web Bluetooth.
let cachedDevice: any = null;
let cachedCharacteristic: any = null;

function clearBluetoothCache() {
  cachedDevice = null;
  cachedCharacteristic = null;
}

async function enumerateWritableCharacteristic(device: any): Promise<any> {
  const server = device.gatt;
  if (!server) throw new Error("Printer tidak punya GATT. Pastikan printer Bluetooth thermal yang didukung.");
  if (!server.connected) await server.connect();

  const services: any[] = await server.getPrimaryServices();
  let fallback: any = null;
  for (const service of services) {
    const chars: any[] = await service.getCharacteristics();
    for (const chr of chars) {
      const props = chr.properties || {};
      const writable = props.writeWithoutResponse || props.write;
      if (!writable) continue;
      if (BLE_CHAR_PREFERENCE.includes(String(chr.uuid).toLowerCase())) return chr;
      if (!fallback) fallback = chr;
    }
  }
  if (!fallback) throw new Error("Karakteristik tulis printer tidak ditemukan. Printer ini mungkin tidak mendukung Web Bluetooth.");
  return fallback;
}

async function getWritableCharacteristic(device: any): Promise<any> {
  if (cachedDevice && cachedDevice.id === device.id && cachedCharacteristic) {
    if (device.gatt && !device.gatt.connected) await device.gatt.connect();
    return cachedCharacteristic;
  }
  const chr = await enumerateWritableCharacteristic(device);
  cachedDevice = device;
  cachedCharacteristic = chr;
  return chr;
}

async function pickPrinter(settings: CashierSettings): Promise<any> {
  const bluetooth = bluetoothApi();
  // Perangkat yang pernah diizinkan bisa disambung ulang tanpa dialog.
  if (settings.bluetooth_device_id && bluetooth.getDevices) {
    try {
      const devices = await bluetooth.getDevices();
      const found = devices.find((d: any) => d.id === settings.bluetooth_device_id);
      if (found) return found;
    } catch {}
  }
  return bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_SERVICE_CANDIDATES,
  });
}

async function writeBytes(chr: any, data: Uint8Array) {
  const chunkSize = 128;
  for (let i = 0; i < data.length; i += chunkSize) {
    const chunk = data.slice(i, i + chunkSize);
    if (chr.properties?.writeWithoutResponse && chr.writeValueWithoutResponse) {
      await chr.writeValueWithoutResponse(chunk);
    } else {
      await chr.writeValue(chunk);
    }
    // Printer BLE murah butuh jeda kecil antar potongan.
    await new Promise((r) => setTimeout(r, 12));
  }
}

// Hubungkan printer (memilih lewat dialog browser) tanpa mencetak.
// Dipakai halaman Pengaturan untuk menyimpan perangkat kasir. Hasilnya
// langsung masuk cache sesi, jadi cetak berikutnya tidak memilih lagi.
export async function connectBluetoothPrinter(
  settings: CashierSettings,
): Promise<{ id: string; name: string }> {
  const fresh: CashierSettings = { ...settings, bluetooth_device_id: "", bluetooth_device_name: "" };
  const device = await pickPrinter(fresh);
  await getWritableCharacteristic(device);
  return { id: device.id, name: device.name || "Printer Bluetooth" };
}

async function resolvePrinter(settings: CashierSettings): Promise<any> {
  // Urutan otomatis tanpa dialog: cache sesi, lalu perangkat tersimpan
  // lewat getDevices(). Dialog pilih perangkat hanya sebagai jalan terakhir.
  if (cachedDevice && (!settings.bluetooth_device_id || cachedDevice.id === settings.bluetooth_device_id)) {
    return cachedDevice;
  }
  return pickPrinter(settings);
}

// Cetak langsung ke printer thermal lewat Bluetooth. Setelah printer
// pernah terhubung, cetak berikutnya otomatis tanpa menyandingkan lagi;
// bila koneksi putus di tengah, dicoba sambung ulang satu kali.
export async function printReceiptBluetooth(receipt: ReceiptData, settings: CashierSettings): Promise<void> {
  const device = await resolvePrinter(settings);
  if (settings.bluetooth_device_id !== device.id) {
    saveCashierSettings({
      ...settings,
      bluetooth_device_id: device.id,
      bluetooth_device_name: device.name || "Printer Bluetooth",
    });
  }
  const logoRaster = await loadLogoRaster(settings.paper);
  const bytes = buildEscPosBytes(receipt, settings, logoRaster);

  try {
    const chr = await getWritableCharacteristic(device);
    await writeBytes(chr, bytes);
  } catch (firstError) {
    // Koneksi putus: bersihkan cache, sambungkan ulang perangkat yang sama
    // (tanpa dialog), lalu cetak ulang satu kali.
    clearBluetoothCache();
    try {
      const chr = await getWritableCharacteristic(device);
      await writeBytes(chr, bytes);
    } catch {
      clearBluetoothCache();
      throw firstError;
    }
  }
}

export async function printTestBluetooth(settings: CashierSettings): Promise<void> {
  const now = new Date().toISOString();
  await printReceiptBluetooth(
    {
      booking: { id: "tes-koneksi" },
      items: [{ equipment_id: "tes", name: "Tes Koneksi Printer", quantity: 1, unit_price: 0, subtotal: 0 }],
      rental_days: 1,
      subtotal: 0,
      discount_amount: 0,
      deposit_amount: 0,
      bill_total: 0,
      amount_paid: 0,
      change: 0,
      customer_name: "Kasir Habema",
      payment_label: "Tes",
      created_at: now,
    },
    settings,
  );
}
