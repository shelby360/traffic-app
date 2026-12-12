import { useLocalSearchParams } from "expo-router";
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

export default function FineDetails() {
  const params = useLocalSearchParams();
  const id = String(params.id ?? "");
  const plate = String(params.plate ?? "");
  const amount = Number(params.amount ?? 0);
  const status = String(params.status ?? "");
  const date = String(params.date ?? "");
  const offence = String(params.offence ?? "");
  const paidAt = String(params.paidAt ?? "");
  const location = String(params.location ?? "");
  const issuedBy = String(params.issuedBy ?? "");

  const pay = () => Alert.alert("Payment unavailable", "Online payments have not been connected to a payment provider. No payment has been made.");

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>FINE DETAILS</Text>
      <Text style={styles.h1}>{id || "Fine"}</Text>

      <View style={styles.card}>
        <Text style={styles.label}>Offence</Text>
        <Text style={styles.value}>{offence || "Not provided"}</Text>
        <Text style={styles.label}>Vehicle plate</Text>
        <Text style={styles.value}>{plate || "Not provided"}</Text>
        {location ? <><Text style={styles.label}>Location</Text><Text style={styles.value}>{location}</Text></> : null}
        {issuedBy ? <><Text style={styles.label}>Issued by</Text><Text style={styles.value}>{issuedBy}</Text></> : null}
        <Text style={styles.label}>Amount</Text>
        <Text style={styles.value}>MWK {amount.toLocaleString()}</Text>
        <Text style={styles.label}>Status</Text>
        <Text style={[styles.value, status === "paid" ? styles.paid : styles.unpaid]}>
          {status ? status.toUpperCase() : "UNKNOWN"}
        </Text>
        <Text style={styles.label}>Issued</Text>
        <Text style={styles.value}>{date ? new Date(date).toLocaleString() : "Not provided"}</Text>
        {paidAt ? <><Text style={styles.label}>Paid</Text><Text style={styles.value}>{new Date(paidAt).toLocaleString()}</Text></> : null}
      </View>

      {status === "unpaid" && (
        <TouchableOpacity style={styles.btn} onPress={pay}>
          <Text style={styles.btnText}>Pay Fine</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0F172A" },
  content: { padding: 16, paddingBottom: 32 },
  eyebrow: { color: "#38BDF8", fontWeight: "900", letterSpacing: 1, marginTop: 12 },
  h1: { color: "#FFFFFF", fontSize: 26, fontWeight: "800", marginBottom: 14, marginTop: 4 },
  card: { borderWidth: 1, borderColor: "#334155", borderRadius: 14, padding: 16, backgroundColor: "#1E293B" },
  label: { color: "#94A3B8", fontSize: 12, fontWeight: "700", marginTop: 10 },
  value: { color: "#FFFFFF", marginTop: 3, fontWeight: "600" },
  paid: { color: "#22C55E" },
  unpaid: { color: "#FCA5A5" },
  btn: { backgroundColor: "#2563EB", padding: 14, borderRadius: 12, alignItems: "center", marginTop: 14 },
  btnText: { color: "#fff", fontWeight: "700" },
});
