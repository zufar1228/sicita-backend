// src/utils/email.util.js
import nodemailer from "nodemailer";
// Impor konfigurasi email dari server.config.js agar terpusat
import {
  EMAIL_HOST,
  EMAIL_PORT,
  EMAIL_USER,
  EMAIL_PASS,
  EMAIL_FROM,
} from "../config/server.config.js";

// Buat transporter Nodemailer
// Konfigurasi ini sebaiknya hanya dibuat sekali saat aplikasi start,
// tapi untuk utilitas sederhana, kita bisa buat di sini.
const transporter = nodemailer.createTransport({
  host: EMAIL_HOST,
  port: Number(EMAIL_PORT || 587), // Pastikan port adalah angka
  secure: Number(EMAIL_PORT || 587) === 465, // true untuk 465, false untuk port lain (seperti 587 dengan STARTTLS)
  auth: {
    user: EMAIL_USER,
    pass: EMAIL_PASS,
  },
  // Untuk Gmail, Anda mungkin perlu tambahan opsi jika ada masalah koneksi:
  // tls: {
  //   rejectUnauthorized: false // HANYA UNTUK DEVELOPMENT JIKA ADA MASALAH SSL/TLS
  // }
});

/**
 * Mengirim email.
 * @param {string} to - Alamat email penerima.
 * @param {string} subject - Subjek email.
 * @param {string} text - Isi email dalam format teks polos.
 * @param {string} html - Isi email dalam format HTML.
 * @returns {Promise<void>}
 */
export const sendEmail = async ({ to, subject, text, html }) => {
  if (!EMAIL_USER || !EMAIL_PASS) {
    console.error(
      "Email LDP atau kredensial tidak dikonfigurasi. Email tidak akan dikirim."
    );
    // Di produksi, Anda mungkin ingin melempar error atau memiliki fallback.
    // Untuk pengembangan, kita log error dan lanjutkan agar aplikasi tidak crash jika email tidak disetup.
    return Promise.resolve(); // Atau Promise.reject(new Error("Email config missing"));
  }

  const mailOptions = {
    from: EMAIL_FROM, // Alamat pengirim
    to: to, // Daftar penerima
    subject: subject, // Baris subjek
    text: text, // Isi teks polos
    html: html, // Isi HTML
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("Email terkirim: %s", info.messageId);
    // Preview URL: %s', nodemailer.getTestMessageUrl(info)); // Hanya untuk Ethereal
  } catch (error) {
    console.error("Gagal mengirim email:", error);
    // Pertimbangkan untuk melempar error ini agar bisa ditangani oleh pemanggil
    // throw new Error(`Gagal mengirim email: ${error.message}`);
  }
};
