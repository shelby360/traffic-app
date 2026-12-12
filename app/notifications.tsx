import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { supabase } from "../lib/supabaseClient";

type Notice = { id: string; title: string; body: string; created_at: string; read_at: string | null };
const C = { bg: "#0F172A", card: "#1E293B", border: "#334155", text: "#fff", sub: "#CBD5E1", muted: "#94A3B8", accent: "#38BDF8" };

export default function Notifications() {
  const router = useRouter();
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      if (!supabase) { setLoading(false); return; }
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setLoading(false); return; }
      const { data, error } = await supabase.from("notifications").select("id,title,body,created_at,read_at").eq("user_id", userData.user.id).order("created_at", { ascending: false });
      if (!active) return;
      if (error) Alert.alert("Could not load notifications", error.message);
      setItems((data ?? []) as Notice[]); setLoading(false);
    })().catch((error) => { if (active) { Alert.alert("Could not load notifications", error instanceof Error ? error.message : "Try again."); setLoading(false); } });
    return () => { active = false; };
  }, []));

  const markRead = async (id: string) => {
    if (!supabase) return;
    const now = new Date().toISOString();
    const { error } = await supabase.from("notifications").update({ read_at: now }).eq("id", id);
    if (error) return Alert.alert("Could not update notification", error.message);
    setItems((current) => current.map((item) => item.id === id ? { ...item, read_at: now } : item));
  };
  return <View style={s.page}><View style={s.top}><TouchableOpacity onPress={() => router.back()}><Text style={s.back}>‹ Back</Text></TouchableOpacity><Text style={s.title}>Notifications</Text></View><ScrollView contentContainerStyle={s.content}>{loading ? <ActivityIndicator color={C.accent} /> : items.length ? items.map((n) => <TouchableOpacity key={n.id} activeOpacity={n.read_at ? 1 : 0.75} onPress={() => !n.read_at && markRead(n.id)} style={[s.card, !n.read_at && s.unread]}><Text style={s.cardTitle}>{n.title}</Text><Text style={s.body}>{n.body}</Text><Text style={s.at}>{new Date(n.created_at).toLocaleString()}{n.read_at ? " · Read" : " · Tap to mark read"}</Text></TouchableOpacity>) : <View style={s.empty}><Text style={s.cardTitle}>No notifications</Text><Text style={s.body}>New account and service updates will appear here.</Text></View>}</ScrollView></View>;
}
const s = StyleSheet.create({ page: { flex: 1, backgroundColor: C.bg }, top: { paddingTop: 58, padding: 18, borderBottomWidth: 1, borderColor: C.border }, back: { color: C.accent, fontWeight: "800" }, title: { color: C.text, fontSize: 22, fontWeight: "900", marginTop: 8 }, content: { padding: 16, gap: 10 }, card: { padding: 15, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.card }, unread: { borderColor: C.accent }, empty: { padding: 16 }, cardTitle: { color: C.text, fontWeight: "900" }, body: { color: C.sub, marginTop: 6, lineHeight: 19 }, at: { color: C.muted, marginTop: 9, fontSize: 12 } });
