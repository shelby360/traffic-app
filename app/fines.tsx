import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useRequireRole } from "../lib/useRequireRole";
import { supabase } from "../lib/supabaseClient";

type Fine = { id: string; plate: string; offence: string; amount: number; status: "paid" | "unpaid"; issued_at: string; paid_at: string | null; location: string | null };

export default function Fines() {
  const router = useRouter();
  const authorized = useRequireRole("driver");
  const [fines, setFines] = useState<Fine[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      if (!supabase) { if (active) setLoading(false); return; }
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { if (active) setLoading(false); return; }
      const { data, error } = await supabase.from("fines").select("id, plate, offence, amount, status, issued_at, paid_at, location").eq("driver_id", userData.user.id).order("issued_at", { ascending: false });
      if (!active) return;
      if (error) Alert.alert("Could not load fines", error.message);
      setFines((data ?? []) as Fine[]);
      setLoading(false);
    })().catch((error) => { if (active) { Alert.alert("Could not load fines", error instanceof Error ? error.message : "Try again."); setLoading(false); } });
    return () => { active = false; };
  }, []));

  const openFine = (fine: Fine) => router.push({ pathname: "/fines-details", params: { id: fine.id, plate: fine.plate, amount: String(fine.amount), status: fine.status, date: fine.issued_at, offence: fine.offence, paidAt: fine.paid_at ?? "", location: fine.location ?? "" } });

  if (!authorized || loading) return <View style={[styles.page, styles.center]}><ActivityIndicator color="#38BDF8" /></View>;
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.title}>My Fines</Text><Text style={styles.subtitle}>Tap a fine to view its details.</Text>
    {fines.length === 0 ? <View style={styles.emptyCard}><Text style={styles.emptyTitle}>No fines found</Text><Text style={styles.muted}>Fines issued to your registered account will appear here.</Text></View> : fines.map((fine) => <TouchableOpacity key={fine.id} accessibilityRole="button" style={styles.card} onPress={() => openFine(fine)}>
      <View style={styles.cardTop}><View style={{ flex: 1 }}><Text style={styles.fineId}>{fine.id}</Text><Text style={styles.offence}>{fine.offence}</Text></View><Text style={[styles.status, fine.status === "paid" ? styles.paid : styles.unpaid]}>{fine.status.toUpperCase()}</Text></View>
      <Text style={styles.meta}>Plate: {fine.plate}</Text><Text style={styles.amount}>MWK {Number(fine.amount).toLocaleString()}</Text><Text style={styles.date}>{new Date(fine.issued_at).toLocaleDateString()}</Text>
    </TouchableOpacity>)}
  </ScrollView>;
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: "#0F172A" }, center: { alignItems: "center", justifyContent: "center" }, content: { padding: 18, paddingBottom: 36 }, title: { color: "#FFFFFF", fontSize: 28, fontWeight: "900", marginTop: 12 }, subtitle: { color: "#94A3B8", marginTop: 5, marginBottom: 18 }, emptyCard: { backgroundColor: "#1E293B", padding: 18, borderRadius: 14, borderWidth: 1, borderColor: "#334155" }, emptyTitle: { color: "#FFFFFF", fontWeight: "800", marginBottom: 5 }, muted: { color: "#94A3B8" }, card: { backgroundColor: "#1E293B", borderWidth: 1, borderColor: "#334155", padding: 16, borderRadius: 14, marginBottom: 12 }, cardTop: { flexDirection: "row", alignItems: "flex-start", marginBottom: 8 }, fineId: { color: "#38BDF8", fontWeight: "900", fontSize: 16 }, offence: { color: "#FFFFFF", fontWeight: "700", marginTop: 3 }, status: { fontSize: 11, fontWeight: "900", paddingVertical: 5, paddingHorizontal: 8, borderRadius: 8, overflow: "hidden" }, paid: { color: "#22C55E", backgroundColor: "#123322" }, unpaid: { color: "#FCA5A5", backgroundColor: "#3A1C28" }, meta: { color: "#CBD5E1", marginTop: 4 }, amount: { color: "#FFFFFF", fontWeight: "900", fontSize: 18, marginTop: 10 }, date: { color: "#94A3B8", fontSize: 12, marginTop: 4 } });
