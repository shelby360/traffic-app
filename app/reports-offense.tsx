import { useState } from "react";
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { supabase } from "../lib/supabaseClient";

export default function ReportOffense() {
  const [plate, setPlate] = useState("");
  const [location, setLocation] = useState("");
  const [details, setDetails] = useState("");

  const submit = async () => {
    if (!plate || !location || !details) return Alert.alert("Missing info", "Fill all fields.");
    if (!supabase) return Alert.alert("Database unavailable", "Check the Supabase configuration.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return Alert.alert("Sign in required", "Please sign in and try again.");
    const { data, error } = await supabase.from("complaints").insert({ complainant_id: auth.user.id, subject: `Offense report: ${plate.trim().toUpperCase()}`, detail: details.trim(), location: location.trim() }).select("id").single();
    if (error) return Alert.alert("Report not submitted", error.message);
    Alert.alert("Submitted", `Your report is in the review queue. Reference: ${data.id}`);
    setPlate(""); setLocation(""); setDetails("");
  };

  return (
    <View style={styles.container}>
      <Text style={styles.h1}>Report Offense</Text>

      <TextInput style={styles.input} placeholder="Vehicle plate number" value={plate} onChangeText={setPlate} />
      <TextInput style={styles.input} placeholder="Location" value={location} onChangeText={setLocation} />
      <TextInput
        style={[styles.input, { height: 120, textAlignVertical: "top" }]}
        placeholder="Describe what happened"
        value={details}
        onChangeText={setDetails}
        multiline
      />

      <TouchableOpacity style={styles.btn} onPress={submit}>
        <Text style={styles.btnText}>Submit</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  h1: { fontSize: 26, fontWeight: "800", marginBottom: 10 },
  input: { borderWidth: 1, borderColor: "#ddd", padding: 12, borderRadius: 12, marginBottom: 12, backgroundColor: "#fff" },
  btn: { backgroundColor: "#111", padding: 14, borderRadius: 12, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700" },
});
