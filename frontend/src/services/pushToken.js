import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiFetchJson } from "./api";

const TOKEN_KEY = "tasky_expo_push_token";

// Supaya notifikasi tetap tampil sebagai banner walau aplikasi sedang dibuka
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Channel Android untuk push dari server (id "default" dipakai backend)
async function siapkanChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", {
    name: "Notifikasi Tasky",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#073B82",
    sound: "default",
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

/**
 * Minta izin + ambil ExpoPushToken perangkat ini.
 * Hanya berfungsi di development build / APK (bukan Expo Go) dan di HP asli.
 */
export async function ambilExpoPushToken() {
  if (Platform.OS === "web") throw new Error("Push tidak tersedia di web");
  if (!Device.isDevice) {
    throw new Error("Push notification hanya bisa di HP asli, bukan emulator.");
  }

  await siapkanChannel();

  const sekarang = await Notifications.getPermissionsAsync();
  let status = sekarang.status;
  if (status !== "granted") {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== "granted") {
    throw new Error("Izin notifikasi tidak diberikan");
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) throw new Error("EAS projectId tidak ditemukan di app.json");

  const hasil = await Notifications.getExpoPushTokenAsync({ projectId });
  return hasil.data;
}

// Ambil token lalu daftarkan ke backend untuk user yang sedang login
export async function daftarkanPushToken(userId, deviceId) {
  const expoPushToken = await ambilExpoPushToken();

  await apiFetchJson("/api/notifications/token", {
    method: "POST",
    body: { userId, expoPushToken, deviceId },
  });

  await AsyncStorage.setItem(TOKEN_KEY, expoPushToken);
  return expoPushToken;
}

// Dipanggil saat logout agar HP ini berhenti menerima notifikasi akun lama
export async function lepasPushToken() {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await apiFetchJson("/api/notifications/token", {
      method: "DELETE",
      body: { expoPushToken: token },
    });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch (e) {
    console.warn("Gagal melepas push token:", e?.message);
  }
}

export async function kirimPushUji(userId) {
  return apiFetchJson("/api/notifications/test", {
    method: "POST",
    body: { userId },
  });
}