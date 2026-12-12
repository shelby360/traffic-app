import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
export const supabasePublishableKey =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

// Clear only legacy demo data from older app versions; preserve the Supabase auth session.
if (Platform.OS !== "web") {
  void AsyncStorage.multiRemove([
    "tfms_driver_logs_v1", "tfms_driver_appeals_v1", "tfms_driver_fines_v1",
    "tfms_officer_fines_v1", "tfms_officer_logs_v1", "tfms_officer_red_v1", "tfms_officer_backup_v1",
    "mps_admin_requests_v1", "mps_notifications_v1", "mps_driver_complaints_v1",
  ]).catch(() => {});
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        ...(Platform.OS !== "web" ? { storage: AsyncStorage } : {}),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

if (supabase && Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
