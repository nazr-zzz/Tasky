import { randomUUID } from "node:crypto";
import { pool } from "../db.js";
import { kirimPushDiam } from "./pushService.js";

// Format tanggal ke WIB, contoh: "12 Des 2026, 23.59 WIB"
export function formatWib(tanggal) {
  const d = new Date(tanggal);
  if (isNaN(d.getTime())) return String(tanggal ?? "");
  return (
    d.toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }) + " WIB"
  );
}

/**
 * Kirim notifikasi ke semua anggota kelas (kecuali pelaku / PJMK yang melakukan aksi).
 * - Disimpan ke tabel NOTIFICATION (muncul di NotifikasiScreen)
 * - Dikirim sebagai push notification ke HP
 */
export async function notifikasiKelas({
  kelasId,
  taskId,
  pelakuId,
  jenis, // "tugas baru" | "tugas diedit" | "perubahan deadline"
  judulPush,
  pesan,
}) {
  const [members] = await pool.query(
    `SELECT USER_ID FROM ANGGOTA_KELAS WHERE KELAS_ID = ?`,
    [kelasId]
  );

  const penerima = members.map((m) => m.USER_ID).filter((id) => id !== pelakuId);
  if (penerima.length === 0) return;

  for (const userId of penerima) {
    await pool.query(
      `INSERT INTO NOTIFICATION (NOTIF_ID, TASK_ID, USER_ID, JENIS, PESAN, WAKTU_KIRIM, IS_READ)
       VALUES (?, ?, ?, ?, ?, NOW(), 0)`,
      [randomUUID(), taskId, userId, jenis, pesan]
    );
  }

  Promise.resolve(
    kirimPushDiam(penerima, {
      title: judulPush,
      body: pesan,
      data: { taskId: String(taskId), screen: "detail-tugas" },
    })
  ).catch((e) => console.warn("Push notification gagal:", e?.message || e));
}