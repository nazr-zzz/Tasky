// backend/services/tugasValidasi.js
// Aturan:
//  1. Dosen yang bisa dipilih = dosen yang terdaftar di mata kuliah kelas tersebut (tabel dosen_matkul).
//  2. Satu dosen maksimal mengajar 2 MATA KULIAH BERBEDA (dihitung dari tabel task di semua kelas).
//     Kelas A dan B dari mata kuliah yang sama dihitung 1 mata kuliah, jadi boleh.
//  3. Pertemuan 1-16, tidak boleh kembar dalam satu kelas (saat edit, tugas itu sendiri tidak dihitung).

export const MAKS_MK_PER_DOSEN = 2;
export const MAKS_PERTEMUAN = 16;

export class ValidasiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// Ambil MK_ID dari kelas. Kalau kelas lama belum punya MK_ID, coba cocokkan lewat nama kelas
// lalu simpan supaya berikutnya tidak perlu mencocokkan lagi.
async function ambilMataKuliahKelas(conn, kelasId) {
  const [rows] = await conn.query(
    `SELECT k.KELAS_ID, k.NAMA_KELAS, k.MK_ID, m.NAMA_MK
       FROM kelas k LEFT JOIN mata_kuliah m ON m.MK_ID = k.MK_ID
      WHERE k.KELAS_ID = ?`,
    [kelasId]
  );
  if (!rows.length) throw new ValidasiError("Kelas tidak ditemukan.", 404);
  const kelas = rows[0];
  if (kelas.MK_ID) return { mkId: kelas.MK_ID, namaMk: kelas.NAMA_MK };

  const [cocok] = await conn.query(
    `SELECT MK_ID, NAMA_MK FROM mata_kuliah WHERE LOWER(NAMA_MK) = LOWER(TRIM(?)) LIMIT 1`,
    [kelas.NAMA_KELAS]
  );
  if (!cocok.length) return { mkId: null, namaMk: null };
  await conn.query(`UPDATE kelas SET MK_ID = ? WHERE KELAS_ID = ?`, [cocok[0].MK_ID, kelasId]);
  return { mkId: cocok[0].MK_ID, namaMk: cocok[0].NAMA_MK };
}

// Peta: dosenId -> Map(mkId -> namaMk) untuk mata kuliah yang SUDAH dipakai dosen itu di tabel task.
async function petaMataKuliahDosen(conn, dosenIds, excludeTaskId = "") {
  const peta = new Map();
  if (!dosenIds.length) return peta;
  // excludeTaskId dipakai '' (bukan NULL) karena `TASK_ID <> NULL` hasilnya NULL dan membuang semua baris.
  const [rows] = await conn.query(
    `SELECT t.DOSEN_ID, k.MK_ID, m.NAMA_MK
       FROM task t
       JOIN kelas k ON k.KELAS_ID = t.KELAS_ID
       JOIN mata_kuliah m ON m.MK_ID = k.MK_ID
      WHERE t.DOSEN_ID IN (?) AND t.TASK_ID <> ?
      GROUP BY t.DOSEN_ID, k.MK_ID, m.NAMA_MK`,
    [dosenIds, excludeTaskId || ""]
  );
  for (const r of rows) {
    if (!peta.has(r.DOSEN_ID)) peta.set(r.DOSEN_ID, new Map());
    peta.get(r.DOSEN_ID).set(r.MK_ID, r.NAMA_MK);
  }
  return peta;
}

// Dipakai endpoint GET: daftar pilihan dosen + pertemuan beserta status tersedia / terkunci.
export async function ambilOpsiTugas(conn, kelasId, excludeTaskId = "") {
  const { mkId, namaMk } = await ambilMataKuliahKelas(conn, kelasId);

  let dosen = [];
  if (mkId) {
    const [daftar] = await conn.query(
      `SELECT d.DOSEN_ID, d.NAMA_DOSEN
         FROM dosen_matkul dm JOIN dosen d ON d.DOSEN_ID = dm.DOSEN_ID
        WHERE dm.MK_ID = ? ORDER BY d.NAMA_DOSEN`,
      [mkId]
    );
    const peta = await petaMataKuliahDosen(conn, daftar.map((d) => d.DOSEN_ID), excludeTaskId);
    dosen = daftar.map((d) => {
      const dipakai = peta.get(d.DOSEN_ID) || new Map();
      const sudahDiMkIni = dipakai.has(mkId);
      const penuh = !sudahDiMkIni && dipakai.size >= MAKS_MK_PER_DOSEN;
      return {
        id: d.DOSEN_ID,
        nama: d.NAMA_DOSEN,
        tersedia: !penuh,
        alasan: penuh
          ? `Sudah mengajar ${dipakai.size} mata kuliah berbeda (${[...dipakai.values()].join(", ")})`
          : null,
      };
    });
  }

  const [terpakai] = await conn.query(
    `SELECT PERTEMUAN, JUDUL_TUGAS FROM task
      WHERE KELAS_ID = ? AND PERTEMUAN IS NOT NULL AND TASK_ID <> ?`,
    [kelasId, excludeTaskId || ""]
  );
  const petaPertemuan = new Map(terpakai.map((r) => [Number(r.PERTEMUAN), r.JUDUL_TUGAS]));
  const pertemuan = Array.from({ length: MAKS_PERTEMUAN }, (_, i) => {
    const nomor = i + 1;
    return {
      nomor,
      tersedia: !petaPertemuan.has(nomor),
      dipakaiOleh: petaPertemuan.get(nomor) || null,
    };
  });

  return { mataKuliah: mkId ? { id: mkId, nama: namaMk } : null, dosen, pertemuan };
}

// Dipakai saat SIMPAN (tambah/edit). Wajib dipanggil di dalam transaksi (conn sudah beginTransaction).
// Mengembalikan data yang siap disimpan ke kolom task.
export async function validasiDosenDanPertemuan(conn, { kelasId, dosenId, pertemuan, excludeTaskId = "" }) {
  const nomor = Number(pertemuan);
  if (!Number.isInteger(nomor) || nomor < 1 || nomor > MAKS_PERTEMUAN) {
    throw new ValidasiError(`Pertemuan harus berupa angka 1 sampai ${MAKS_PERTEMUAN}.`);
  }
  if (!dosenId) throw new ValidasiError("Dosen pengampu wajib dipilih.");

  const { mkId, namaMk } = await ambilMataKuliahKelas(conn, kelasId);
  if (!mkId) {
    throw new ValidasiError("Kelas ini belum terhubung ke mata kuliah, jadi daftar dosen belum tersedia.");
  }

  // Kunci baris dosen supaya dua PJMK yang menyimpan bersamaan tidak sama-sama lolos batas 2 mata kuliah.
  const [dosenRows] = await conn.query(
    `SELECT d.DOSEN_ID, d.NAMA_DOSEN
       FROM dosen d JOIN dosen_matkul dm ON dm.DOSEN_ID = d.DOSEN_ID AND dm.MK_ID = ?
      WHERE d.DOSEN_ID = ? FOR UPDATE`,
    [mkId, dosenId]
  );
  if (!dosenRows.length) {
    throw new ValidasiError(`Dosen tersebut bukan pengampu mata kuliah ${namaMk}.`);
  }

  const peta = await petaMataKuliahDosen(conn, [dosenId], excludeTaskId);
  const dipakai = peta.get(dosenId) || new Map();
  if (!dipakai.has(mkId) && dipakai.size >= MAKS_MK_PER_DOSEN) {
    throw new ValidasiError(
      `${dosenRows[0].NAMA_DOSEN} sudah mengajar ${dipakai.size} mata kuliah berbeda ` +
        `(${[...dipakai.values()].join(", ")}). Silakan pilih dosen lain.`,
      409
    );
  }

  const [bentrok] = await conn.query(
    `SELECT JUDUL_TUGAS FROM task WHERE KELAS_ID = ? AND PERTEMUAN = ? AND TASK_ID <> ? LIMIT 1`,
    [kelasId, nomor, excludeTaskId || ""]
  );
  if (bentrok.length) {
    throw new ValidasiError(
      `Pertemuan ${nomor} sudah dipakai oleh tugas "${bentrok[0].JUDUL_TUGAS}". Pilih pertemuan lain.`,
      409
    );
  }

  return {
    DOSEN_ID: dosenRows[0].DOSEN_ID,
    DOSEN: dosenRows[0].NAMA_DOSEN, // kolom lama (teks) tetap diisi supaya layar lain tidak rusak
    PERTEMUAN: nomor,
    MODUL: `Pertemuan ${nomor}`, // kolom lama (teks) tetap diisi
  };
}

// Pengaman terakhir: kalau dua request lolos bersamaan, unique index database akan menolak.
// Hanya error dari index pertemuan yang diubah; error duplikat lain (mis. TASK_ID) dikembalikan apa adanya.
export function pesanDariErrorDb(err) {
  if (err && err.code === "ER_DUP_ENTRY" && String(err.sqlMessage || "").includes("uq_task_kelas_pertemuan")) {
    return new ValidasiError("Pertemuan tersebut baru saja dipakai tugas lain. Pilih pertemuan lain.", 409);
  }
  return err;
}