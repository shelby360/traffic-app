import { useCallback, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, ActivityIndicator } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useRequireRole } from "../lib/useRequireRole";
import { supabase } from "../lib/supabaseClient";

type Vehicle = { id: string; plate: string; make: string | null; model: string | null; created_at: string };
const C = { bg: "#0F172A", card: "#1E293B", border: "#334155", text: "#fff", sub: "#CBD5E1", muted: "#94A3B8", accent: "#38BDF8", ok: "#22C55E", danger: "#EF4444" };

export default function Vehicles() {
  const router = useRouter();
  const authorized = useRequireRole("driver");
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [plate, setPlate] = useState(""); const [make, setMake] = useState(""); const [model, setModel] = useState("");
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) { setLoading(false); return; }
    const { data: auth } = await supabase.auth.getUser(); if (!auth.user) { setLoading(false); return; }
    const { data, error } = await supabase.from("vehicles").select("id,plate,make,model,created_at").eq("owner_id", auth.user.id).order("created_at", { ascending: false });
    if (error) Alert.alert("Could not load vehicles", error.message);
    setVehicles((data ?? []) as Vehicle[]); setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const addVehicle = async () => {
    if (!plate.trim()) return Alert.alert("Plate required", "Enter your vehicle registration number.");
    if (!supabase) return Alert.alert("Database unavailable", "Check the Supabase configuration.");
    setSaving(true);
    try {
      const { data: auth } = await supabase.auth.getUser(); if (!auth.user) throw new Error("Please sign in again.");
      const { error } = await supabase.from("vehicles").insert({ owner_id: auth.user.id, plate: plate.trim().toUpperCase(), make: make.trim() || null, model: model.trim() || null });
      if (error) throw error;
      setPlate(""); setMake(""); setModel(""); await load();
    } catch (error) { Alert.alert("Vehicle not registered", error instanceof Error ? error.message : "Please try again."); }
    finally { setSaving(false); }
  };
  const removeVehicle = (vehicle: Vehicle) => Alert.alert("Remove vehicle?", `Remove ${vehicle.plate} from your account?`, [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: async () => { if (!supabase) return; const { error } = await supabase.from("vehicles").delete().eq("id", vehicle.id); if (error) Alert.alert("Could not remove vehicle", error.message); else setVehicles((current) => current.filter((v) => v.id !== vehicle.id)); } },
  ]);

  if (!authorized || loading) return <View style={[s.page, s.center]}><ActivityIndicator color={C.accent}/></View>;
  return <ScrollView style={s.page} contentContainerStyle={s.content}>
    <TouchableOpacity onPress={() => router.back()}><Text style={s.back}>‹ Back</Text></TouchableOpacity>
    <Text style={s.title}>My Vehicles</Text><Text style={s.subtitle}>Registered vehicles link fines to your account.</Text>
    <View style={s.card}><Text style={s.section}>Register a vehicle</Text><TextInput style={s.input} value={plate} onChangeText={setPlate} autoCapitalize="characters" placeholder="Registration plate" placeholderTextColor={C.muted}/><TextInput style={s.input} value={make} onChangeText={setMake} placeholder="Make (optional)" placeholderTextColor={C.muted}/><TextInput style={s.input} value={model} onChangeText={setModel} placeholder="Model (optional)" placeholderTextColor={C.muted}/><TouchableOpacity disabled={saving} style={s.button} onPress={addVehicle}><Text style={s.buttonText}>{saving ? "Saving…" : "Add vehicle"}</Text></TouchableOpacity></View>
    {vehicles.length === 0 ? <View style={s.card}><Text style={s.itemTitle}>No vehicles registered</Text><Text style={s.muted}>Add a vehicle above to link future fines to your driver account.</Text></View> : vehicles.map((v) => <View key={v.id} style={s.card}><View style={s.row}><View style={{ flex: 1 }}><Text style={s.itemTitle}>{v.plate}</Text><Text style={s.muted}>{[v.make, v.model].filter(Boolean).join(" ") || "Vehicle details not provided"}</Text></View><TouchableOpacity onPress={() => removeVehicle(v)}><Text style={s.remove}>Remove</Text></TouchableOpacity></View></View>)}
  </ScrollView>;
}
const s = StyleSheet.create({ page: { flex: 1, backgroundColor: C.bg }, center: { justifyContent: "center", alignItems: "center" }, content: { padding: 18, paddingTop: 58, gap: 12 }, back: { color: C.accent, fontWeight: "800" }, title: { color: C.text, fontWeight: "900", fontSize: 27, marginTop: 4 }, subtitle: { color: C.muted, marginTop: -8, marginBottom: 5 }, card: { padding: 15, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, gap: 10 }, section: { color: C.text, fontWeight: "900", fontSize: 17 }, input: { color: C.text, backgroundColor: C.bg, borderColor: C.border, borderWidth: 1, borderRadius: 10, padding: 13 }, button: { padding: 14, borderRadius: 10, backgroundColor: C.accent, alignItems: "center" }, buttonText: { color: C.bg, fontWeight: "900" }, row: { flexDirection: "row", alignItems: "center" }, itemTitle: { color: C.text, fontWeight: "900" }, muted: { color: C.muted, marginTop: 4 }, remove: { color: C.danger, fontWeight: "800" } });
