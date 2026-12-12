import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  Animated,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Modal,
  TextInput,
} from "react-native";
import { useRouter } from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as Location from "expo-location";
import NetInfo from "@react-native-community/netinfo";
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

type Fine = {
  id: string;
  plate: string;
  offence: string;
  amount: number;
  status: "paid" | "unpaid";
  issued_at: string;
  paid_at?: string | null;
};

type LogItem = {
  id: string;
  title: string;
  detail?: string;
  created_at: string;
};

type Appeal = {
  id: string;
  fine_id: string;
  reason: string;
  status: "submitted" | "reviewing" | "resolved";
  created_at: string;
};

export default function DriverHome() {
  const router = useRouter();
  const sidebarX = useRef(new Animated.Value(-280)).current;
  const authorized = useRequireRole("driver");

  // Sidebar
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    Animated.timing(sidebarX, {
      toValue: sidebarOpen ? 0 : -280,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [sidebarOpen, sidebarX]);

  // Help modal
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpReason, setHelpReason] = useState("");

  // Receipt modal
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptFineId, setReceiptFineId] = useState<string>("");

  // ✅ Pay modal (NEW)
  const [payOpen, setPayOpen] = useState(false);
  const [payFineId, setPayFineId] = useState<string>("");
  const [payMethod, setPayMethod] = useState<"TNM Mpamba" | "Airtel Money" | "Bank Card">("TNM Mpamba");
  const [payPhone, setPayPhone] = useState("");

  // Online/offline
  const [isOnline, setIsOnline] = useState(true);

  // Appeal modal
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealReason, setAppealReason] = useState("");
  const [appealFineId, setAppealFineId] = useState<string>("");

  // Stored data
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);

  // ✅ FINES are now state + saved to storage
  const [fines, setFines] = useState<Fine[]>([]);

  const paidFines = fines.filter((f) => f.status === "paid");

  // Load account-owned data from Supabase.
  useEffect(() => {
    (async () => {
      if (!supabase) return;
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const [fineResult, logResult, appealResult] = await Promise.all([
        supabase.from("fines").select("id,plate,offence,amount,status,issued_at,paid_at").eq("driver_id", auth.user.id).order("issued_at", { ascending: false }),
        supabase.from("activity_logs").select("id,title,detail,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(12),
        supabase.from("appeals").select("id,fine_id,reason,status,created_at").eq("driver_id", auth.user.id).order("created_at", { ascending: false }).limit(20),
      ]);
      if (fineResult.error || logResult.error || appealResult.error) {
        Alert.alert("Could not load dashboard", fineResult.error?.message ?? logResult.error?.message ?? appealResult.error?.message);
      }
      setFines((fineResult.data ?? []) as Fine[]);
      setLogs((logResult.data ?? []) as LogItem[]);
      setAppeals((appealResult.data ?? []) as Appeal[]);
    })();
  }, []);

  // Connectivity
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => setIsOnline(!!state.isConnected));
    return () => unsub();
  }, []);

  const addLog = async (title: string, detail?: string) => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { data, error } = await supabase.from("activity_logs").insert({ user_id: auth.user.id, title, detail: detail ?? null }).select("id,title,detail,created_at").single();
    if (error) return Alert.alert("Could not save activity", error.message);
    if (data) setLogs((current) => [data as LogItem, ...current].slice(0, 12));
  };

  const addAppeal = async (fineId: string, reason: string) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Please sign in again.");
    const { data, error } = await supabase.from("appeals").insert({ fine_id: fineId, driver_id: auth.user.id, reason }).select("id,fine_id,reason,status,created_at").single();
    if (error) throw error;
    if (data) setAppeals((current) => [data as Appeal, ...current].slice(0, 20));
  };

  const stats = useMemo(() => {
    const total = fines.length;
    const paid = fines.filter((f) => f.status === "paid").length;
    const unpaid = total - paid;

    const totalPaidAmount = fines.filter((f) => f.status === "paid").reduce((s, f) => s + f.amount, 0);
    const totalUnpaidAmount = fines.filter((f) => f.status === "unpaid").reduce((s, f) => s + f.amount, 0);

    const days = 7;
    const now = new Date();
    const buckets = Array.from({ length: days }, () => 0);

    fines.forEach((f) => {
      const d = new Date(f.issued_at);
      const diff = Math.floor((now.getTime() - d.getTime()) / 86400000);
      if (diff >= 0 && diff < days) buckets[days - 1 - diff] += 1;
    });

    const max = Math.max(1, ...buckets);
    const riskScore = Math.min(100, unpaid * 15 + total * 5);

    return { total, paid, unpaid, totalPaidAmount, totalUnpaidAmount, buckets, max, riskScore };
  }, [fines]);

  const generateReceiptPdf = async (fineId: string) => {
    const fine = fines.find((f) => f.id === fineId);
    if (!fine) return Alert.alert("Not found", "Select a fine first.");
    if (fine.status !== "paid") return Alert.alert("Not paid", "Receipts are only for PAID fines.");

    try {
      const html = `
      <html>
        <body style="font-family: Arial; padding: 18px;">
          <h2>Traffic Fine Receipt</h2>
          <p><b>Receipt Date:</b> ${new Date().toLocaleString()}</p>
          <hr/>
          <h3>Payment Details</h3>
          <table style="width:100%; border-collapse: collapse;">
            <tr><td><b>Fine ID</b></td><td>${fine.id}</td></tr>
            <tr><td><b>Plate</b></td><td>${fine.plate}</td></tr>
            <tr><td><b>Offence</b></td><td>${fine.offence}</td></tr>
            <tr><td><b>Amount Paid</b></td><td>MWK ${fine.amount.toLocaleString()}</td></tr>
            <tr><td><b>Status</b></td><td>PAID</td></tr>
            <tr><td><b>Issued At</b></td><td>${new Date(fine.issued_at).toLocaleString()}</td></tr>
            <tr><td><b>Paid At</b></td><td>${fine.paid_at ? new Date(fine.paid_at).toLocaleString() : "N/A"}</td></tr>
          </table>
          <p style="margin-top:16px; font-size:12px; color:#555;">
            System-generated receipt based on account records.
          </p>
        </body>
      </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
      else Alert.alert("Receipt generated", `Saved at: ${uri}`);

      await addLog("Receipt downloaded", `Fine ${fine.id} • MWK ${fine.amount.toLocaleString()}`);
      setReceiptOpen(false);
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to generate receipt");
    }
  };

  const startPayment = () => Alert.alert("Online payment unavailable", "Payments have not yet been connected to a payment provider. No payment has been made.");

  const requestPoliceHelp = async () => {
    if (!helpReason.trim()) return Alert.alert("Missing reason", "Describe what help you need.");

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return Alert.alert("Permission denied", "Location permission is required.");

      const loc = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = loc.coords;

      if (!supabase) throw new Error("Supabase is not configured.");
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const { data, error } = await supabase.from("complaints").insert({ complainant_id: auth.user.id, subject: "Police assistance request", detail: helpReason.trim(), location: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` }).select("id").single();
      if (error) throw error;

      Alert.alert("Help request recorded", `Reference: ${data.id}. Contact local emergency services directly if you are in immediate danger.`);

      setHelpReason("");
      setHelpOpen(false);
    } catch (e: any) {
      Alert.alert("Error", e?.message ?? "Failed to request help");
    }
  };

  const submitAppeal = async () => {
    if (!appealFineId) return Alert.alert("Select fine", "Choose which fine you are appealing.");
    if (!appealReason.trim()) return Alert.alert("Missing reason", "Write why you are appealing.");

    try {
      await addAppeal(appealFineId, appealReason.trim());
      await addLog("Appeal submitted", `Fine ${appealFineId}`);
      Alert.alert("Appeal submitted", `Fine: ${appealFineId}. It is now in the administrator review queue.`);
      setAppealReason(""); setAppealOpen(false);
    } catch (error) { Alert.alert("Appeal not submitted", error instanceof Error ? error.message : "Please try again."); }
  };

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

  const unpaidExists = fines.some((f) => f.status === "unpaid");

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
        <Text style={styles.topTitle}>Driver Dashboard</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={logout}>
          <Text style={styles.menuText}>⎋</Text>
        </TouchableOpacity>
      </View>

      {/* Sidebar */}
      <Modal visible={sidebarOpen} transparent animationType="none" onRequestClose={() => setSidebarOpen(false)}>
        <View style={styles.overlay}>
          <Animated.View style={[styles.sidebar, { transform: [{ translateX: sidebarX }] }]}>
            <Text style={styles.sideTitle}>Traffic Fine System</Text>
            <Text style={styles.sideSub}>Driver Menu</Text>

            <TouchableOpacity style={styles.sideItem} onPress={() => setSidebarOpen(false)}>
              <Text style={styles.sideItemText}>🏠 Dashboard</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => go("/fines")}>
              <Text style={styles.sideItemText}>🧾 My Fines</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setPayOpen(true); }}>
              <Text style={styles.sideItemText}>💳 Pay Fine</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => go("/vehicles")}>
              <Text style={styles.sideItemText}>🚙 My Vehicles</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => go("/notifications")}>
              <Text style={styles.sideItemText}>🔔 Notifications</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setReceiptOpen(true); }}>
              <Text style={styles.sideItemText}>📄 Download Receipt</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sideItem}
              onPress={() => {
                setSidebarOpen(false);
                setAppealFineId(fines[0]?.id ?? "");
                setAppealOpen(true);
              }}
            >
              <Text style={styles.sideItemText}>⚖ Appeal Fine</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.sideItem} onPress={() => { setSidebarOpen(false); setHelpOpen(true); }}>
              <Text style={styles.sideItemText}>🚔 Request Police Help</Text>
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

      {/* ✅ Pay Fine Modal */}
      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>💳 Pay Fine</Text>
            <Text style={styles.modalSub}>Online payments are not available yet. No payment will be processed here.</Text>

            <Text style={{ color: C.sub, fontWeight: "900", marginBottom: 8 }}>Select Unpaid Fine</Text>

            {!unpaidExists ? (
              <View style={{ backgroundColor: C.bg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border }}>
                <Text style={{ color: C.text, fontWeight: "900" }}>No unpaid fines 🎉</Text>
                <Text style={{ color: C.muted, marginTop: 6 }}>You have nothing to pay right now.</Text>
              </View>
            ) : (
              fines
                .filter((f) => f.status === "unpaid")
                .map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    style={[
                      styles.pickRow,
                      payFineId === f.id && { borderColor: C.primary, backgroundColor: "#0B1224" },
                    ]}
                    onPress={() => setPayFineId(f.id)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: C.text, fontWeight: "900" }}>
                        {f.id} • {f.plate}
                      </Text>
                      <Text style={{ color: C.muted, marginTop: 4 }}>
                        {f.offence} • MWK {f.amount.toLocaleString()}
                      </Text>
                    </View>
                    <Text style={{ color: C.danger, fontWeight: "900" }}>UNPAID</Text>
                  </TouchableOpacity>
                ))
            )}

            <Text style={{ color: C.sub, fontWeight: "900", marginTop: 6 }}>Payment method</Text>

            <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
              {(["TNM Mpamba", "Airtel Money", "Bank Card"] as const).map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPayMethod(m)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: payMethod === m ? C.primary : C.border,
                    backgroundColor: payMethod === m ? "#0B1224" : C.bg,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: payMethod === m ? C.accent : C.sub, fontWeight: "900", fontSize: 12 }}>
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {payMethod !== "Bank Card" ? (
              <TextInput
                style={[styles.modalInput, { marginTop: 12 }]}
                placeholder="Mobile money number (e.g. 0888xxxxxx)"
                placeholderTextColor={C.muted}
                value={payPhone}
                onChangeText={setPayPhone}
                keyboardType="phone-pad"
              />
            ) : null}

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setPayOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalBtn,
                  { opacity: unpaidExists && !!payFineId ? 1 : 0.5 },
                ]}
                onPress={startPayment}
                disabled={!unpaidExists || !payFineId}
              >
                <Text style={styles.modalBtnText}>Pay & Open Receipt</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Police Help Modal */}
      <Modal visible={helpOpen} transparent animationType="slide" onRequestClose={() => setHelpOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>🚔 Request Police Help</Text>
            <Text style={styles.modalSub}>Send your reason + GPS location</Text>

            <TextInput
              style={[styles.modalInput, { height: 90 }]}
              placeholder="What happened? (e.g. accident, threat, harassment, road block)"
              placeholderTextColor={C.muted}
              value={helpReason}
              onChangeText={setHelpReason}
              multiline
            />

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setHelpOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={requestPoliceHelp}>
                <Text style={styles.modalBtnText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Appeal Modal */}
      <Modal visible={appealOpen} transparent animationType="slide" onRequestClose={() => setAppealOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>⚖ Appeal Fine</Text>
            <Text style={styles.modalSub}>Choose the fine, then explain why</Text>

            <Text style={{ color: C.sub, fontWeight: "900", marginBottom: 8 }}>Select Fine</Text>

            {fines.map((f) => (
              <TouchableOpacity
                key={f.id}
                style={[
                  styles.pickRow,
                  appealFineId === f.id && { borderColor: C.primary, backgroundColor: "#0B1224" },
                ]}
                onPress={() => setAppealFineId(f.id)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontWeight: "900" }}>
                    {f.id} • {f.plate}
                  </Text>
                  <Text style={{ color: C.muted, marginTop: 4 }}>
                    {f.offence} • MWK {f.amount.toLocaleString()} • {f.status.toUpperCase()}
                  </Text>
                </View>
                <Text style={{ color: f.status === "paid" ? C.ok : C.danger, fontWeight: "900" }}>
                  {f.status === "paid" ? "PAID" : "UNPAID"}
                </Text>
              </TouchableOpacity>
            ))}

            <TextInput
              style={[styles.modalInput, { height: 90 }]}
              placeholder="Reason for appeal"
              placeholderTextColor={C.muted}
              value={appealReason}
              onChangeText={setAppealReason}
              multiline
            />

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setAppealOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalBtn} onPress={submitAppeal}>
                <Text style={styles.modalBtnText}>Submit</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Receipt Modal */}
      <Modal visible={receiptOpen} transparent animationType="slide" onRequestClose={() => setReceiptOpen(false)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>📄 Download Receipt</Text>
            <Text style={styles.modalSub}>Receipts are available for PAID fines only</Text>

            {paidFines.length === 0 ? (
              <View style={{ backgroundColor: C.bg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border }}>
                <Text style={{ color: C.text, fontWeight: "900" }}>No paid fines</Text>
                <Text style={{ color: C.muted, marginTop: 6 }}>Pay a fine first to download a receipt.</Text>
              </View>
            ) : (
              <>
                <Text style={{ color: C.sub, fontWeight: "900", marginBottom: 8 }}>Select Fine</Text>

                {paidFines.map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    style={[
                      styles.pickRow,
                      receiptFineId === f.id && { borderColor: C.primary, backgroundColor: "#0B1224" },
                    ]}
                    onPress={() => setReceiptFineId(f.id)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: C.text, fontWeight: "900" }}>{f.id} • {f.plate}</Text>
                      <Text style={{ color: C.muted, marginTop: 4 }}>{f.offence} • MWK {f.amount.toLocaleString()}</Text>
                    </View>
                    <Text style={{ color: C.ok, fontWeight: "900" }}>PAID</Text>
                  </TouchableOpacity>
                ))}
              </>
            )}

            <View style={styles.modalRow}>
              <TouchableOpacity style={styles.modalBtnGhost} onPress={() => setReceiptOpen(false)}>
                <Text style={styles.modalBtnGhostText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { opacity: paidFines.length ? 1 : 0.5 }]}
                onPress={() => paidFines.length && generateReceiptPdf(receiptFineId)}
                disabled={!paidFines.length}
              >
                <Text style={styles.modalBtnText}>Download</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Main content */}
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 30 }}>
        <Text style={styles.subtitle}>My status & actions</Text>

        {/* Online/Offline */}
        <View style={{ backgroundColor: isOnline ? C.ok : C.danger, padding: 8, borderRadius: 12, marginBottom: 10, alignItems: "center" }}>
          <Text style={{ color: "#fff", fontWeight: "900" }}>{isOnline ? "ONLINE" : "OFFLINE MODE"}</Text>
        </View>

        {/* Role badge */}
        <View style={{ backgroundColor: C.card, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: C.border, marginBottom: 12 }}>
          <Text style={{ color: C.accent, fontWeight: "900" }}>🪪 Role: Verified Driver</Text>
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Total Fines</Text>
            <Text style={styles.statValue}>{stats.total}</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Unpaid</Text>
            <Text style={[styles.statValue, { color: stats.unpaid ? "#fff" : C.ok }]}>{stats.unpaid}</Text>
          </View>
        </View>

        <View style={styles.statCardWide}>
          <Text style={styles.statLabel}>Unpaid amount</Text>
          <Text style={styles.statValue}>MWK {stats.totalUnpaidAmount.toLocaleString()}</Text>
        </View>

        {/* Risk score */}
        <View style={{
          backgroundColor: C.card,
          padding: 16,
          borderRadius: 16,
          borderLeftWidth: 5,
          borderLeftColor: stats.riskScore > 50 ? C.danger : C.accent,
          marginBottom: 16
        }}>
          <Text style={{ color: C.muted, fontWeight: "800" }}>Risk Score</Text>
          <Text style={{ color: stats.riskScore > 50 ? C.danger : C.text, fontSize: 22, fontWeight: "900", marginTop: 6 }}>
            {stats.riskScore}%
          </Text>
          <Text style={{ color: C.muted, marginTop: 4 }}>Based on unpaid fines & history</Text>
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

          <Text style={styles.graphHint}>D7 is today. This chart uses your account fines.</Text>
        </View>

        {/* Activity log */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>📜 Activity Log</Text>
          {logs.length === 0 ? (
            <Text style={styles.graphHint}>No activity yet.</Text>
          ) : (
            logs.map((l) => (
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

        {/* Appeals preview */}
        <View style={styles.graphCard}>
          <Text style={styles.cardTitle}>⚖ Appeals</Text>
          {appeals.length === 0 ? (
            <Text style={styles.graphHint}>No appeals submitted.</Text>
          ) : (
            appeals.slice(0, 3).map((a) => (
              <View key={a.id} style={{ marginTop: 10 }}>
                <Text style={{ color: C.sub, fontWeight: "900" }}>Fine {a.fine_id}</Text>
                <Text style={{ color: C.muted, marginTop: 2 }}>{a.reason}</Text>
                <Text style={{ color: C.accent, marginTop: 2, fontWeight: "900" }}>{a.status.toUpperCase()}</Text>
              </View>
            ))
          )}
          <Text style={styles.graphHint}>Statuses update when an administrator reviews your appeal.</Text>
        </View>

        {/* Quick actions */}
        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push("/fines")}>
            <Text style={styles.quickText}>🧾 My Fines</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push("/vehicles")}>
            <Text style={styles.quickText}>🚙 Vehicles</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push("/notifications")}>
            <Text style={styles.quickText}>🔔 Alerts</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.quickRow}>
          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setPayOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>💳 Pay</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setReceiptOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>📄 Receipt</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setHelpOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>🚔 Help</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.quickRow}>
          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: C.card, borderWidth: 1, borderColor: C.border }]}
            onPress={() => setAppealOpen(true)}
          >
            <Text style={[styles.quickText, { color: C.accent }]}>⚖ Appeal</Text>
          </TouchableOpacity>

          <View style={{ flex: 1 }} />
          <View style={{ flex: 1 }} />
        </View>

        <Text style={styles.footer}>
          {Platform.OS === "android" ? "Android" : "iOS"} • Pay Fine + Auto Receipt + Storage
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

  pickRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.bg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border, marginBottom: 10 },

  cardTitle: { fontSize: 16, fontWeight: "bold", color: C.text },
  cardSub: { fontSize: 13, color: C.muted, marginTop: 4 },
});
