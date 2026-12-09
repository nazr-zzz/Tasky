// backend/services/tugasValidasi.js
// Validasi khusus pemilihan dosen dan pertemuan sudah tidak digunakan.
// Class dan helper berikut dipertahankan agar import lama dari bagian backend
// lain tidak langsung menyebabkan error.

export class ValidasiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function pesanDariErrorDb(err) {
  return err;
}
