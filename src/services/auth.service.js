// src/services/auth.service.js
import { userModel } from "../models/user.model.js";
import { passwordResetRequestModel } from "../models/passwordResetRequest.model.js";
import { sendEmail } from "../utils/email.util.js";
import { FRONTEND_URL } from "../config/server.config.js";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { JWT_SECRET, JWT_EXPIRES_IN } from "../config/server.config.js";
import { pool } from "../config/database.config.js";
import argon2 from "argon2";
import { OAuth2Client } from "google-auth-library";
const googleClient = new OAuth2Client();
class AuthError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const authService = {
  // Fungsi register tetap sama, karena is_active dihandle oleh DB default
  async register(userData) {
    const { username, email, password } = userData;
    if (!username || !email || !password) {
      throw new AuthError("Username, email, and password are required.", 400);
    }
    // Validasi tambahan (jika ada)

    try {
      let existingUser = await userModel.findByEmail(email);
      if (existingUser) {
        throw new AuthError("Email already registered.", 409);
      }
      existingUser = await userModel.findByUsername(username);
      if (existingUser) {
        throw new AuthError("Username already taken.", 409);
      }

      // userModel.create sekarang akan menghasilkan user dengan is_active=false dari DB
      const newUser = await userModel.create({
        username,
        email,
        password,
        role: "user",
      });
      const { password_hash, ...userWithoutPassword } = newUser;
      return userWithoutPassword; // Mengembalikan user termasuk status is_active
    } catch (error) {
      if (error.message.includes("already exists")) {
        throw new AuthError(error.message, 409);
      }
      console.error("[AuthService] Error during registration:", error);
      throw new AuthError(
        error.message || "Registration failed due to an internal error.",
        500
      );
    }
  },

  async login(credentials) {
    const { emailOrUsername, password } = credentials;
    if (!emailOrUsername || !password) {
      throw new AuthError("Email/Username and password are required.", 400);
    }

    let user = await userModel.findByEmail(emailOrUsername);
    if (!user) {
      user = await userModel.findByUsername(emailOrUsername);
    }

    if (!user) {
      throw new AuthError(
        "Kredensial tidak valid. Pengguna tidak ditemukan.",
        401
      );
    }

    const isPasswordValid = await userModel.verifyPassword(
      password,
      user.password_hash
    );
    if (!isPasswordValid) {
      throw new AuthError("Kredensial tidak valid. Password salah.", 401);
    }

    // --- PENGECEKAN BARU UNTUK STATUS AKTIF ---
    if (!user.is_active) {
      throw new AuthError(
        "Akun Anda belum aktif atau sedang menunggu persetujuan admin. Silakan hubungi administrator.",
        403 // 403 Forbidden - akses ditolak karena status akun
      );
    }
    // --- AKHIR PENGECEKAN BARU ---

    const payload = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    const { password_hash, ...userWithoutPassword } = user;
    return { user: userWithoutPassword, token };
  },
  async verifyGoogleTokenAndLogin(idToken) {
    try {
      console.log(
        "SERVER IS VERIFYING WITH AUDIENCE:",
        process.env.GOOGLE_ANDROID_CLIENT_ID
      );
      // 1. Verifikasi token menggunakan library Google
      const ticket = await googleClient.verifyIdToken({
        idToken: idToken,
        // Pastikan Anda menambahkan GOOGLE_ANDROID_CLIENT_ID di file .env
        audience: process.env.GOOGLE_ANDROID_CLIENT_ID,
      });

      const googlePayload = ticket.getPayload();

      // 2. Jika token tidak valid, library akan melempar error.
      // Jika valid, buat objek 'oauthProfile' yang kompatibel dengan fungsi Anda yang sudah ada.
      const oauthProfile = {
        email: googlePayload.email,
        name: googlePayload.name,
        provider: "google",
        providerAccountId: googlePayload.sub, // 'sub' adalah ID unik pengguna Google
        image: googlePayload.picture,
      };

      // 3. Panggil fungsi handleOAuthUser yang sudah ada dengan profil yang sudah terverifikasi.
      // Ini adalah cara terbaik untuk menggunakan kembali logika Anda.
      console.log(
        `[Auth Service] Verified Google Token for ${oauthProfile.email}. Handing off to OAuth handler.`
      );
      return this.handleOAuthUser(oauthProfile);
    } catch (error) {
      // Tangkap error dari googleClient.verifyIdToken (misal: token kedaluwarsa/tidak valid)
      console.error(
        "[AuthService] Google ID Token verification failed:",
        error.message
      );
      // Bungkus sebagai AuthError agar konsisten dengan sistem Anda
      throw new AuthError("Token Google tidak valid atau kedaluwarsa.", 401);
    }
  },

  /**
   * Menangani pengguna yang diautentikasi melalui OAuth provider.
   * Mencari pengguna berdasarkan providerAccountId, lalu email.
   * Jika tidak ada, buat pengguna baru. Jika ada via email, link akunnya.
   * @param {Object} oauthProfile - Data profil dari provider OAuth.
   * @param {string} oauthProfile.email
   * @param {string} oauthProfile.name - (Username atau nama lengkap)
   * @param {string} oauthProfile.provider - (e.g., 'google')
   * @param {string} oauthProfile.providerAccountId - ID unik dari provider
   * @param {string} [oauthProfile.image] - URL gambar profil (opsional)
   * @returns {Promise<Object>} Objek berisi { user, token }
   */
  async handleOAuthUser(oauthProfile) {
    const { email, name, provider, providerAccountId } = oauthProfile;

    if (!email || !provider || !providerAccountId) {
      throw new AuthError(
        "Data profil OAuth tidak lengkap (email, provider, providerAccountId diperlukan).",
        400
      );
    }

    try {
      // 1. Coba cari berdasarkan provider dan providerAccountId
      let user = await userModel.findByProviderAccountId(
        provider,
        providerAccountId
      );

      if (user) {
        console.log(
          `[Auth Service] OAuth User found by provider ID: ${user.username} (ID: ${user.id})`
        );
        if (!user.is_active) {
          // Jika pengguna OAuth ditemukan tapi tidak aktif (seharusnya jarang terjadi jika OAuth langsung aktif)
          throw new AuthError(
            "Akun OAuth Anda ditemukan tetapi saat ini tidak aktif. Hubungi admin.",
            403
          );
        }
        // Pengguna ditemukan dan aktif, lanjutkan untuk membuat token
      } else {
        // 2. Jika tidak ketemu via provider ID, coba cari berdasarkan email
        const userByEmail = await userModel.findByEmail(email);

        if (userByEmail) {
          console.log(
            `[Auth Service] User found by email (${email}) with ID: ${userByEmail.id}, provider: ${userByEmail.provider}`
          );
          // Pengguna dengan email ini sudah ada.
          // Cek apakah bisa di-link (misalnya, jika akun email tersebut adalah 'credentials' dan belum ter-link)
          if (
            (userByEmail.provider === "credentials" ||
              userByEmail.provider === null) &&
            !userByEmail.provider_account_id
          ) {
            console.log(
              `[Auth Service] Linking ${provider} account to existing email-based user ID: ${userByEmail.id}`
            );
            user = await userModel.linkOAuthAccount(
              userByEmail.id,
              provider,
              providerAccountId
            );
            if (!user) {
              // Gagal link, mungkin karena akun userByEmail sudah terlink dengan provider lain atau provider_account_id sudah digunakan (dicegah unique constraint)
              throw new AuthError(
                `Gagal menautkan akun ${provider}. Email mungkin sudah tertaut dengan akun ${provider} lain atau ada konflik data.`,
                409
              );
            }
            // Akun berhasil ditautkan, dan linkOAuthAccount seharusnya sudah mengaktifkannya jika belum.
          } else if (
            userByEmail.provider === provider &&
            userByEmail.provider_account_id === providerAccountId
          ) {
            // Ini adalah kasus di mana findByProviderAccountId seharusnya sudah menemukan user,
            // tapi sebagai redundant check, jika cocok, ini user yang sama.
            user = userByEmail;
            if (!user.is_active) {
              throw new AuthError(
                "Akun OAuth Anda ditemukan tetapi saat ini tidak aktif. Hubungi admin.",
                403
              );
            }
          } else {
            // Email ada, tapi terdaftar dengan provider yang sama dengan ID berbeda, atau provider berbeda. Ini konflik.
            throw new AuthError(
              `Email ${email} sudah terdaftar dengan metode login atau akun ${provider} yang berbeda.`,
              409
            );
          }
        } else {
          // 3. Jika tidak ada pengguna dengan email tersebut, JANGAN BUAT PENGGUNA BARU.
          // Sebaliknya, lempar error bahwa akun tidak dikenali.
          console.log(
            `[Auth Service] No existing user found for email ${email} or ${provider} ID ${providerAccountId}. OAuth user creation is restricted.`
          );
          throw new AuthError(
            `Akun Google Anda tidak terdaftar di sistem kami atau belum ditautkan. Silakan hubungi administrator atau daftar melalui metode lain jika tersedia.`,
            403
          ); // 403 Forbidden atau 401 Unauthorized
        }
      }

      // Jika kita sampai di sini, berarti 'user' adalah objek pengguna yang valid dan aktif
      if (!user || !user.is_active) {
        // Pengecekan akhir, seharusnya sudah ditangani di atas
        throw new AuthError(
          "Login OAuth gagal: Pengguna tidak ditemukan atau tidak aktif.",
          401
        );
      }

      console.log(
        `[Auth Service] User ${user.username} (ID: ${user.id}) authenticated via ${provider}. Generating backend token.`
      );
      // Buat JWT untuk sesi backend kita
      const payload = {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        provider: user.provider,
      };
      const token = jwt.sign(payload, JWT_SECRET, {
        expiresIn: JWT_EXPIRES_IN,
      });

      const { password_hash, ...userWithoutPassword } = user;
      return { user: userWithoutPassword, token };
    } catch (error) {
      console.error(
        "[AuthService] Error during restricted OAuth user handling:",
        error
      );
      if (error instanceof AuthError) throw error; // Lemparkan AuthError yang sudah ada
      // Untuk error lain, bungkus sebagai AuthError atau error server umum
      throw new AuthError(
        error.message ||
          "Penanganan login OAuth gagal karena kesalahan internal.",
        500
      );
    }
  },

  /**
   * Menangani permintaan reset password dari pengguna.
   * @param {string} email - Email pengguna yang meminta reset.
   * @returns {Promise<{message: string, tokenHint?: string}>} Pesan sukses.
   */
  async requestPasswordReset(email) {
    if (!email || typeof email !== "string") {
      throw new AuthError("Email diperlukan.", 400);
    }

    const user = await userModel.findByEmail(email);
    if (!user || !user.is_active) {
      // Juga cek apakah user aktif
      console.warn(
        `[PassReset] Attempt to reset password for non-existent or inactive email: ${email}`
      );
      // Tetap kembalikan pesan generik untuk tidak membocorkan status akun
      return {
        message:
          "Jika email Anda terdaftar dan akun Anda aktif, instruksi reset password akan dikirimkan.",
      };
    }

    // Cek apakah sudah ada permintaan reset aktif untuk user ini untuk mencegah spam
    const existingRequest =
      await passwordResetRequestModel.findActiveRequestByUserId(user.id);
    if (existingRequest) {
      console.log(
        `[PassReset] Active password reset request already exists for user ID: ${user.id}. Last requested: ${existingRequest.created_at}`
      );
      // Anda bisa membatasi frekuensi request, misalnya hanya boleh request lagi setelah X menit.
      // Untuk sekarang, kita beri pesan bahwa sudah ada request.
      return {
        message:
          "Permintaan reset password untuk email ini baru saja dibuat. Silakan periksa email Anda (termasuk folder spam) untuk instruksi lebih lanjut. Anda bisa meminta lagi setelah beberapa saat.",
      };
    }

    const plainToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(plainToken)
      .digest("hex");
    const expiresAt = new Date(Date.now() + 3600000); // Token berlaku 1 jam

    const resetRequest = await passwordResetRequestModel.create(
      user.id,
      tokenHash,
      expiresAt
    );
    if (!resetRequest) {
      throw new AuthError(
        "Gagal membuat permintaan reset password. Coba lagi nanti.",
        500
      );
    }

    console.log(
      `[PassReset] Password reset token generated for user ID: ${user.id}. Request ID: ${resetRequest.id}.`
    );

    // Kirim email dengan link reset
    // Pastikan FRONTEND_URL di .env sudah benar (misal, http://localhost:3001)
    const resetLink = `${FRONTEND_URL}/reset-password/${plainToken}`;

    try {
      await sendEmail({
        to: user.email,
        subject: "Permintaan Reset Password Akun Anda",
        text: `Halo ${user.username},\n\nAnda menerima email ini karena ada permintaan untuk mereset password akun Anda.\nSilakan klik link berikut untuk mereset password Anda:\n${resetLink}\n\nLink ini akan kedaluwarsa dalam 1 jam.\nJika Anda tidak meminta reset password ini, abaikan email ini.\n\nTerima kasih,\nTim Aplikasi Pemantauan Banjir`,
        html: `
      <p>Halo ${user.username},</p>
      <p>Anda menerima email ini karena ada permintaan untuk mereset password akun Anda.</p>
      <p>Silakan klik link berikut untuk mereset password Anda:</p>
      <p><a href="${resetLink}">${resetLink}</a></p>
      <p>Link ini akan kedaluwarsa dalam 1 jam.</p>
      <p>Jika Anda tidak meminta reset password ini, abaikan email ini.</p>
      <br/>
      <p>Terima kasih,</p>
      <p>Tim Aplikasi Pemantauan Banjir</p>
    `,
      });
      console.log(`[PassReset] Password reset email sent to ${user.email}`);
    } catch (emailError) {
      console.error(
        `[PassReset] Failed to send password reset email to ${user.email}:`,
        emailError
      );
      throw new AuthError(
        "Berhasil membuat permintaan reset, tetapi gagal mengirim email instruksi. Hubungi admin.",
        500
      );
    }

    return {
      message:
        "Jika email Anda terdaftar dan akun Anda aktif, email berisi instruksi untuk mereset password telah dikirimkan. Silakan periksa inbox dan folder spam Anda.",
    };
  },

  /**
   * Mereset password pengguna menggunakan token yang valid.
   * @param {string} plainToken - Token reset (plain text) dari URL.
   * @param {string} newPassword - Password baru yang dimasukkan pengguna.
   * @returns {Promise<{message: string}>} Pesan sukses.
   */
  async resetPasswordWithToken(plainToken, newPassword) {
    if (!plainToken || !newPassword) {
      throw new AuthError("Token dan password baru diperlukan.", 400);
    }

    // Validasi sederhana untuk panjang password baru (bisa diperketat)
    if (newPassword.length < 6) {
      throw new AuthError("Password baru minimal 6 karakter.", 400);
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(plainToken)
      .digest("hex");

    const client = await pool.connect(); // Dapatkan klien untuk transaksi

    try {
      await client.query("BEGIN");

      const resetRequest =
        await passwordResetRequestModel.findValidRequestByTokenHash(
          tokenHash,
          client
        );

      if (!resetRequest) {
        await client.query("ROLLBACK"); // Tidak perlu rollback jika query SELECT saja, tapi aman
        throw new AuthError(
          "Token reset password tidak valid, sudah digunakan, atau kedaluwarsa.",
          400
        );
      }

      // Pastikan user yang terkait dengan token ini masih aktif
      if (!resetRequest.user_is_active) {
        await client.query("ROLLBACK");
        throw new AuthError(
          "Akun pengguna terkait token ini tidak aktif. Hubungi administrator.",
          403
        );
      }

      const userId = resetRequest.user_id;

      // ▼▼▼ LOGIKA BARU UNTUK MEMBANDINGKAN PASSWORD DIMULAI DI SINI ▼▼▼

      // 1. Ambil data pengguna lengkap, termasuk hash password lama.
      const user = await userModel.findByIdWithPassword(userId);
      if (!user || !user.password_hash) {
        await client.query("ROLLBACK");
        throw new AuthError(
          "Pengguna tidak ditemukan atau tidak memiliki password kredensial.",
          404
        );
      }

      // 2. Bandingkan password baru dengan hash password lama.
      const isSameAsOldPassword = await userModel.verifyPassword(
        newPassword,
        user.password_hash
      );

      // 3. Jika sama, lempar error dan batalkan transaksi.
      if (isSameAsOldPassword) {
        await client.query("ROLLBACK");
        throw new AuthError(
          "Password baru tidak boleh sama dengan password lama Anda.",
          400 // 400 Bad Request adalah status yang tepat
        );
      }

      // ▲▲▲ LOGIKA BARU BERAKHIR DI SINI ▲▲▲

      // Jika password baru berbeda, lanjutkan proses
      const newPasswordHash = await argon2.hash(newPassword);

      // Update password pengguna di tabel users
      const updatedUser = await userModel.updatePassword(
        userId,
        newPasswordHash,
        client
      );
      if (!updatedUser) {
        await client.query("ROLLBACK");
        throw new AuthError("Gagal memperbarui password pengguna.", 500);
      }

      // Tandai token reset sebagai sudah digunakan ('completed')
      const markedRequest = await passwordResetRequestModel.markAsCompleted(
        resetRequest.id,
        client
      );
      if (!markedRequest) {
        // Ini seharusnya tidak terjadi jika token ditemukan valid sebelumnya
        console.warn(
          `[ResetPassword] Gagal menandai request ID ${resetRequest.id} sebagai completed, mungkin sudah diupdate oleh proses lain.`
        );
        // Anda bisa memilih untuk tetap commit atau rollback tergantung seberapa kritis ini.
        // Untuk sekarang, kita anggap jika password user sudah terupdate, itu cukup.
      }

      await client.query("COMMIT");
      console.log(
        `[ResetPassword] Password berhasil direset untuk user ID: ${userId}`
      );

      // Opsional: Kirim email konfirmasi bahwa password telah diubah
      await sendEmail({
        to: resetRequest.user_email,
        subject: "Password Anda Telah Berhasil Direset",
        text: `Halo,\n\nPassword untuk akun Anda (${
          resetRequest.user_email
        }) telah berhasil direset pada ${new Date().toLocaleString(
          "id-ID"
        )}.\n\nJika Anda tidak melakukan aksi ini, segera hubungi administrator.\n\nTerima kasih.`,
        html: `<p>Halo,</p><p>Password untuk akun Anda (${
          resetRequest.user_email
        }) telah berhasil direset pada ${new Date().toLocaleString(
          "id-ID"
        )}.</p><p>Jika Anda tidak melakukan aksi ini, segera hubungi administrator.</p><p>Terima kasih.</p>`,
      });

      return {
        message:
          "Password Anda telah berhasil direset. Silakan login dengan password baru Anda.",
      };
    } catch (error) {
      await client.query("ROLLBACK");
      console.error(
        "[ResetPassword] Error processing password reset with token:",
        error
      );
      if (error instanceof AuthError) throw error;
      throw new AuthError(
        error.message || "Gagal mereset password karena kesalahan internal.",
        500
      );
    } finally {
      client.release();
    }
  },
};
