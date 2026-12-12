import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Image,
} from "react-native";
import { useRouter } from "expo-router";
import NetInfo from "@react-native-community/netinfo";
import * as Location from "expo-location";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as ImagePicker from "expo-image-picker";
import { useRequireRole } from "../lib/useRequireRole";
import { supabase } from "../lib/supabaseClient";

const C = {
  bg: "#0F172A",
  card: "#1E293B",
  border: "#334155",
  text: "#FFFFFF",
  sub: "#CBD5E1",
  muted: "#94A3B8",
  accent: "#38BDF8",
  primary: "#2563EB",
  danger: "#EF4444",
  ok: "#22C55E",
};

type FineStatus = "paid" | "unpaid";

type Fine = {
  id: string;
  plate: string;
  offence: string;
  amount: number;
  status: FineStatus;
  location: string;
  issued_at: string;
  officer_id: string;
};

type LogItem = { id: string; title: string; detail?: string; created_at: string };

type RedNotice = {
  id: string;
  type: "vehicle" | "driver";
  target: string; // plate or phone/national id
  reason: string;
  evidence_path?: string | null;
  created_at: string;
};

type BackupRequest = {
  id: string;
  reason: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  status: "pending" | "approved" | "rejected";
};

export default function OfficerHome() {
  const router = useRouter();
  const sidebarX = useRef(new Animated.Value(-280)).current;
  const authorized = useRequireRole("officer");

  // online/offline
  const [isOnline, setIsOnline] = useState(true);

  // sidebar
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    Animated.timing(sidebarX, {
      toValue: sidebarOpen ? 0 : -280,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [sidebarOpen, sidebarX]);

  // stored data
  const [fines, setFines] = useState<Fine[]>([]);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [redNotices, setRedNotices] = useState<RedNotice[]>([]);
  const [backupRequests, setBackupRequests] = useState<BackupRequest[]>([]);

  // Issue fine modal
  const [issueOpen, setIssueOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [offence, setOffence] = useState("");
  const [amount, setAmount] = useState("");
  const [fineLocation, setFineLocation] = useState("");

  // Red notice modal
  const [redOpen, setRedOpen] = useState(false);
  const [redType, setRedType] = useState<"vehicle" | "driver">("vehicle");
  const [redTarget, setRedTarget] = useState("");
  const [redReason, setRedReason] = useState("");
  const [redEvidenceUri, setRedEvidenceUri] = useState<string | undefined>(undefined);

  // Backup modal
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupReason, setBackupReason] = useState("");

  // Evidence quick-capture modal
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceUri, setEvidenceUri] = useState<string | undefined>(undefined);

  const addLog = async (title: string, detail?: string) => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser(); if (!auth.user) return;
    const { data, error } = await supabase.from("activity_logs").insert({ user_id: auth.user.id, title, detail: detail ?? null }).select("id,title,detail,created_at").single();
    if (error) return Alert.alert("Could not save activity", error.message);
    if (data) setLogs((current) => [data as LogItem, ...current].slice(0, 20));
  };

  // ---- load account records
  useEffect(() => {
    (async () => {
      if (!supabase) return;
      const { data: auth } = await supabase.auth.getUser(); if (!auth.user) return;
      const [f, l, r, b] = await Promise.all([
        supabase.from("fines").select("id,plate,offence,amount,status,location,issued_at,officer_id").eq("officer_id", auth.user.id).order("issued_at", { ascending: false }),
        supabase.from("activity_logs").select("id,title,detail,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(20),
        supabase.from("red_notices").select("id,notice_type,target,reason,evidence_path,created_at").eq("officer_id", auth.user.id).order("created_at", { ascending: false }),
        supabase.from("admin_requests").select("id,latitude,longitude,detail,status,created_at").eq("requester_id", auth.user.id).eq("request_type", "backup").order("created_at", { ascending: false }),
      ]);
      const err = f.error ?? l.error ?? r.error ?? b.error;
      if (err) Alert.alert("Could not load dashboard", err.message);
      setFines((f.data ?? []) as Fine[]); setLogs((l.data ?? []) as LogItem[]);
      setRedNotices((r.data ?? []).map((x: any) => ({ id: x.id, type: x.notice_type, target: x.target, reason: x.reason, evidence_path: x.evidence_path, created_at: x.created_at })) as RedNotice[]);
      setBackupRequests((b.data ?? []).map((x: any) => ({ id: x.id, reason: x.detail, latitude: x.latitude, longitude: x.longitude, status: x.status, created_at: x.created_at })) as BackupRequest[]);
    })();
  }, []);

  // connectivity listener
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => setIsOnline(!!state.isConnected));
    return () => unsub();
  }, []);

  // ---- stats + graph (no extra libs)
  const stats = useMemo(() => {
    const total = fines.length;
    const unpaid = fines.filter((f) => f.status === "unpaid").length;
    const paid = total - unpaid;
    const totalAmount = fines.reduce((s, f) => s + f.amount, 0);

    const days = 7;
    const now = new Date();
    const buckets = Array.from({ length: days }, () => 0); // count/day
    fines.forEach((f) => {
      const d = new Date(f.issued_at);
      const diff = Math.floor((now.getTime() - d.getTime()) / 86400000);
      if (diff >= 0 && diff < days) buckets[days - 1 - diff] += 1;
    });
    const max = Math.max(1, ...buckets);

    // repeat offenders: plate count >= 2
    const map = new Map<string, number>();
    fines.forEach((f) => map.set(f.plate, (map.get(f.plate) ?? 0) + 1));
    const repeats = Array.from(map.entries())
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1]);

    return { total, unpaid, paid, totalAmount, buckets, max, repeats };
  }, [fines]);

  // ---- actions
  const issueFine = async () => {
    const a = Number(amount);
    if (!plate.trim() || !offence.trim() || !fineLocation.trim() || !amount.trim()) {
      return Alert.alert("Missing info", "Fill plate, offence, location, and amount.");
    }
    if (!Number.isFinite(a) || a <= 0) return Alert.alert("Invalid amount", "Enter a valid MWK amount.");

    if (!supabase) return Alert.alert("Database unavailable", "Check the Supabase configuration.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return Alert.alert("Sign in required", "Please sign in again.");
    const { data: vehicle } = await supabase.from("vehicles").select("owner_id").eq("plate", plate.trim().toUpperCase()).maybeSingle();
    const payload = {
      id: `FN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      plate: plate.trim().toUpperCase(),
      offence: offence.trim(),
      amount: Math.round(a),
      status: "unpaid",
      location: fineLocation.trim(),
      officer_id: auth.user.id,
      driver_id: vehicle?.owner_id ?? null,
    };
    const { data: newFine, error } = await supabase.from("fines").insert(payload).select("id,plate,offence,amount,status,location,issued_at,officer_id").single();
    if (error || !newFine) return Alert.alert("Fine not issued", error?.message ?? "Please try again.");
    setFines((current) => [newFine as Fine, ...current]);
    await addLog("Fine issued", `${newFine.id} • ${newFine.plate} • MWK ${newFine.amount.toLocaleString()}`);

    setPlate("");
    setOffence("");
    setAmount("");
    setFineLocation("");
    setIssueOpen(false);

    Alert.alert("Fine Issued ✅", `${newFine.plate}\n${newFine.offence}\nMWK ${newFine.amount.toLocaleString()}`);
  };

  const pickEvidencePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert("Permission denied", "Camera permission is required.");

      const res = await ImagePicker.launchCameraAsync({
        quality: 0.6,
        allowsEditing: true,
      });

      if (res.canceled) return;
      const uri = res.assets?.[0]?.uri;
      if (!uri) return;

      setEvidenceUri(uri);
      Alert.alert("Evidence not uploaded", "The photo is available in this session only. Supabase Storage is not configured yet.");
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to capture photo");
    }
  };

  const createRedNotice = async () => {
    if (!redTarget.trim() || !redReason.trim()) {
      return Alert.alert("Missing info", "Enter target (plate/driver id) and reason.");
    }

    if (!supabase) return Alert.alert("Database unavailable", "Check the Supabase configuration.");
    const { data: auth } = await supabase.auth.getUser(); if (!auth.user) return Alert.alert("Sign in required", "Please sign in again.");
    const { data: rn, error } = await supabase.from("red_notices").insert({ notice_type: redType, target: redTarget.trim().toUpperCase(), reason: redReason.trim(), officer_id: auth.user.id }).select("id,notice_type,target,reason,evidence_path,created_at").single();
    if (error || !rn) return Alert.alert("Red notice not saved", error?.message ?? "Please try again.");
    setRedNotices((current) => [{ id: rn.id, type: rn.notice_type, target: rn.target, reason: rn.reason, evidence_path: rn.evidence_path, created_at: rn.created_at }, ...current]);
    await addLog("Red notice added", `${rn.id} • ${rn.notice_type.toUpperCase()} • ${rn.target}`);

    setRedOpen(false);
    setRedTarget("");
    setRedReason("");
    setRedEvidenceUri(undefined);

    Alert.alert("Red Notice Added 🚨", `${rn.notice_type.toUpperCase()}: ${rn.target}\nReason: ${rn.reason}`);
  };

  const attachRedEvidence = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return Alert.alert("Permission denied", "Camera permission is required.");

      const res = await ImagePicker.launchCameraAsync({ quality: 0.6, allowsEditing: true });
      if (res.canceled) return;

      const uri = res.assets?.[0]?.uri;
      if (!uri) return;

      setRedEvidenceUri(uri);
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to attach evidence");
    }
  };

  const requestBackup = async () => {
    if (!backupReason.trim()) return Alert.alert("Missing reason", "Write why you need backup.");

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return Alert.alert("Permission denied", "Location permission is required.");

      const loc = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = loc.coords;

      if (!supabase) throw new Error("Supabase is not configured.");
      const { data: auth } = await supabase.auth.getUser(); if (!auth.user) throw new Error("Please sign in again.");
      const { data: req, error } = await supabase.from("admin_requests").insert({ request_type: "backup", requester_id: auth.user.id, subject: "Officer backup", detail: backupReason.trim(), latitude, longitude }).select("id,latitude,longitude,detail,status,created_at").single();
      if (error || !req) throw error ?? new Error("Backup request failed.");
      setBackupRequests((current) => [{ id: req.id, reason: req.detail, latitude: req.latitude, longitude: req.longitude, status: req.status, created_at: req.created_at }, ...current]);
      await addLog("Backup requested", `${req.id} • ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);

      setBackupReason("");
      setBackupOpen(false);

      Alert.alert("Backup request sent", `Request: ${req.id}\nGPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to request backup");
    }
  };

  const generatePdfReport = async () => {
    try {
      const topRepeat = stats.repeats.slice(0, 5);
      const rows = topRepeat
        .map(([plate, count]) => `<tr><td>${plate}</td><td style="text-align:right">${count}</td></tr>`)
        .join("");

      const html = `
      <html>
        <body style="font-family: Arial; padding: 18px;">
          <h2>Traffic Fine System — Officer Report</h2>
          <p><b>Date:</b> ${new Date().toLocaleString()}</p>
          <hr/>
          <h3>Summary</h3>
          <ul>
            <li><b>Total fines recorded:</b> ${stats.total}</li>
            <li><b>Unpaid:</b> ${stats.unpaid}</li>
            <li><b>Paid:</b> ${stats.paid}</li>
            <li><b>Total amount (MWK):</b> ${stats.totalAmount.toLocaleString()}</li>
            <li><b>Red notices:</b> ${redNotices.length}</li>
            <li><b>Backup requests:</b> ${backupRequests.length}</li>
          </ul>

          <h3>Top Repeat Offenders</h3>
          <table style="width:100%; border-collapse:collapse" border="1" cellpadding="8">
            <tr><th>Plate</th><th>Count</th></tr>
            ${rows || "<tr><td colspan='2'>No repeat offenders yet</td></tr>"}
          </table>

          <p style="margin-top:16px; font-size:12px; color:#555;">
            Report generated from your Supabase account records.
          </p>
        </body>
      </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
      else Alert.alert("Report generated", `Saved at: ${uri}`);

      await addLog("Report generated", "PDF exported");
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to generate report");
    }
  };

  // navigation helper
  const go = (path: string) => {
    setSidebarOpen(false);
    router.push(path as any);
  };

  const logout = async () => {
    try {
      if (supabase) await supabase.auth.signOut();
    } finally {
      router.replace("/");
    }
  };

  if (!authorized) {
    return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={C.accent} /></View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="light-content" />

      {/* Top bar */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.menuBtn} onPress={() => setSidebarOpen(true)}>
          <Text style={styles.menuText}>☰</Text>
        </TouchableOpacity>
        <Text style={styles.topTitle}>Officer Dashboard</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={logout}>
          <Text style={styles.menuText}>⎋</Text>
        </TouchableOpacity>
      </View>

      {/* Sidebar */}
      <Modal visible={sidebarOpen} transparent animationType="none" onRequestClose={() => setSidebarOpen(false)}>
        <View style={styles.overlay}>
          <Animated.View style={[styles.sidebar, { transform: [{ translateX: sidebarX }] }]}>
            <Text style={styles.sideTitle}>Traffic Fine System</Text>
            <Text style={styles.sideSub}>Officer Menu</Text>

            <TouchableOpacity style={styles.sideItem} onPress={() => setSidebarOpen(false)}>
              <Text style={styles.sideItemText}>🏠 Dashboard</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setIssueOpen(true); }}>
              <Text style={styles.sideItemText}>👮 Issue Fine</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setEvidenceOpen(true); }}>
              <Text style={styles.sideItemText}>📷 Capture Evidence</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setRedOpen(true); }}>
              <Text style={styles.sideItemText}>🚨 Add Red Notice</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setBackupOpen(true); }}>
              <Text style={styles.sideItemText}>🚔 Request Backup</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); generatePdfReport(); }}>
              <Text style={styles.sideItemText}>📄 Generate Report (PDF)</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => go("/issue-fines")}>
              <Text style={styles.sideItemText}>➡ Open Issue Fine Page</Text>
            </TouchableOpacity>

            <View style={{ height: 16 }} />
            <TouchableOpacity style={styles.sideLogout} onPress={logout}>
              <Text style={styles.sideLogoutText}>Logout</Text>
            </TouchableOpacity>

            <Text style={styles.sideFooter}>Slide in / slide out sidebar</Text>
          </Animated.View>
          <TouchableOpacity style={styles.overlayTap} onPress={() => setSidebarOpen(false)} />
        </View>
      </Modal>

      {/* Issue Fine Modal */}
      <Modal visible={issueOpen} transparent animationType="slide" onRequestClose={() => setIssueOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>👮 Issue Fine</Text>
            <Text style={styles.modalSub}>Issue a fine to a registered vehicle or enter an unregistered plate.</Text>

            <TextInput
              style={styles.modalInput}
              placeholder="Plate number (e.g. LL 2140)"
              placeholderTextColor={C.muted}
              value={plate}
              onChangeText={setPlate}
              autoCapitalize="characters"
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Offence (e.g. Speeding)"
              placeholderTextColor={C.muted}
              value={offence}
              onChangeText={setOffence}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Location (e.g. M1, BT CBD)"
              placeholderTextColor={C.muted}
              value={fineLocation}
              onChangeText={setFineLocation}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Amount (MWK)"
              placeholderTextColor={C.muted}
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
            />

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setIssueOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={issueFine}>
                <Text style={styles.modalBtnText}>Issue</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Evidence Modal */}
      <Modal visible={evidenceOpen} transparent animationType="slide" onRequestClose={() => setEvidenceOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>📷 Capture Evidence</Text>
            <Text style={styles.modalSub}>Photo preview only. Evidence uploads are not configured yet.</Text>

            <TouchableOpacity style={styles.modalBtn} onPress={pickEvidencePhoto}>
              <Text style={styles.modalBtnText}>Open Camera</Text>
            </TouchableOpacity>

            {evidenceUri ? (
              <View style={{ marginTop: 12 }}>
                <Text style={{ color: C.sub, fontWeight: "900" }}>Preview</Text>
                <Image
                  source={{ uri: evidenceUri }}
                  style={{ width: "100%", height: 200, borderRadius: 14, marginTop: 8, borderWidth: 1, borderColor: C.border }}
                  resizeMode="cover"
                />
                <Text style={{ color: C.muted, marginTop: 8, fontSize: 12 }}>
                  This photo stays on this device and is not attached to a database record.
                </Text>
              </View>
            ) : null}

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setEvidenceOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={() => setEvidenceOpen(false)}><Text style={styles.modalBtnText}>Done</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Red Notice Modal */}
      <Modal visible={redOpen} transparent animationType="slide" onRequestClose={() => setRedOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>🚨 Add Red Notice</Text>
            <Text style={styles.modalSub}>Flag a vehicle/driver with evidence</Text>

            <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
              {(["vehicle", "driver"] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: redType === t ? C.primary : C.border,
                    backgroundColor: redType === t ? "#0B1224" : C.bg,
                    alignItems: "center",
                  }}
                  onPress={() => setRedType(t)}
                >
                  <Text style={{ color: redType === t ? C.accent : C.sub, fontWeight: "900" }}>
                    {t === "vehicle" ? "🚗 Vehicle" : "🧑 Driver"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={styles.modalInput}
              placeholder={redType === "vehicle" ? "Vehicle plate number" : "Driver ID or phone"}
              placeholderTextColor={C.muted}
              value={redTarget}
              onChangeText={setRedTarget}
            />

            <TextInput
              style={[styles.modalInput, { height: 90 }]}
              placeholder="Reason"
              placeholderTextColor={C.muted}
              value={redReason}
              onChangeText={setRedReason}
              multiline
            />

            <TouchableOpacity
              style={[styles.modalBtn, { marginTop: 4 }]}
              onPress={attachRedEvidence}
            >
              <Text style={styles.modalBtnText}>{redEvidenceUri ? "Replace Evidence Photo" : "Attach Evidence Photo"}</Text>
            </TouchableOpacity>

            {redEvidenceUri ? (
              <Image
                source={{ uri: redEvidenceUri }}
                style={{ width: "100%", height: 160, borderRadius: 14, marginTop: 10, borderWidth: 1, borderColor: C.border }}
              />
            ) : null}

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setRedOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={createRedNotice}>
                <Text style={styles.modalBtnText}>Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Backup Modal */}
      <Modal visible={backupOpen} transparent animationType="slide" onRequestClose={() => setBackupOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>🚔 Request Backup</Text>
            <Text style={styles.modalSub}>Send reason + your GPS location</Text>

            <TextInput
              style={[styles.modalInput, { height: 90 }]}
              placeholder="Reason (e.g. dangerous driver, crowd, threat, accident)"
              placeholderTextColor={C.muted}
              value={backupReason}
              onChangeText={setBackupReason}
              multiline
            />

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setBackupOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={requestBackup}>
                <Text style={styles.modalBtnText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Main */}
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 30 }}>
        <Text style={styles.subtitle}>Enforcement & reporting</Text>

        {/* Online/Offline badge */}
        <View style={{ backgroundColor: isOnline ? C.ok : C.danger, padding: 8, borderRadius: 12, marginBottom: 10, alignItems: "center" }}>
          <Text style={{ color: "#fff", fontWeight: "900" }}>{isOnline ? "ONLINE" : "OFFLINE MODE"}</Text>
        </View>

        {/* Stat cards */}
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Total Fines</Text>
            <Text style={styles.statValue}>{stats.total}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Unpaid</Text>
            <Text style={styles.statValue}>{stats.unpaid}</Text>
          </View>
        </View>

        <View style={styles.statCardWide}>
          <Text style={styles.statLabel}>Total Amount (MWK)</Text>
          <Text style={styles.statValue}>{stats.totalAmount.toLocaleString()}</Text>
        </View>

        {/* Graph */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>📈 Last 7 days</Text>
          <Text style={styles.cardSub}>Fines issued per day</Text>
          <View style={styles.barsRow}>
            {stats.buckets.map((v, idx) => {
              const h = Math.round((v / stats.max) * 120);
              return (
                <View key={idx} style={styles.barWrap}>
                  <View style={[styles.bar, { height: h }]} />
                  <Text style={styles.barLabel}>D{idx + 1}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.graphHint}>D7 is today. Chart uses your account fines.</Text>
        </View>

        {/* Quick Actions */}
        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickBtn} onPress={() => setIssueOpen(true)}>
            <Text style={styles.quickText}>👮 Issue</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => setBackupOpen(true)}>
            <Text style={styles.quickText}>🚔 Backup</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => setRedOpen(true)}>
            <Text style={styles.quickText}>🚨 Red</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.quickRow}>
          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={generatePdfReport}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>📄 PDF</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setEvidenceOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>📷 Proof</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setSidebarOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>☰ Menu</Text>
          </TouchableOpacity>
        </View>

        {/* Repeat offenders */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>🔁 Repeat Offenders</Text>
          {stats.repeats.length === 0 ? (
            <Text style={styles.graphHint}>No repeat offenders yet.</Text>
          ) : (
            stats.repeats.slice(0, 5).map(([p, c]) => (
              <View key={p} style={{ marginTop: 10, flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: C.sub, fontWeight: "900" }}>{p}</Text>
                <Text style={{ color: C.accent, fontWeight: "900" }}>{c} fines</Text>
              </View>
            ))
          )}
          <Text style={styles.graphHint}>Based on fines recorded by your account.</Text>
        </View>

        {/* Recent fines list */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>🧾 Recent Fines</Text>
          {fines.slice(0, 5).map((f) => (
            <View
              key={f.id}
              style={{
                marginTop: 10,
                borderWidth: 1,
                borderColor: C.border,
                backgroundColor: C.bg,
                padding: 12,
                borderRadius: 14,
              }}
            >
              <Text style={{ color: C.text, fontWeight: "900" }}>{f.id} • {f.plate}</Text>
              <Text style={{ color: C.muted, marginTop: 4 }}>
                {f.offence} • {f.location} • MWK {f.amount.toLocaleString()}
              </Text>
              <Text style={{ color: f.status === "paid" ? C.ok : C.danger, fontWeight: "900", marginTop: 6 }}>
                {f.status.toUpperCase()}
              </Text>

              <TouchableOpacity
                style={{ marginTop: 10, borderWidth: 1, borderColor: C.border, padding: 10, borderRadius: 12, alignItems: "center" }}
                onPress={() => router.push({
                  pathname: "/fines-details",
                  params: {
                    id: f.id,
                    plate: f.plate,
                    amount: String(f.amount),
                    status: f.status,
                    date: f.issued_at,
                    offence: f.offence,
                    location: f.location,
                    issuedBy: f.officer_id,
                  },
                })}
              >
                <Text style={{ color: C.accent, fontWeight: "900" }}>View fine details</Text>
              </TouchableOpacity>

            </View>
          ))}
        </View>

        {/* Logs */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>📜 Officer Log</Text>
          {logs.length === 0 ? (
            <Text style={styles.graphHint}>No actions yet.</Text>
          ) : (
            logs.slice(0, 10).map((l) => (
              <View key={l.id} style={{ marginTop: 10 }}>
                <Text style={{ color: C.sub, fontWeight: "900" }}>{l.title}</Text>
                {l.detail ? <Text style={{ color: C.muted, marginTop: 2 }}>{l.detail}</Text> : null}
                <Text style={{ color: C.muted, marginTop: 2, fontSize: 12 }}>
                  {new Date(l.created_at).toLocaleString()}
                </Text>
              </View>
            ))
          )}
          <Text style={styles.graphHint}>Saved to your account.</Text>
        </View>

        <Text style={styles.footer}>
          {Platform.OS === "android" ? "Android" : "iOS"} • Officer: Sidebar + Graph + Evidence + Backup + Red Notice + PDF
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    height: 56,
    paddingHorizontal: 14,
    backgroundColor: C.bg,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  menuBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  menuText: { color: C.accent, fontSize: 18, fontWeight: "900" },
  topTitle: { color: C.text, fontWeight: "900", fontSize: 16 },

  container: { flex: 1, backgroundColor: C.bg, padding: 20 },
  subtitle: { fontSize: 14, color: C.sub, textAlign: "center", marginBottom: 14 },

  statsRow: { flexDirection: "row", gap: 12, marginBottom: 12 },
  statCard: { flex: 1, backgroundColor: C.card, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: C.border },
  statCardWide: { backgroundColor: C.card, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: C.border, marginBottom: 14 },
  statLabel: { color: C.muted, fontWeight: "800" },
  statValue: { color: C.text, fontSize: 18, fontWeight: "900", marginTop: 6 },

  graphCard: { backgroundColor: C.card, padding: 16, borderRadius: 16, borderLeftWidth: 5, borderLeftColor: C.accent, marginBottom: 16 },
  graphHint: { color: C.muted, marginTop: 10, fontSize: 12 },

  barsRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 12, height: 150 },
  barWrap: { width: "12%", alignItems: "center", justifyContent: "flex-end" },
  bar: { width: "100%", borderRadius: 10, backgroundColor: C.primary },
  barLabel: { color: C.muted, marginTop: 6, fontSize: 11 },

  sectionTitle: { color: C.sub, fontWeight: "900", marginBottom: 10 },
  quickRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  quickBtn: { flex: 1, backgroundColor: C.primary, paddingVertical: 12, borderRadius: 14, alignItems: "center" },
  quickText: { color: "#fff", fontWeight: "900" },

  footer: { color: C.muted, textAlign: "center", marginTop: 8, fontSize: 12 },

  // sidebar
  overlay: { flex: 1, flexDirection: "row", backgroundColor: "rgba(0,0,0,0.62)" },
  overlayTap: { flex: 1 },
  sidebar: { width: 280, backgroundColor: "#111111", padding: 16, borderRightWidth: 1, borderRightColor: "#2B2B2B" },
  sideTitle: { color: "#F3F4F6", fontSize: 18, fontWeight: "900" },
  sideSub: { color: C.muted, marginTop: 4, marginBottom: 10 },
  sideItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#2B2B2B" },
  sideItemText: { color: C.sub, fontWeight: "800" },
  sideLogout: { backgroundColor: "#292929", paddingVertical: 12, borderRadius: 14, alignItems: "center" },
  sideLogoutText: { color: "#fff", fontWeight: "900" },
  sideFooter: { color: C.muted, fontSize: 12, marginTop: 10 },

  // modals
  modalWrap: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  modalCard: { backgroundColor: C.card, padding: 16, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: C.border },
  modalTitle: { color: C.accent, fontSize: 18, fontWeight: "900" },
  modalSub: { color: C.muted, marginTop: 6, marginBottom: 12 },
  modalInput: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 14, color: "#fff", marginBottom: 10 },
  modalRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  modalBtn: { flex: 1, backgroundColor: C.primary, padding: 14, borderRadius: 14, alignItems: "center" },
  modalBtnText: { color: "#fff", fontWeight: "900" },
  modalBtnGhost: { flex: 1, borderWidth: 1, borderColor: C.border, padding: 14, borderRadius: 14, alignItems: "center" },
  modalBtnGhostText: { color: C.sub, fontWeight: "900" },

  cardTitle: { fontSize: 16, fontWeight: "bold", color: C.text },
  cardSub: { fontSize: 13, color: C.muted, marginTop: 4 },
});
