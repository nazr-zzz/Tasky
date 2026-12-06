import { randomUUID } from "node:crypto";
import { pool } from "../db.js";
import { kirimPushKeUser } from "./pushService.js";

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
 * Kirim notifikasi ke semua anggota kelas (kecuali pelaku / PJMK yang beraksi).
 * 1) Push notification ke HP (muncul di bilah notifikasi seperti WhatsApp)
 * 2) Simpan ke tabel NOTIFICATION (muncul di layar Notifikasi aplikasi)
 *
 * jenis: "tugas baru" | "tugas diedit" | "perubahan deadline" | "tugas dihapus"
 * taskId: boleh null (untuk tugas yang sudah dihapus)
 */
export async function notifikasiKelas({
  kelasId,
  taskId = null,
  pelakuId,
  jenis,
  judulPush,
  pesan,
}) {
  const [members] = await pool.query(
    `SELECT USER_ID FROM ANGGOTA_KELAS WHERE KELAS_ID = ?`,
    [kelasId]
  );

  const penerima = members.map((m) => m.USER_ID).filter((id) => id !== pelakuId);
  if (penerima.length === 0) return;

  // 1) PUSH dulu: tidak boleh gagal hanya karena penyimpanan ke database bermasalah
  try {
    await kirimPushKeUser(penerima, {
      title: judulPush,
      body: pesan,
      data: {
        taskId: taskId ? String(taskId) : "",
        screen: taskId ? "detail-tugas" : "notifikasi",
        jenis,
      },
    });
  } catch (e) {
    console.error("[notifikasiKelas] Push gagal:", e?.message || e);
  }

  // 2) Simpan ke tabel NOTIFICATION
  try {
    for (const userId of penerima) {
      await pool.query(
        `INSERT INTO NOTIFICATION (NOTIF_ID, TASK_ID, USER_ID, JENIS, PESAN, WAKTU_KIRIM, IS_READ)
         VALUES (?, ?, ?, ?, ?, NOW(), 0)`,
        [randomUUID(), taskId, userId, jenis, pesan]
      );
    }
  } catch (e) {
    console.error(
      `[notifikasiKelas] Simpan NOTIFICATION gagal (jenis: ${jenis}):`,
      e?.message || e
    );
  }
}