import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  ActivityIndicator,
  StyleSheet,
} from "react-native";

function Kotak({ label, placeholder, nilai, onPress }) {
  return (
    <>
      <View style={s.headerRow}>
        <Text style={s.label}>{label}</Text>
      </View>
      <TouchableOpacity style={s.box} onPress={onPress} activeOpacity={0.7}>
        <Text style={nilai ? s.nilai : s.placeholder} numberOfLines={1}>
          {nilai || placeholder}
        </Text>
        <Text style={s.chevron}>▾</Text>
      </TouchableOpacity>
    </>
  );
}

export default function PilihanDosenPertemuan({ kelasId, taskId, value, onChange, fetchOpsi }) {
  const [opsi, setOpsi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState(null); // "dosen" | "pertemuan" | null

  const muat = useCallback(async () => {
    if (!kelasId) {
      setLoading(false);
      setError("Kelas belum dipilih.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await fetchOpsi(kelasId, taskId);
      setOpsi(data);
    } catch (e) {
      setError(e?.message || "Gagal memuat pilihan dosen dan pertemuan.");
    } finally {
      setLoading(false);
    }
  }, [kelasId, taskId, fetchOpsi]);

  useEffect(() => {
    muat();
  }, [muat]);

  const dosenTerpilih = opsi?.dosen?.find((d) => String(d.id) === String(value.dosenId));
  const labelDosen = dosenTerpilih?.nama || value.dosenNama || "";
  const labelPertemuan = value.pertemuan ? `Pertemuan ${value.pertemuan}` : "";

  const pilihDosen = (d) => {
    if (!d.tersedia) return;
    onChange({ ...value, dosenId: d.id, dosenNama: d.nama });
    setSheet(null);
  };

  const pilihPertemuan = (p) => {
    if (!p.tersedia) return;
    onChange({ ...value, pertemuan: p.nomor });
    setSheet(null);
  };

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator color="#073B82" />
        <Text style={s.loadingText}>Memuat pilihan dosen dan pertemuan...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={s.errBox}>
        <Text style={s.errText}>{error}</Text>
        <TouchableOpacity onPress={muat}>
          <Text style={s.retry}>Coba lagi</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!opsi?.mataKuliah) {
    return (
      <View style={s.errBox}>
        <Text style={s.errText}>
          Kelas ini belum terhubung ke mata kuliah, jadi daftar dosen belum tersedia.
          Pastikan nama kelas sama persis dengan nama mata kuliah di database.
        </Text>
        <TouchableOpacity onPress={muat}>
          <Text style={s.retry}>Coba lagi</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View>
      <Kotak
        label="Dosen Pengampu *"
        placeholder="Pilih dosen pengampu"
        nilai={labelDosen}
        onPress={() => setSheet("dosen")}
      />
      <Kotak
        label="Modul / Pertemuan *"
        placeholder="Pilih pertemuan (1-16)"
        nilai={labelPertemuan}
        onPress={() => setSheet("pertemuan")}
      />

      <Modal
        visible={sheet !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSheet(null)}
      >
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={() => setSheet(null)} />
        <View style={s.sheet}>
          <Text style={s.sheetTitle}>
            {sheet === "dosen" ? "Pilih Dosen Pengampu" : "Pilih Pertemuan"}
          </Text>

          {sheet === "dosen" && (
            <FlatList
              data={opsi.dosen}
              keyExtractor={(d) => String(d.id)}
              ListEmptyComponent={
                <Text style={s.kosong}>Belum ada dosen untuk mata kuliah ini.</Text>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.item, String(item.id) === String(value.dosenId) && s.itemAktif]}
                  disabled={!item.tersedia}
                  onPress={() => pilihDosen(item)}
                >
                  <Text style={[s.itemText, !item.tersedia && s.itemOff]}>{item.nama}</Text>
                  {!item.tersedia && item.alasan ? (
                    <Text style={s.alasan}>{item.alasan}</Text>
                  ) : null}
                </TouchableOpacity>
              )}
            />
          )}

          {sheet === "pertemuan" && (
            <FlatList
              data={opsi.pertemuan}
              keyExtractor={(p) => String(p.nomor)}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[s.item, item.nomor === value.pertemuan && s.itemAktif]}
                  disabled={!item.tersedia}
                  onPress={() => pilihPertemuan(item)}
                >
                  <Text style={[s.itemText, !item.tersedia && s.itemOff]}>
                    Pertemuan {item.nomor}
                  </Text>
                  {!item.tersedia ? (
                    <Text style={s.alasan}>Sudah dipakai: {item.dipakaiOleh}</Text>
                  ) : null}
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  center: { paddingVertical: 24, alignItems: "center" },
  loadingText: { fontSize: 11, color: "#64748B", marginTop: 6 },
  headerRow: { marginBottom: 6, marginTop: 4 },
  label: { fontSize: 12, fontWeight: "800", color: "#102A36" },
  box: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 14,
  },
  nilai: { fontSize: 13, color: "#102A36", fontWeight: "600", flex: 1 },
  placeholder: { fontSize: 13, color: "#94A3B8", flex: 1 },
  chevron: { fontSize: 14, color: "#64748B", marginLeft: 8 },
  errBox: { backgroundColor: "#FEF2F2", borderRadius: 12, padding: 12, marginBottom: 14 },
  errText: { fontSize: 12, color: "#B91C1C", lineHeight: 18 },
  retry: { fontSize: 12, fontWeight: "800", color: "#073B82", marginTop: 8 },
  backdrop: { flex: 1, backgroundColor: "rgba(10,25,47,0.55)" },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: "65%",
  },
  sheetTitle: { fontSize: 16, fontWeight: "800", color: "#102A36", marginBottom: 10 },
  item: { paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12 },
  itemAktif: { backgroundColor: "#DBEAFE" },
  itemText: { fontSize: 14, color: "#102A36", fontWeight: "600" },
  itemOff: { color: "#B6BFCA" },
  alasan: { fontSize: 11, color: "#94A3B8", marginTop: 2 },
  kosong: { textAlign: "center", color: "#94A3B8", padding: 24 },
});