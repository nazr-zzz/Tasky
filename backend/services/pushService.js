import { pool } from "../db.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

// Kirim satu batch (maks. 100 pesan per request sesuai aturan Expo Push Service)
async function kirimBatch(pesanList) {
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(pesanList),
  });

  const hasil = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `Expo Push Service membalas ${response.status}: ${JSON.stringify(hasil)}`
    );
  }
  return hasil.data || [];
}

/**
 * Kirim push ke semua perangkat milik daftar user.
 * @param {string[]} userIds
 * @param {{title:string, body:string, data?:object}} pesan
 */
export async function kirimPushKeUser(userIds, pesan) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (ids.length === 0) return { dikirim: 0, tiket: [] };

  const [rows] = await pool.query(
    `SELECT expo_push_token FROM push_tokens WHERE user_id IN (?)`,
    [ids]
  );
  if (rows.length === 0) return { dikirim: 0, tiket: [] };

  const semuaPesan = rows.map((r) => ({
    to: r.expo_push_token,
    sound: "default",
    channelId: "default",
    title: pesan.title,
    body: pesan.body,
    data: pesan.data || {},
  }));

  const tiket = [];
  for (let i = 0; i < semuaPesan.length; i += 100) {
    const potongan = semuaPesan.slice(i, i + 100);
    const hasil = await kirimBatch(potongan);

    // Hapus token yang sudah tidak berlaku (aplikasi di-uninstall dsb.)
    for (let j = 0; j < hasil.length; j++) {
      const t = hasil[j];
      tiket.push(t);
      if (t?.status === "error" && t?.details?.error === "DeviceNotRegistered") {
        await pool
          .query(`DELETE FROM push_tokens WHERE expo_push_token = ?`, [
            potongan[j].to,
          ])
          .catch(() => {});
      }
    }
  }

  return { dikirim: semuaPesan.length, tiket };
}

// Versi "tembak dan lupakan": error push tidak boleh menggagalkan request utama
export function kirimPushDiam(userIds, pesan) {
  kirimPushKeUser(userIds, pesan).catch((e) =>
    console.warn("Push notification gagal dikirim:", e.message)
  );
}