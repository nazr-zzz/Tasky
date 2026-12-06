// backend/services/pengingat.js
// Pengingat otomatis H-2 dan H-1: tersimpan di halaman Notifikasi + push ke HP
import { randomUUID } from "node:crypto";
import { pool } from "../db.js";
import { kirimPushDiam } from "./pushService.js";

const formatWib = (d) =>
  new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d) + " WIB";

async function cekDeadline() {
  // Tugas yang deadline-nya 48 jam lagi atau kurang
  const [daftarTugas] = await pool.query(
    `SELECT TASK_ID, KELAS_ID, JUDUL_TUGAS, MATA_KULIAH, DEADLINE
     FROM TASK
     WHERE DEADLINE > NOW() AND DEADLINE <= NOW() + INTERVAL 48 HOUR`
  );

  for (const t of daftarTugas) {
    const deadline = new Date(t.DEADLINE);
    const label = deadline.getTime() - Date.now() <= 24 * 60 * 60 * 1000 ? "H-1" : "H-2";
    const jenis = `pengingat ${label.toLowerCase()}`;
    const pesan = `${label}: tugas "${t.JUDUL_TUGAS}" (${t.MATA_KULIAH}), deadline ${formatWib(deadline)}`;

    // Anggota yang belum selesai dan belum pernah menerima pengingat ini
    const [anggota] = await pool.query(
      `SELECT ak.USER_ID
       FROM ANGGOTA_KELAS ak
       WHERE ak.KELAS_ID = ?
         AND NOT EXISTS (
           SELECT 1 FROM STATUS_TUGAS st
           WHERE st.TASK_ID = ? AND st.USER_ID = ak.USER_ID AND LOWER(st.STATUS) = 'selesai')
         AND NOT EXISTS (
           SELECT 1 FROM NOTIFICATION n
           WHERE n.TASK_ID = ? AND n.USER_ID = ak.USER_ID AND n.JENIS = ? AND n.PESAN = ?)`,
      [t.KELAS_ID, t.TASK_ID, t.TASK_ID, jenis, pesan]
    );
    if (anggota.length === 0) continue;

    for (const a of anggota) {
      await pool.query(
        `INSERT INTO NOTIFICATION (NOTIF_ID, TASK_ID, USER_ID, JENIS, PESAN, WAKTU_KIRIM, IS_READ)
         VALUES (?, ?, ?, ?, ?, NOW(), 0)`,
        [randomUUID(), t.TASK_ID, a.USER_ID, jenis, pesan]
      );
    }

    await kirimPushDiam(
      anggota.map((a) => a.USER_ID),
      {
        title: `Pengingat Deadline ${label}`,
        body: pesan,
        data: { taskId: String(t.TASK_ID), screen: "detail-tugas" },
      }
    );
  }
}

export function mulaiPengingat() {
  let sedangJalan = false;
  const jalankan = async () => {
    if (sedangJalan) return;
    sedangJalan = true;
    try {
      await cekDeadline();
    } catch (e) {
      console.error("Pengingat deadline gagal:", e);
    } finally {
      sedangJalan = false;
    }
  };
  jalankan();
  setInterval(jalankan, 5 * 60 * 1000); // cek setiap 5 menit
}