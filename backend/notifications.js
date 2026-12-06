// backend/notifications.js
// Token push + push uji lewat Expo Push Service (FCM). Butuh Node 18+ (fetch bawaan).
//
// Pemasangan di app.js:
//   import notifications from "./notifications.js";
//   app.use("/api/notifications", notifications);

import express from "express";
import pool from "./db.js"; // <-- sesuaikan dengan file koneksi MySQL Anda (mysql2/promise)

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

// Format token Expo: ExponentPushToken[xxxx] atau ExpoPushToken[xxxx]
const tokenValid = (t) =>
  typeof t === "string" && /^(Exponent|Expo)PushToken\[.+\]$/.test(t);

// ---- Akses database ----
async function simpanToken({ userId, expoPushToken, deviceId }) {
  // Satu perangkat per akun hanya punya satu token: buang token lama perangkat ini
  await pool.query(
    "DELETE FROM push_token WHERE USER_ID = ? AND DEVICE_ID = ? AND EXPO_PUSH_TOKEN <> ?",
    [userId, deviceId, expoPushToken]
  );
  // Token yang sama bisa pindah akun (login akun lain di HP yang sama)
  await pool.query(
    `INSERT INTO push_token (USER_ID, EXPO_PUSH_TOKEN, DEVICE_ID)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE USER_ID = VALUES(USER_ID), DEVICE_ID = VALUES(DEVICE_ID)`,
    [userId, expoPushToken, deviceId]
  );
}

async function hapusToken(expoPushToken) {
  await pool.query("DELETE FROM push_token WHERE EXPO_PUSH_TOKEN = ?", [expoPushToken]);
}

async function ambilTokenUser(userId) {
  const [rows] = await pool.query(
    "SELECT EXPO_PUSH_TOKEN FROM push_token WHERE USER_ID = ?",
    [userId]
  );
  return rows.map((r) => r.EXPO_PUSH_TOKEN);
}

// ---- Router ----
const router = express.Router();
router.use(express.json());

// Daftarkan / perbarui token perangkat untuk user
router.post("/token", async (req, res) => {
  try {
    const { userId, expoPushToken, deviceId } = req.body || {};
    if (!userId || !deviceId) {
      return res.status(400).json({ sukses: false, pesan: "userId dan deviceId wajib diisi." });
    }
    if (!tokenValid(expoPushToken)) {
      return res.status(400).json({ sukses: false, pesan: "Format expoPushToken tidak valid." });
    }
    await simpanToken({ userId, expoPushToken, deviceId });
    res.json({ sukses: true });
  } catch (e) {
    console.error("POST /token:", e);
    res.status(500).json({ sukses: false, pesan: "Gagal menyimpan token." });
  }
});

// Lepas token (dipanggil saat logout)
router.delete("/token", async (req, res) => {
  try {
    const { expoPushToken } = req.body || {};
    if (!tokenValid(expoPushToken)) {
      return res.status(400).json({ sukses: false, pesan: "Format expoPushToken tidak valid." });
    }
    await hapusToken(expoPushToken);
    res.json({ sukses: true });
  } catch (e) {
    console.error("DELETE /token:", e);
    res.status(500).json({ sukses: false, pesan: "Gagal menghapus token." });
  }
});

// Kirim push uji ke semua perangkat milik user
router.post("/test", async (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ sukses: false, pesan: "userId wajib diisi." });
    }

    const tokens = (await ambilTokenUser(userId)).filter(tokenValid);
    if (tokens.length === 0) {
      return res.status(404).json({
        sukses: false,
        pesan: "Belum ada perangkat terdaftar untuk akun ini.",
      });
    }

    const pesan = tokens.map((to) => ({
      to,
      title: "Tasky",
      body: "Push dari server berhasil 🎉",
      sound: "default",
      channelId: "default", // harus sama dengan channel di pushToken.js
    }));

    const resp = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(pesan),
    });
    const hasil = await resp.json();

    // Expo membalas satu "ticket" per pesan; status "error" artinya gagal
    const tickets = Array.isArray(hasil?.data) ? hasil.data : [];
    const gagal = [];
    for (let i = 0; i < tickets.length; i++) {
      const t = tickets[i];
      if (t.status === "error") {
        gagal.push(t.message || "Gagal mengirim push.");
        // Token mati (aplikasi dihapus): bersihkan dari database
        if (t.details?.error === "DeviceNotRegistered") {
          await hapusToken(tokens[i]).catch(() => {});
        }
      }
    }

    if (tickets.length === 0) {
      return res.status(502).json({ sukses: false, pesan: "Expo tidak mengembalikan hasil." });
    }
    if (gagal.length === tickets.length) {
      return res.status(502).json({ sukses: false, pesan: gagal[0] });
    }
    res.json({ sukses: true, terkirim: tickets.length - gagal.length, gagal: gagal.length });
  } catch (e) {
    console.error("POST /test:", e);
    res.status(500).json({ sukses: false, pesan: "Gagal mengirim push." });
  }
});

export default router;