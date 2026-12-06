import { pool } from "../db.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPT_URL = "https://exp.host/--/api/v2/push/getReceipts";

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

// Cek receipt: di sinilah error seperti InvalidCredentials (kunci FCM belum terpasang) terlihat
async function periksaReceipt(petaIdKeToken) {
  const ids = Object.keys(petaIdKeToken);
  if (ids.length === 0) return;

  const response = await fetch(EXPO_RECEIPT_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ids }),
  });
  const hasil = await response.json().catch(() => ({}));
  const data = hasil.data || {};

  for (const id of ids) {
    const r = data[id];
    if (!r) continue;
    if (r.status === "ok") {
      console.log(`[push] Receipt OK untuk ${petaIdKeToken[id]}`);
      continue;
    }
    console.error(
      `[push] Receipt ERROR untuk ${petaIdKeToken[id]}: ${r.message || ""}`,
      r.details || ""
    );
    if (r.details?.error === "DeviceNotRegistered") {
      await pool
        .query(`DELETE FROM push_tokens WHERE expo_push_token = ?`, [
          petaIdKeToken[id],
        ])
        .catch(() => {});
    }
  }
}

/**
 * Kirim push ke semua perangkat milik daftar user.
 * @param {string[]} userIds
 * @param {{title:string, body:string, data?:object, channelId?:string}} pesan
 */
export async function kirimPushKeUser(userIds, pesan) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (ids.length === 0) return { dikirim: 0, tiket: [] };

  const [rows] = await pool.query(
    `SELECT expo_push_token FROM push_tokens WHERE user_id IN (?)`,
    [ids]
  );
  if (rows.length === 0) {
    console.warn(
      `[push] Tidak ada token terdaftar untuk ${ids.length} user. ` +
        `Login ulang di HP agar token tersimpan ke tabel push_tokens.`
    );
    return { dikirim: 0, tiket: [] };
  }

  const semuaPesan = rows.map((r) => ({
    to: r.expo_push_token,
    sound: "default",
    priority: "high", // agar muncul sebagai pop-up (heads-up) di Android
    channelId: pesan.channelId || "default",
    title: pesan.title,
    body: pesan.body,
    data: pesan.data || {},
  }));

  const tiket = [];
  const petaIdKeToken = {};

  for (let i = 0; i < semuaPesan.length; i += 100) {
    const potongan = semuaPesan.slice(i, i + 100);
    const hasil = await kirimBatch(potongan);

    for (let j = 0; j < hasil.length; j++) {
      const t = hasil[j];
      tiket.push(t);

      if (t?.status === "ok" && t.id) {
        petaIdKeToken[t.id] = potongan[j].to;
      } else if (t?.status === "error") {
        console.error(
          `[push] Tiket ERROR untuk ${potongan[j].to}: ${t.message || ""}`,
          t.details || ""
        );
        if (t.details?.error === "DeviceNotRegistered") {
          await pool
            .query(`DELETE FROM push_tokens WHERE expo_push_token = ?`, [
              potongan[j].to,
            ])
            .catch(() => {});
        }
      }
    }
  }

  console.log(
    `[push] "${pesan.title}" dikirim ke ${semuaPesan.length} perangkat ` +
      `(${Object.keys(petaIdKeToken).length} tiket OK)`
  );

  // Receipt baru tersedia beberapa detik setelah pengiriman
  if (Object.keys(petaIdKeToken).length > 0) {
    setTimeout(() => {
      periksaReceipt(petaIdKeToken).catch((e) =>
        console.warn("[push] Gagal cek receipt:", e.message)
      );
    }, 15000);
  }

  return { dikirim: semuaPesan.length, tiket };
}

// Versi "tembak dan lupakan": error push tidak boleh menggagalkan request utama
export function kirimPushDiam(userIds, pesan) {
  kirimPushKeUser(userIds, pesan).catch((e) =>
    console.warn("Push notification gagal dikirim:", e.message)
  );
}