import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import ScreenHeader from "../components/BackButton";
import PilihanDosenPertemuan from "../components/PilihanDosenPertemuan";
import { createTask, updateTask, fetchOpsiTugas } from "../services/api";
import { pick, parsePoin, getTaskDeadlineDate, formatTanggal, formatJam } from "../utils/deadline";

function defaultDeadline() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(23, 59, 0, 0);
  return d;
}

export default function FormTugasScreen({ task, kelas, currentUser, onBack, onTaskSaved }) {
  const isEditing = Boolean(task?.id);
  const deadlineAwal = getTaskDeadlineDate(task);

  const namaKelasTerkunci = kelas?.name || kelas?.nama_kelas || "";
  const matkulDefault =
    task?.subject && task.subject !== "-" ? task.subject : namaKelasTerkunci;

  const [judulTugas, setJudulTugas] = useState(
    task?.title && task.title !== "-" ? task.title : ""
  );
  const [selectedMatkul, setSelectedMatkul] = useState(matkulDefault);

  // Dosen dan pertemuan dipilih dari dropdown (bukan diketik).
  // Saat edit, nilai awal diambil dari data tugas.
  const [pilihan, setPilihan] = useState(() => {
    const dosenId = pick(task, "dosenId", "dosen_id", "DOSEN_ID") || null;
    const pertemuanAwal = Number(pick(task, "pertemuan", "PERTEMUAN"));
    return {
      dosenId,
      dosenNama: dosenId ? pick(task, "dosen", "DOSEN") || "" : "",
      pertemuan: Number.isInteger(pertemuanAwal) && pertemuanAwal > 0 ? pertemuanAwal : null,
    };
  });

  // Harus stabil (useCallback) supaya dropdown tidak memuat ulang terus-menerus
  const fetchOpsi = useCallback(
    (kelasId, taskId) => fetchOpsiTugas(kelasId, currentUser?.userId, taskId),
    [currentUser?.userId]
  );

  const [deadline, setDeadline] = useState(deadlineAwal || defaultDeadline());
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [deskripsi, setDeskripsi] = useState(
    pick(task, "description", "deskripsi", "DESKRIPSI") || ""
  );
  const [poinKunci, setPoinKunci] = useState(() => {
    const p = parsePoin(pick(task, "poinKunci", "poin_kunci", "POIN_KUNCI_LIST", "POIN_KUNCI"));
    return p.length ? p : [""];
  });
  const [link, setLink] = useState(
    pick(task, "linkPengumpulan", "link_pengumpulan", "LINK_PENGUMPULAN") || ""
  );
  const [loading, setLoading] = useState(false);

  // ---------- Date & time picker ----------
  const applyPicked = (mode, picked) => {
    setDeadline((prev) => {
      const n = new Date(prev);
      if (mode === "date") n.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
      else n.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
      return n;
    });
    setDeadlineTouched(true);
  };

  const openAndroidPicker = (mode) => {
    DateTimePickerAndroid.open({
      value: deadline,
      mode,
      is24Hour: true,
      minimumDate: mode === "date" && !isEditing ? new Date() : undefined,
      onChange: (event, picked) => {
        if (event.type === "set" && picked) applyPicked(mode, picked);
      },
    });
  };

  // ---------- Poin kunci dinamis ----------
  const ubahPoin = (i, val) => setPoinKunci((arr) => arr.map((p, idx) => (idx === i ? val : p)));
  const tambahPoin = () => setPoinKunci((arr) => (arr.length >= 10 ? arr : [...arr, ""]));
  const hapusPoin = (i) =>
    setPoinKunci((arr) => (arr.length === 1 ? [""] : arr.filter((_, idx) => idx !== i)));

  const handleSimpanTugas = async () => {
    if (!judulTugas.trim() || !selectedMatkul.trim()) {
      Alert.alert("Perhatian", "Judul tugas dan mata kuliah wajib diisi.");
      return;
    }
    if (!isEditing && deadline.getTime() < Date.now()) {
      Alert.alert("Perhatian", "Deadline tidak boleh di waktu yang sudah lewat.");
      return;
    }
    if (!kelas?.kelas_id || kelas.kelas_id === "default") {
      Alert.alert("Kelas Tidak Ditemukan", "Pilih kelas terlebih dahulu sebelum menambah tugas.");
      return;
    }
    if (!kelas.isPjmk) {
      Alert.alert(
        "Tidak Diizinkan",
        `Anda bukan PJMK di kelas "${namaKelasTerkunci}". Hanya PJMK kelas ini yang dapat menambah atau mengubah tugas.`
      );
      return;
    }
    if (!currentUser?.userId) {
      Alert.alert("Sesi Berakhir", "Silakan login ulang.");
      return;
    }

    // Tambah tugas: dosen dan pertemuan wajib.
    // Edit tugas: boleh dikosongkan keduanya (data lama dipertahankan), tapi tidak boleh terisi setengah.
    const adaDosen = Boolean(pilihan.dosenId);
    const adaPertemuan = Boolean(pilihan.pertemuan);
    if (!isEditing && (!adaDosen || !adaPertemuan)) {
      Alert.alert("Perhatian", "Dosen pengampu dan pertemuan wajib dipilih.");
      return;
    }
    if (isEditing && adaDosen !== adaPertemuan) {
      Alert.alert("Perhatian", "Pilih dosen pengampu dan pertemuan secara lengkap.");
      return;
    }

    let linkBersih = link.trim();
    if (linkBersih && !/^https?:\/\//i.test(linkBersih)) linkBersih = `https://${linkBersih}`;

    setLoading(true);
    try {
      const payload = {
        task_id: isEditing ? String(task.id) : undefined,
        kelas_id: kelas.kelas_id,
        dibuat_oleh: currentUser.userId,
        diubah_oleh: currentUser.userId,
        judul_tugas: judulTugas.trim(),
        mata_kuliah: selectedMatkul.trim(),
        deskripsi: deskripsi.trim(),
        poin_kunci: poinKunci.map((p) => p.trim()).filter(Boolean),
        link_pengumpulan: linkBersih,
      };

      // Kirim id dosen dan nomor pertemuan; teks DOSEN dan MODUL diisi otomatis oleh server
      if (adaDosen && adaPertemuan) {
        payload.dosen_id = pilihan.dosenId;
        payload.pertemuan = pilihan.pertemuan;
      }

      if (!isEditing || deadlineTouched || deadlineAwal) {
        payload.deadline = deadline.toISOString();
      }

      const res = isEditing ? await updateTask(task.id, payload) : await createTask(payload);

      Alert.alert(
        isEditing ? "Perubahan Disimpan" : "Tugas Berhasil Disimpan",
        isEditing
          ? "Data tugas telah berhasil diperbarui."
          : "Tugas telah tersimpan dan dapat dilihat oleh seluruh anggota kelas."
      );

      if (onTaskSaved) await onTaskSaved(res);
      if (onBack) onBack();
    } catch (e) {
      // Pesan dari server (mis. batas 2 mata kuliah per dosen) tampil apa adanya
      Alert.alert("Gagal Menyimpan Tugas", e?.message || "Tidak dapat terhubung ke server.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right", "bottom"]}>
      <ScreenHeader
        title={isEditing ? "Ubah Tugas" : "Tambah Tugas Baru"}
        onBack={onBack}
        initial={currentUser?.nama || "?"}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Field label="Judul Tugas *">
            <View style={styles.inputBox}>
              <TextInput
                style={styles.textInput}
                placeholder="Contoh: Praktikum 4: Implementasi ORM Prisma"
                placeholderTextColor="#94A3B8"
                value={judulTugas}
                onChangeText={setJudulTugas}
              />
            </View>
          </Field>

          <Field label="Mata Kuliah *" badge={namaKelasTerkunci ? "Terkunci ke Kelas" : " "}>
            {namaKelasTerkunci ? (
              <View style={[styles.inputBox, styles.inputBoxLocked]}>
                <Text style={styles.lockedMatkulText}>{selectedMatkul || namaKelasTerkunci}</Text>
                <View style={styles.lockedBadge}>
                  <Text style={styles.lockedBadgeText}>Mata Kuliah Kelas Ini</Text>
                </View>
              </View>
            ) : (
              <View style={styles.inputBox}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Contoh: Basis Data"
                  placeholderTextColor="#94A3B8"
                  value={selectedMatkul}
                  onChangeText={setSelectedMatkul}
                />
              </View>
            )}
          </Field>

          <Field label="Tenggat Waktu (Deadline) *">
            <View style={styles.timeRow}>
              <View style={styles.timeCol}>
                <Text style={styles.subFieldLabel}>Tanggal</Text>
                {Platform.OS === "ios" ? (
                  <View style={styles.pickerBoxIos}>
                    <DateTimePicker
                      value={deadline}
                      mode="date"
                      display="compact"
                      locale="id-ID"
                      minimumDate={!isEditing ? new Date() : undefined}
                      onChange={(e, d) => d && applyPicked("date", d)}
                    />
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.pickerBtn}
                    onPress={() => openAndroidPicker("date")}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={16}
                      color="#0047BA"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.pickerText}>{formatTanggal(deadline)}</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.timeCol}>
                <Text style={styles.subFieldLabel}>Waktu</Text>
                {Platform.OS === "ios" ? (
                  <View style={styles.pickerBoxIos}>
                    <DateTimePicker
                      value={deadline}
                      mode="time"
                      display="compact"
                      locale="id-ID"
                      is24Hour
                      onChange={(e, d) => d && applyPicked("time", d)}
                    />
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.pickerBtn}
                    onPress={() => openAndroidPicker("time")}
                  >
                    <Ionicons
                      name="time-outline"
                      size={16}
                      color="#0047BA"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.pickerText}>{formatJam(deadline)}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </Field>

          {/* Dropdown Dosen Pengampu dan Modul / Pertemuan */}
          <PilihanDosenPertemuan
            kelasId={kelas?.kelas_id}
            taskId={isEditing ? String(task.id) : undefined}
            value={pilihan}
            onChange={setPilihan}
            fetchOpsi={fetchOpsi}
          />

          <Field label="Deskripsi & Petunjuk Pengerjaan" badge="Opsional">
            <View style={[styles.inputBox, styles.textAreaBox]}>
              <TextInput
                style={[styles.textInput, styles.textAreaInput]}
                placeholder="Tuliskan petunjuk pengerjaan, ketentuan file, dll..."
                placeholderTextColor="#94A3B8"
                value={deskripsi}
                onChangeText={setDeskripsi}
                multiline
                numberOfLines={4}
              />
            </View>
          </Field>

          <Field label="Poin Kunci Pengerjaan" badge="Opsional">
            {poinKunci.map((p, i) => (
              <View key={i} style={styles.poinRow}>
                <View style={[styles.inputBox, styles.poinInput]}>
                  <TextInput
                    style={styles.textInput}
                    placeholder={`Poin ${i + 1}`}
                    placeholderTextColor="#94A3B8"
                    value={p}
                    onChangeText={(v) => ubahPoin(i, v)}
                  />
                </View>
                <TouchableOpacity
                  style={styles.poinRemoveBtn}
                  onPress={() => hapusPoin(i)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={styles.poinRemoveText}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity style={styles.addPoinBtn} onPress={tambahPoin}>
              <Text style={styles.addPoinText}>＋ Tambah Poin</Text>
            </TouchableOpacity>
          </Field>

          <Field label="Tautan Pengumpulan" badge="Opsional">
            <View style={styles.inputBox}>
              <Ionicons name="link-outline" size={16} color="#64748B" style={{ marginRight: 6 }} />
              <TextInput
                style={styles.textInput}
                placeholder="Contoh: classroom.google.com/..."
                placeholderTextColor="#94A3B8"
                value={link}
                onChangeText={setLink}
                autoCapitalize="none"
                keyboardType="url"
              />
            </View>
          </Field>

          <TouchableOpacity
            style={[styles.saveTaskBtn, loading && styles.btnDisabled]}
            onPress={handleSimpanTugas}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.saveTaskText}>
                {isEditing ? "Simpan Perubahan" : "Simpan Tugas"}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.cancelLink} onPress={onBack}>
            <Text style={styles.cancelLinkText}>Batal</Text>
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, badge, children }) {
  const adaBadge = typeof badge === "string" && badge.trim().length > 0;
  return (
    <View style={{ marginBottom: 6 }}>
      <View style={styles.stepHeaderRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {adaBadge && (
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeText}>{badge}</Text>
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8FAFC" },
  container: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 40 },
  stepHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
    marginTop: 4,
  },
  fieldLabel: { fontSize: 12, fontWeight: "800", color: "#102A36", flex: 1 },
  stepBadge: {
    backgroundColor: "#F1F5F9",
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  stepBadgeText: { fontSize: 10, fontWeight: "700", color: "#64748B" },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 14,
  },
  inputBoxLocked: {
    backgroundColor: "#F0F7FF",
    borderColor: "#BFDBFE",
    justifyContent: "space-between",
  },
  lockedMatkulText: { fontSize: 13, fontWeight: "700", color: "#1E40AF", flex: 1 },
  lockedBadge: {
    backgroundColor: "#DBEAFE",
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  lockedBadgeText: { fontSize: 10, fontWeight: "800", color: "#1D4ED8" },
  textInput: { flex: 1, fontSize: 13, color: "#102A36" },
  timeRow: { flexDirection: "row", gap: 10, marginBottom: 6 },
  timeCol: { flex: 1 },
  subFieldLabel: { fontSize: 11, color: "#64748B", fontWeight: "600", marginBottom: 4 },
  pickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 14,
  },
  pickerText: { fontSize: 13, color: "#102A36", fontWeight: "600" },
  pickerBoxIos: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 6,
    height: 48,
    marginBottom: 14,
  },
  textAreaBox: { height: 100, paddingVertical: 8, alignItems: "flex-start" },
  textAreaInput: { height: "100%", textAlignVertical: "top" },
  poinRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  poinInput: { flex: 1 },
  poinRemoveBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  poinRemoveText: { fontSize: 14, fontWeight: "800", color: "#DC2626" },
  addPoinBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  addPoinText: { fontSize: 12, fontWeight: "800", color: "#1D4ED8" },
  saveTaskBtn: {
    backgroundColor: "#073B82",
    borderRadius: 14,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#073B82",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
    marginTop: 8,
    marginBottom: 12,
  },
  btnDisabled: { opacity: 0.7 },
  saveTaskText: { fontSize: 14, fontWeight: "800", color: "#FFFFFF" },
  cancelLink: { alignItems: "center", paddingVertical: 12 },
  cancelLinkText: { fontSize: 13, color: "#64748B", fontWeight: "600" },
});