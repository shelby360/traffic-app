import { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  StatusBar,
} from "react-native";
import { useRouter } from "expo-router";
import { getDashboardForUser } from "../lib/authRouting";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

export default function Index() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const login = async () => {
    if (!email.trim() || !password) {
      Alert.alert("Login Error", "Enter your email and password.");
      return;
    }

    if (!supabase || !isSupabaseConfigured) {
      Alert.alert("Supabase not configured", "Add your Supabase project URL and publishable key to the root .env file, then restart Expo.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        Alert.alert("Login failed", error.message);
        return;
      }

      const result = await getDashboardForUser(data.user.id);
      if (result.error || !result.path) {
        await supabase.auth.signOut();
        Alert.alert(
          "Account setup incomplete",
          `${result.error ?? "Your account role could not be loaded."} Make sure supabase/setup.sql has been run in your Supabase project.`
        );
        return;
      }

      router.replace(result.path);
    } catch (error) {
      Alert.alert("Login failed", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      <View style={styles.card}>
        <Text style={styles.title}>Traffic Fine System</Text>
        <Text style={styles.subtitle}>Secure Login</Text>

        <Text style={styles.roleHint}>Your access level is assigned to your account.</Text>

        <TextInput
          style={styles.input}
          placeholder="Email"
          placeholderTextColor="#94A3B8"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />

        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#94A3B8"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <TouchableOpacity style={[styles.button, loading && { opacity: 0.7 }]} onPress={login} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Login</Text>}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => router.push("/register")}>
          <Text style={styles.link}>Create Account</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0F172A", // dark navy
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: "#1E293B",
    padding: 25,
    borderRadius: 20,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#38BDF8",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    color: "#CBD5E1",
    textAlign: "center",
    marginBottom: 18,
    marginTop: 5,
  },

  roleHint: { color: "#94A3B8", marginBottom: 14, textAlign: "center" },

  input: {
    backgroundColor: "#0F172A",
    padding: 15,
    borderRadius: 14,
    marginBottom: 15,
    color: "#fff",
    borderWidth: 1,
    borderColor: "#334155",
  },
  button: {
    backgroundColor: "#2563EB",
    padding: 16,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 5,
  },
  buttonText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 16,
  },
  link: {
    marginTop: 18,
    textAlign: "center",
    color: "#38BDF8",
    fontWeight: "600",
  },
});
