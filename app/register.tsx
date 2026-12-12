import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { getDashboardForUser } from "../lib/authRouting";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

export default function Register() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const create = async () => {
    if (!name.trim() || !email.trim() || !password) {
      return Alert.alert("Missing information", "Enter your name, email and password.");
    }
    if (!supabase || !isSupabaseConfigured) {
      return Alert.alert("Supabase not configured", "Add your Supabase project URL and publishable key to the root .env file, then restart Expo.");
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() } },
      });

      if (error) {
        Alert.alert("Registration failed", error.message);
        return;
      }

      if (!data.session || !data.user) {
        Alert.alert("Check your email", "Your account was created. Confirm your email, then sign in.");
        router.back();
        return;
      }

      const result = await getDashboardForUser(data.user.id);
      if (result.error || !result.path) {
        await supabase.auth.signOut();
        Alert.alert("Account setup incomplete", "The account was created, but its profile could not be loaded. Run supabase/setup.sql in your Supabase project.");
        return;
      }

      router.replace(result.path);
    } catch (error) {
      Alert.alert("Registration failed", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Create Account</Text>

      <TextInput style={styles.input} placeholder="Full name" placeholderTextColor="#94A3B8" autoComplete="name" value={name} onChangeText={setName} />
      <TextInput style={styles.input} placeholder="Email" placeholderTextColor="#94A3B8" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} />
      <TextInput style={styles.input} placeholder="Password" placeholderTextColor="#94A3B8" secureTextEntry autoComplete="new-password" value={password} onChangeText={setPassword} />

      <TouchableOpacity style={[styles.btn, loading && { opacity: 0.7 }]} onPress={create} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Register</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#0F172A" },
  title: { fontSize: 28, fontWeight: "800", marginBottom: 18, textAlign: "center", color: "#FFFFFF" },
  input: { borderWidth: 1, borderColor: "#334155", backgroundColor: "#1E293B", color: "#FFFFFF", padding: 14, borderRadius: 10, marginBottom: 12, minHeight: 48 },
  btn: { backgroundColor: "#2563EB", padding: 14, borderRadius: 10, alignItems: "center", marginTop: 6, minHeight: 48, justifyContent: "center" },
  btnText: { color: "#fff", fontWeight: "700" },
});
