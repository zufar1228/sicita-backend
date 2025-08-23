// src/config/server.config.js
export const PORT = process.env.PORT || 5000;

export const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
export const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
export const VAPID_SUBJECT = process.env.VAPID_SUBJECT;

export const RAINFALL_THRESHOLD_NO_RAIN_MAX = 50; // Nilai di bawah atau sama dengan ini = Tidak Hujan
export const RAINFALL_THRESHOLD_LIGHT_RAIN_MAX = 1000; // Nilai di atas NO_RAIN_MAX hingga ini = Hujan Ringan
export const RAINFALL_THRESHOLD_MODERATE_RAIN_MAX = 2500; // Nilai di atas LIGHT_RAIN_MAX hingga ini = Hujan Sedang

// Global alert thresholds (fallback)
export const ALERT_WATER_LEVEL_PERCENTAGE_THRESHOLD = 0.8; // 80%
export const ABSOLUTE_WATER_LEVEL_ALERT_THRESHOLD_CM = 200; // 200cm

// Frontend URLs for CORS
// Pastikan FRONTEND_URL dan FRONTEND_IP_URL ada di .env Anda
// Jika tidak, Anda bisa hardcode di sini untuk dev, tapi .env lebih baik
export const ALLOWED_ORIGINS = [
  process.env.FRONTEND_URL || "http://localhost:3000", // Default jika tidak ada di .env
  process.env.FRONTEND_IP_URL, // Bisa undefined jika tidak diset, akan difilter nanti
].filter(Boolean); // Filter undefined/null values

// Socket.IO CORS (bisa sama atau lebih spesifik)
export const SOCKET_IO_CORS_ORIGINS =
  ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : "*";

// --- THRESHOLD UNTUK DETEKSI PERANGKAT OFFLINE ---
// Jika perangkat tidak mengirim data selama durasi ini (dalam detik), dianggap offline
export const DEVICE_OFFLINE_THRESHOLD_SECONDS = 840; // Contoh: 5 menit (300 detik)
// Interval pengecekan status perangkat offline (dalam milidetik)
export const DEVICE_STATUS_CHECK_INTERVAL_MS = 60000; // Contoh: Setiap 1 menit (60000 ms)

export const JWT_SECRET =
  process.env.JWT_SECRET || "your-very-strong-and-secret-jwt-key-replace-this";
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "1h"; // Token berlaku 1 jam

if (
  process.env.NODE_ENV !== "test" &&
  JWT_SECRET === "your-very-strong-and-secret-jwt-key-replace-this"
) {
  console.warn(
    "PERINGATAN: JWT_SECRET menggunakan nilai default yang tidak aman. Harap set di file .env!"
  );
}

export const EMAIL_HOST = process.env.EMAIL_HOST;
export const EMAIL_PORT = process.env.EMAIL_PORT;
export const EMAIL_USER = process.env.EMAIL_USER;
export const EMAIL_PASS = process.env.EMAIL_PASS;
export const EMAIL_FROM =
  process.env.EMAIL_FROM || '"Sistem Pemantauan Banjir" <no-reply@example.com>';
export const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000"; // URL frontend untuk mengirim email
export const RAPID_RISE_THRESHOLD_CM_PER_MINUTE = 5;

// Nilai pH
export const PH_CRITICAL_LOW = 5.5;
export const PH_POOR_LOW = 6.5;
export const PH_GOOD_LOW = 6.5; // Sama dengan POOR_LOW untuk batas bawah "Baik"
export const PH_GOOD_HIGH = 8.5;
export const PH_POOR_HIGH = 9.5;
export const PH_CRITICAL_HIGH = 9.5; // Sama dengan POOR_HIGH untuk batas atas "Kritis"

// Nilai Turbidity (NTU)
export const TURBIDITY_GOOD_MAX = 25; // <= 25 NTU
export const TURBIDITY_MODERATE_MAX = 100; // > 25 dan <= 100 NTU
export const TURBIDITY_POOR_MAX = 300; // > 100 dan <= 300 NTU
// Di atas TURBIDITY_POOR_MAX dianggap Kritis/Sangat Keruh
