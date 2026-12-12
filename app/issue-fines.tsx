import { useState } from "react";
import {
  Alert,
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ScrollView,
  StatusBar,
} from "react-native";
import { useRequireRole } from "../lib/useRequireRole";
import { supabase } from "../lib/supabaseClient";

export default function IssueFine() {
  const authorized = useRequireRole("officer");
  const [plate, setPlate] = useState("");
  const [offence, setOffence] = useState("");
  const [amount, setAmount] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");

  const issue = async () => {
    if (!plate || !offence || !amount || !location) {
      Alert.alert("Missing Information", "Please complete all required fields.");
      return;
    }

    if (!supabase) return Alert.alert("Database unavailable", "Check the Supabase configuration.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return Alert.alert("Sign in required", "Please sign in again.");
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return Alert.alert("Invalid amount", "Enter a valid amount in MWK.");
    const normalizedPlate = plate.trim().toUpperCase();
    const { data: vehicle } = await supabase.from("vehicles").select("owner_id").eq("plate", normalizedPlate).maybeSingle();
    const { error } = await supabase.from("fines").insert({ id: `FN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, plate: normalizedPlate, offence: offence.trim(), amount: Math.round(parsedAmount), location: location.trim(), officer_id: auth.user.id, driver_id: vehicle?.owner_id ?? null, status: "unpaid" });
    if (error) return Alert.alert("Fine not issued", error.message);
    Alert.alert("Fine issued", `Plate: ${normalizedPlate}\nOffence: ${offence.trim()}\nAmount: MWK ${Math.round(parsedAmount).toLocaleString()}`);

    setPlate("");
    setOffence("");
    setAmount("");
    setLocation("");
    setNotes("");
  };

  if (!authorized) return <View style={[styles.container, { justifyContent: "center", alignItems: "center" }]}><ActivityIndicator color="#38BDF8" /></View>;

  return (
    <ScrollView style={styles.container}>
      <StatusBar barStyle="light-content" />

      <Text style={styles.title}>Issue Fine</Text>
      <Text style={styles.subtitle}>Officer Fine Management</Text>

      <TextInput
        style={styles.input}
        placeholder="Vehicle Plate Number"
        placeholderTextColor="#94A3B8"
        value={plate}
        onChangeText={setPlate}
      />

      <TextInput
        style={styles.input}
        placeholder="Offence Type (e.g. Speeding)"
        placeholderTextColor="#94A3B8"
        value={offence}
        onChangeText={setOffence}
      />

      <TextInput
        style={styles.input}
        placeholder="Amount (MWK)"
        placeholderTextColor="#94A3B8"
        keyboardType="numeric"
        value={amount}
        onChangeText={setAmount}
      />

      <TextInput
        style={styles.input}
        placeholder="Location"
        placeholderTextColor="#94A3B8"
        value={location}
        onChangeText={setLocation}
      />

      <TextInput
        style={[styles.input, styles.textArea]}
        placeholder="Additional Notes (optional)"
        placeholderTextColor="#94A3B8"
        value={notes}
        onChangeText={setNotes}
        multiline
      />

      <TouchableOpacity style={styles.button} onPress={issue}>
        <Text style={styles.buttonText}>Issue Fine</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0F172A",
    padding: 20,
  },
  title: {
    fontSize: 26,
    fontWeight: "bold",
    color: "#38BDF8",
    marginTop: 10,
  },
  subtitle: {
    fontSize: 15,
    color: "#CBD5E1",
    marginBottom: 25,
  },
  input: {
    backgroundColor: "#1E293B",
    padding: 15,
    borderRadius: 14,
    marginBottom: 15,
    color: "#fff",
    borderWidth: 1,
    borderColor: "#334155",
  },
  textArea: {
    height: 100,
    textAlignVertical: "top",
  },
  button: {
    backgroundColor: "#2563EB",
    padding: 16,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 10,
  },
  buttonText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 16,
  },
});
