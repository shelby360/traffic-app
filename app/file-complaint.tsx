import { useState } from "react";
import { Alert, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { supabase } from "../lib/supabaseClient";

const C = { bg: "#0F172A", card: "#1E293B", border: "#334155", text: "#fff", sub: "#CBD5E1", muted: "#94A3B8", primary: "#2563EB", accent: "#38BDF8", ok: "#22C55E", danger: "#EF4444" };
type Attachment = { uri: string; type: "photo" | "video"; name?: string; mimeType?: string };

export default function FileComplaint() {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [detail, setDetail] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [location, setLocation] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const addMedia = async (type: "photo" | "video") => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return Alert.alert("Camera permission", "Allow camera access to attach evidence.");
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: type === "photo" ? ["images"] : ["videos"], videoMaxDuration: 60, quality: 0.7 });
    if (!result.canceled) setAttachments((current) => [...current, { uri: result.assets[0].uri, type, name: result.assets[0].fileName ?? undefined, mimeType: result.assets[0].mimeType ?? undefined }]);
  };
  const useLocation = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return Alert.alert("Location permission", "Allow location access to include the incident location.");
    const pos = await Location.getCurrentPositionAsync({});
    setLocation(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
  };
  const submit = async () => {
    if (!subject.trim() || !detail.trim()) return Alert.alert("Missing details", "Add a subject and description.");
    setSubmitting(true);
    try {
      if (!supabase) throw new Error("Supabase is not configured. Check the root .env file and restart Expo.");
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again before submitting.");
      const paths: string[] = [];
      const batch = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        for (const [index, attachment] of attachments.entries()) {
          const mimeType = attachment.mimeType ?? (attachment.type === "photo" ? "image/jpeg" : "video/mp4");
          const ext = attachment.name?.split(".").pop()?.toLowerCase() || (mimeType === "image/png" ? "png" : mimeType === "image/heic" ? "heic" : mimeType === "video/quicktime" ? "mov" : attachment.type === "photo" ? "jpg" : "mp4");
          const objectPath = `${auth.user.id}/${batch}/${index}.${ext}`;
          const fileResponse = await fetch(attachment.uri);
          if (!fileResponse.ok) throw new Error("Could not read one of the selected evidence files.");
          const { error: uploadError } = await supabase.storage.from("complaint-evidence").upload(objectPath, await fileResponse.arrayBuffer(), { contentType: mimeType, upsert: false });
          if (uploadError) throw uploadError;
          paths.push(objectPath);
        }
        const { data, error } = await supabase.from("complaints").insert({ complainant_id: auth.user.id, subject: subject.trim(), detail: detail.trim(), location: location || null, evidence_paths: paths, media_review_status: paths.length ? "review_required" : "pending" }).select("id").single();
        if (error) throw error;
        Alert.alert("Complaint submitted", `Reference: ${data.id}\nEvidence files uploaded: ${paths.length}.`);
      } catch (error) {
        if (paths.length) await supabase.storage.from("complaint-evidence").remove(paths);
        throw error;
      }
      router.back();
    } catch (error) { Alert.alert("Complaint not submitted", error instanceof Error ? error.message : "Please try again."); }
    finally { setSubmitting(false); }
  };
  return <View style={styles.page}><View style={styles.top}><TouchableOpacity onPress={() => router.back()}><Text style={styles.back}>‹ Back</Text></TouchableOpacity><Text style={styles.title}>File a complaint</Text></View><ScrollView contentContainerStyle={styles.content}><Text style={styles.note}>Malawi Police Service · include only truthful, lawful evidence. Complaint details and attached media are stored privately for authorized case review.</Text><TextInput value={subject} onChangeText={setSubject} placeholder="Subject (e.g. unsafe driving)" placeholderTextColor={C.muted} style={styles.input}/><TextInput value={detail} onChangeText={setDetail} placeholder="Describe what happened" placeholderTextColor={C.muted} style={[styles.input, styles.detail]} multiline/><TouchableOpacity style={styles.action} onPress={() => addMedia("photo")}><Text style={styles.actionText}>Take photo</Text></TouchableOpacity><TouchableOpacity style={styles.action} onPress={() => addMedia("video")}><Text style={styles.actionText}>Record video (up to 60 sec)</Text></TouchableOpacity><TouchableOpacity style={[styles.action, { backgroundColor: "#155E75" }]} onPress={useLocation}><Text style={styles.actionText}>{location ? `Location attached: ${location}` : "Attach current location"}</Text></TouchableOpacity>{attachments.map((a, i) => <View key={a.uri} style={styles.media}>{a.type === "photo" ? <Image source={{ uri: a.uri }} style={styles.image}/> : <View style={styles.video}><Text style={{ color: C.text }}>Video evidence attached</Text></View>}<TouchableOpacity onPress={() => setAttachments(attachments.filter((_, index) => index !== i))}><Text style={styles.remove}>Remove</Text></TouchableOpacity></View>)}<TouchableOpacity style={[styles.submit, submitting && { opacity: 0.6 }]} disabled={submitting} onPress={submit}><Text style={styles.submitText}>{submitting ? "Submitting…" : "Submit complaint"}</Text></TouchableOpacity></ScrollView></View>;
}
const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: C.bg }, top: { paddingTop: 58, paddingHorizontal: 18, paddingBottom: 16, borderBottomWidth: 1, borderColor: C.border }, back: { color: C.accent, fontWeight: "800" }, title: { color: C.text, fontWeight: "900", fontSize: 22, marginTop: 8 }, content: { padding: 16, gap: 12 }, note: { color: C.sub, backgroundColor: C.card, padding: 13, borderRadius: 12, lineHeight: 19 }, input: { color: C.text, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, padding: 14, borderRadius: 12 }, detail: { height: 120, textAlignVertical: "top" }, action: { backgroundColor: C.primary, padding: 14, borderRadius: 12, alignItems: "center" }, actionText: { color: C.text, fontWeight: "900" }, media: { backgroundColor: C.card, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: C.border }, image: { width: "100%", height: 180, borderRadius: 8 }, video: { height: 72, justifyContent: "center", alignItems: "center", backgroundColor: "#020617", borderRadius: 8 }, remove: { color: C.danger, fontWeight: "800", marginTop: 8, textAlign: "right" }, submit: { backgroundColor: C.ok, padding: 16, borderRadius: 12, alignItems: "center", marginTop: 5 }, submitText: { color: C.text, fontWeight: "900", fontSize: 16 } });
