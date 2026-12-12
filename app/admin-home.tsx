import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Animated, Linking, Modal, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { createClient } from "@supabase/supabase-js";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { useRequireRole } from "../lib/useRequireRole";
import { supabase, supabasePublishableKey, supabaseUrl } from "../lib/supabaseClient";

const C = { bg: "#061A2B", card: "#0C2D48", border: "#24506E", text: "#FFFFFF", sub: "#C7D9E8", muted: "#94AFC3", gold: "#F5C542", primary: "#1479B8", ok: "#22C55E", danger: "#EF4444", purple: "#A78BFA" };
type Role = "driver" | "officer" | "admin";
type RequestStatus = "pending" | "approved" | "rejected";
type Request = { id: string; source: "admin_requests" | "appeals"; type: string; subject: string; detail: string; status: RequestStatus; at: string };
type UserProfile = { id: string; name: string; email: string; role: Role };
type Vehicle = { id: string; plate: string; owner_id: string | null; make: string | null; model: string | null };
type Complaint = { id: string; complainant_id: string | null; subject: string; detail: string; location: string | null; evidence_paths: string[]; media_review_status: "pending" | "review_required" | "cleared"; status: "submitted" | "reviewing" | "resolved" | "rejected"; created_at: string };
type Notice = { id: string; notice_type: "vehicle" | "driver"; target: string; reason: string; created_at: string };
type Fine = { id: string; plate: string; offence: string; amount: number; status: string; issued_at: string; paid_at: string | null; location: string | null };
type PersonCase = { fines: Fine[]; vehicles: Vehicle[]; appeals: any[]; complaints: Complaint[]; requests: any[]; notices: any[] };
type DashboardStats = { users: number; vehicles: number; fines: number; unpaid_fines: number; paid_fines: number; paid_amount: number; unpaid_amount: number; open_appeals: number; appeals: number; open_requests: number; open_complaints: number; complaints: number; vehicle_bans: number; driver_bans: number; fines_30d: number; complaints_30d: number };
const EMPTY_STATS: DashboardStats = { users: 0, vehicles: 0, fines: 0, unpaid_fines: 0, paid_fines: 0, paid_amount: 0, unpaid_amount: 0, open_appeals: 0, appeals: 0, open_requests: 0, open_complaints: 0, complaints: 0, vehicle_bans: 0, driver_bans: 0, fines_30d: 0, complaints_30d: 0 };
type AdminLog = { id: string; title: string; detail: string | null; created_at: string };

async function fetchAllRows<T>(page: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await page(start, start + 999);
    if (error) return { data: rows, error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < 1000) return { data: rows, error: null };
  }
}

export default function AdminHome() {
  const router = useRouter();
  const authorized = useRequireRole("admin");
  const sidebarX = useRef(new Animated.Value(-280)).current;
  const scrollRef = useRef<any>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [requests, setRequests] = useState<Request[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [personCase, setPersonCase] = useState<PersonCase | null>(null);
  const [caseLoading, setCaseLoading] = useState(false);
  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<Role>("driver");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [sectionY, setSectionY] = useState({ approvals: 0, complaints: 0, users: 0, vehicles: 0, activity: 0 });

  const loadDashboard = useCallback(async () => {
    const client = supabase;
    if (!client) { setLoading(false); return; }
    setLoading(true);
    const [statsResult, rq, ap, us, vh, cp, logs, ns] = await Promise.all([
      client.rpc("admin_dashboard_stats"),
      fetchAllRows((start, end) => client.from("admin_requests").select("id,request_type,subject,detail,status,created_at").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("appeals").select("id,fine_id,reason,status,created_at").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("profiles").select("id,email,full_name,role").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("vehicles").select("id,plate,owner_id,make,model").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("complaints").select("id,complainant_id,subject,detail,location,evidence_paths,media_review_status,status,created_at").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("activity_logs").select("id,title,detail,created_at").order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("red_notices").select("id,notice_type,target,reason,created_at").order("created_at", { ascending: false }).range(start, end)),
    ]);
    const firstError = statsResult.error ?? rq.error ?? ap.error ?? us.error ?? vh.error ?? cp.error ?? logs.error ?? ns.error;
    if (firstError) Alert.alert("Could not load admin dashboard", firstError.message);
    if (statsResult.data) setStats({ ...EMPTY_STATS, ...(statsResult.data as DashboardStats) });
    const adminRequests: Request[] = (rq.data ?? []).map((r: any) => ({ id: r.id, source: "admin_requests", type: r.request_type.replaceAll("_", " "), subject: r.subject, detail: r.detail, status: r.status, at: r.created_at }));
    const appealRequests: Request[] = (ap.data ?? []).map((a: any) => ({ id: a.id, source: "appeals", type: "Appeal", subject: a.fine_id, detail: a.reason, status: a.status === "resolved" ? "approved" : a.status === "rejected" ? "rejected" : "pending", at: a.created_at }));
    setRequests([...adminRequests, ...appealRequests].sort((a, b) => b.at.localeCompare(a.at)));
    setUsers((us.data ?? []).map((u: any) => ({ id: u.id, name: u.full_name || u.email, email: u.email, role: u.role })));
    setVehicles((vh.data ?? []) as Vehicle[]);
    setComplaints((cp.data ?? []) as Complaint[]);
    setAdminLogs((logs.data ?? []) as AdminLog[]);
    setNotices((ns.data ?? []) as Notice[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useEffect(() => { Animated.timing(sidebarX, { toValue: sidebarOpen ? 0 : -280, duration: 220, useNativeDriver: true }).start(); }, [sidebarOpen, sidebarX]);
  const pendingRequests = useMemo(() => requests.filter((r) => r.status === "pending"), [requests]);

  const logAdminAction = async (title: string, detail: string) => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { error } = await supabase.from("activity_logs").insert({ user_id: auth.user.id, title, detail });
    if (error) Alert.alert("Action saved, audit log failed", error.message);
  };

  const jumpTo = (section: keyof typeof sectionY) => { setSidebarOpen(false); setTimeout(() => scrollRef.current?.scrollTo({ y: sectionY[section], animated: true }), 100); };
  const logout = async () => { try { await supabase?.auth.signOut(); } finally { router.replace("/"); } };

  const decide = async (request: Request, approve: boolean) => {
    if (!supabase) return;
    const result = request.source === "admin_requests"
      ? await supabase.rpc("admin_decide_request", { request_id: request.id, approve })
      : await supabase.from("appeals").update({ status: approve ? "resolved" : "rejected" }).eq("id", request.id);
    if (result.error) return Alert.alert("Decision not saved", result.error.message);
    await logAdminAction(approve ? "Approval granted" : "Approval rejected", `${request.type}: ${request.subject}`);
    await loadDashboard();
  };

  const openPerson = async (person: UserProfile) => {
    setSelectedUser(person); setPersonCase(null); setCaseLoading(true);
    const client = supabase;
    if (!client) { setCaseLoading(false); return; }
    const [f, v, a, c, r, n] = await Promise.all([
      fetchAllRows((start, end) => client.from("fines").select("id,plate,offence,amount,status,issued_at,paid_at,location").eq("driver_id", person.id).order("issued_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("vehicles").select("id,plate,owner_id,make,model").eq("owner_id", person.id).order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("appeals").select("id,fine_id,reason,status,created_at").eq("driver_id", person.id).order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("complaints").select("id,complainant_id,subject,detail,location,evidence_paths,media_review_status,status,created_at").eq("complainant_id", person.id).order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("admin_requests").select("id,request_type,subject,detail,status,created_at").eq("requester_id", person.id).order("created_at", { ascending: false }).range(start, end)),
      fetchAllRows((start, end) => client.from("red_notices").select("id,notice_type,target,reason,created_at").eq("target", person.id).order("created_at", { ascending: false }).range(start, end)),
    ]);
    const error = f.error ?? v.error ?? a.error ?? c.error ?? r.error ?? n.error;
    if (error) Alert.alert("Could not load person history", error.message);
    setPersonCase({ fines: (f.data ?? []) as Fine[], vehicles: (v.data ?? []) as Vehicle[], appeals: a.data ?? [], complaints: (c.data ?? []) as Complaint[], requests: r.data ?? [], notices: n.data ?? [] });
    setCaseLoading(false);
  };

  const openFine = (fine: Fine) => {
    setSelectedUser(null);
    router.push({ pathname: "/fines-details", params: { id: fine.id, plate: fine.plate, amount: String(fine.amount), status: fine.status, date: fine.issued_at, offence: fine.offence, location: fine.location ?? "", paidAt: fine.paid_at ?? "" } });
  };

  const updateComplaint = async (complaint: Complaint, field: "status" | "media_review_status", value: string) => {
    if (!supabase) return;
    const { error } = await supabase.from("complaints").update({ [field]: value }).eq("id", complaint.id);
    if (error) return Alert.alert("Case update failed", error.message);
    setComplaints((current) => current.map((c) => c.id === complaint.id ? { ...c, [field]: value } as Complaint : c));
    setSelectedComplaint((current) => current?.id === complaint.id ? { ...current, [field]: value } as Complaint : current);
    setPersonCase((current) => current ? { ...current, complaints: current.complaints.map((c) => c.id === complaint.id ? { ...c, [field]: value } as Complaint : c) } : current);
  };

  const downloadEvidence = async (path: string) => {
    if (!supabase) return;
    setDownloading(path);
    try {
      const { data, error } = await supabase.storage.from("complaint-evidence").createSignedUrl(path, 300);
      if (error || !data?.signedUrl) throw error ?? new Error("Could not create a secure download link.");
      const fileName = path.split("/").pop()?.replace(/[^a-zA-Z0-9._-]/g, "_") || "case-evidence";
      if (FileSystem.documentDirectory && await Sharing.isAvailableAsync()) {
        const local = await FileSystem.downloadAsync(data.signedUrl, `${FileSystem.documentDirectory}${Date.now()}-${fileName}`);
        await Sharing.shareAsync(local.uri, { mimeType: fileName.endsWith(".mp4") || fileName.endsWith(".mov") ? "video/mp4" : "image/jpeg", dialogTitle: "Save or share case evidence" });
      } else await Linking.openURL(data.signedUrl);
    } catch (error) { Alert.alert("Evidence unavailable", error instanceof Error ? error.message : "Please try again."); }
    finally { setDownloading(null); }
  };

  const createUser = async () => {
    if (!newName.trim() || !newEmail.trim() || newPassword.length < 8) return Alert.alert("Complete the account form", "Enter the person’s name, a valid email, and a password of at least 8 characters.");
    if (!supabase || !supabaseUrl || !supabasePublishableKey) return Alert.alert("Supabase unavailable", "Check the app configuration.");
    setBusy(true);
    const authClient = createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    try {
      const { data, error } = await authClient.auth.signUp({ email: newEmail.trim(), password: newPassword, options: { data: { full_name: newName.trim() } } });
      if (error) throw error;
      if (!data.user) throw new Error("Supabase did not return the new account. Check project email signup settings.");
      const { error: roleError } = await supabase.from("profiles").update({ role: newRole, full_name: newName.trim() }).eq("id", data.user.id);
      if (roleError) throw roleError;
      await logAdminAction("Account created", `${newEmail.trim()} assigned role ${newRole}`);
      setAddOpen(false); setNewName(""); setNewEmail(""); setNewPassword(""); setNewRole("driver");
      Alert.alert("Account created", `The ${newRole} account was created. The user may need to confirm their email before signing in.`);
      await loadDashboard();
    } catch (error) { Alert.alert("Could not create account", error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  };

  const deleteUser = (user: UserProfile) => Alert.alert("Delete account?", `Remove ${user.email} from this system? Related case records are retained with the person reference anonymized. This cannot be undone.`, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete account", style: "destructive", onPress: () => { void (async () => { if (!supabase) return; setBusy(true); await logAdminAction("Account deletion requested", user.email); const { error } = await supabase.rpc("admin_delete_user", { target_user_id: user.id }); setBusy(false); if (error) return Alert.alert("Account not deleted", error.message); setSelectedUser(null); await loadDashboard(); })(); } },
  ]);

  const changeRole = async (user: UserProfile, role: Role) => {
    if (!supabase) return;
    const { error } = await supabase.from("profiles").update({ role }).eq("id", user.id);
    if (error) return Alert.alert("Role update failed", error.message);
    await logAdminAction("Account role changed", `${user.email}: ${user.role} → ${role}`);
    setUsers((current) => current.map((u) => u.id === user.id ? { ...u, role } : u));
    setSelectedUser({ ...user, role });
  };

  const removeNotice = (notice: Notice) => Alert.alert("Lift this ban?", `Remove the ${notice.notice_type} notice for ${notice.target}?`, [
    { text: "Cancel", style: "cancel" },
    { text: "Lift ban", style: "destructive", onPress: () => { void (async () => { if (!supabase) return; const { error } = await supabase.from("red_notices").delete().eq("id", notice.id); if (error) return Alert.alert("Ban not removed", error.message); await logAdminAction("Ban lifted", `${notice.notice_type}: ${notice.target}`); setNotices((current) => current.filter((n) => n.id !== notice.id)); })(); } },
  ]);

  if (!authorized) return <View style={[s.page, s.center]}><ActivityIndicator color={C.gold} /></View>;
  return <View style={s.page}>
    <StatusBar barStyle="light-content" />
    <View style={s.top}>
      <TouchableOpacity style={s.menuBtn} onPress={() => setSidebarOpen(true)} accessibilityLabel="Open admin menu"><Text style={s.menuText}>☰</Text></TouchableOpacity>
      <View style={{ flex: 1, marginLeft: 12 }}><Text style={s.brand}>MALAWI POLICE SERVICE</Text><Text style={s.title}>Master Administration</Text></View>
      <TouchableOpacity onPress={logout}><Text style={s.logout}>Logout</Text></TouchableOpacity>
    </View>
    <Modal visible={sidebarOpen} transparent animationType="none" onRequestClose={() => setSidebarOpen(false)}><View style={s.overlay}><Animated.View style={[s.sidebar, { transform: [{ translateX: sidebarX }] }]}><Text style={s.sideTitle}>MALAWI POLICE SERVICE</Text><Text style={s.sideSub}>Admin Menu</Text>{(["approvals", "complaints", "users", "vehicles"] as const).map((name) => <TouchableOpacity key={name} style={s.sideItem} onPress={() => jumpTo(name)}><Text style={s.sideItemText}>{name === "approvals" ? "✓  Approvals and bans" : name === "complaints" ? "▤  Complaints and evidence" : name === "users" ? "♙  Users and accounts" : "▣  Vehicle register"}</Text></TouchableOpacity>)}<View style={{ flex: 1 }} /><TouchableOpacity style={s.sideLogout} onPress={logout}><Text style={s.sideLogoutText}>Logout</Text></TouchableOpacity></Animated.View><TouchableOpacity style={s.overlayTap} onPress={() => setSidebarOpen(false)} /></View></Modal>

    <ScrollView ref={scrollRef} contentContainerStyle={s.content}>
      <View style={s.notice}><View style={{ flex: 1 }}><Text style={s.noticeTitle}>System oversight</Text><Text style={s.noticeText}>Live totals, approval decisions, account and case review. Ban decisions are recorded as active vehicle or driver notices.</Text></View><TouchableOpacity onPress={() => void loadDashboard()}><Text style={s.refresh}>Refresh</Text></TouchableOpacity></View>
      {loading ? <ActivityIndicator color={C.gold} style={{ marginBottom: 14 }} /> : null}
      <View style={s.statsGrid}>
        <Stat label="Users" value={stats.users} /><Stat label="Vehicles" value={stats.vehicles} /><Stat label="All fines" value={stats.fines} />
        <Stat label="Unpaid fines" value={stats.unpaid_fines} /><Stat label="Paid · MWK" value={stats.paid_amount.toLocaleString()} /><Stat label="Outstanding · MWK" value={stats.unpaid_amount.toLocaleString()} />
        <Stat label="Pending approvals" value={stats.open_appeals + stats.open_requests} /><Stat label="Open complaints" value={stats.open_complaints} /><Stat label="Vehicle bans" value={stats.vehicle_bans} />
        <Stat label="Driver bans" value={stats.driver_bans} /><Stat label="Fines · 30 days" value={stats.fines_30d} /><Stat label="Complaints · 30 days" value={stats.complaints_30d} />
        <Stat label="Cases total" value={stats.complaints + stats.appeals} />
      </View>

      <View onLayout={(e) => setSectionY((v) => ({ ...v, approvals: e.nativeEvent.layout.y }))}><Section title={`Approvals and bans · ${pendingRequests.length} pending`}>
        {requests.length === 0 ? <Text style={s.detail}>No approval requests yet.</Text> : requests.map((request) => <View key={`${request.source}-${request.id}`} style={s.row}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{request.type.replaceAll("_", " ")} · {request.subject}</Text><Text style={s.detail}>{request.detail}</Text><Text style={s.meta}>{new Date(request.at).toLocaleString()} · {request.status.toUpperCase()}</Text></View>{request.status === "pending" ? <View style={s.actions}><Action label="Approve" color={C.ok} onPress={() => void decide(request, true)} /><Action label="Reject" color={C.danger} onPress={() => void decide(request, false)} /></View> : null}</View>)}
      </Section></View>

      <View onLayout={(e) => setSectionY((v) => ({ ...v, complaints: e.nativeEvent.layout.y }))}><Section title={`Complaints and evidence · ${stats.complaints} total`}>
        {complaints.length === 0 ? <Text style={s.detail}>No complaints filed yet.</Text> : complaints.map((complaint) => <TouchableOpacity key={complaint.id} style={s.row} onPress={() => setSelectedComplaint(complaint)}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{complaint.subject}</Text><Text style={s.detail}>{complaint.detail}</Text><Text style={s.meta}>{new Date(complaint.created_at).toLocaleString()} · {complaint.status.toUpperCase()} · {complaint.evidence_paths.length} evidence files</Text><Text style={[s.meta, { color: complaint.media_review_status === "review_required" ? C.gold : C.muted }]}>Media: {complaint.media_review_status.replaceAll("_", " ")}</Text></View><Text style={s.link}>Review ›</Text></TouchableOpacity>)}
      </Section></View>

      <View onLayout={(e) => setSectionY((v) => ({ ...v, users: e.nativeEvent.layout.y }))}><Section title="Users, history and accounts"><TouchableOpacity style={s.primary} onPress={() => setAddOpen(true)}><Text style={s.primaryText}>＋ Add user account</Text></TouchableOpacity>
        {users.length === 0 ? <Text style={s.detail}>No accounts found.</Text> : users.map((user) => <TouchableOpacity key={user.id} style={s.row} onPress={() => void openPerson(user)}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{user.name}</Text><Text style={s.detail}>{user.email} · {user.role}</Text></View><Text style={s.link}>Cases ›</Text></TouchableOpacity>)}
        <Text style={s.hint}>Open a person to inspect their fines, appeals, complaints, vehicles, requests, and bans.</Text>
      </Section></View>

      <View onLayout={(e) => setSectionY((v) => ({ ...v, vehicles: e.nativeEvent.layout.y }))}><Section title="Vehicle register and enforcement">
        {vehicles.length === 0 ? <Text style={s.detail}>No vehicles registered.</Text> : vehicles.map((v) => <View key={v.id} style={s.row}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{v.plate}</Text><Text style={s.detail}>{[v.make, v.model].filter(Boolean).join(" ") || "Vehicle details not provided"}</Text><Text style={s.meta}>Owner account: {users.find((u) => u.id === v.owner_id)?.email ?? (v.owner_id ? "Account not in current list" : "Unassigned")}</Text></View></View>)}
        <Text style={s.hint}>Officers submit vehicle-ban requests. Approval adds an active vehicle notice to the enforcement register.</Text>
      </Section></View>

      <Section title={`Active vehicle and driver bans · ${notices.length}`}>
        {notices.length ? notices.map((notice) => <View key={notice.id} style={s.row}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{notice.notice_type === "vehicle" ? "Vehicle" : "Driver"} · {notice.target}</Text><Text style={s.detail}>{notice.reason}</Text><Text style={s.meta}>Authorized {new Date(notice.created_at).toLocaleString()}</Text></View><TouchableOpacity style={[s.actionBtn, { backgroundColor: C.danger }]} onPress={() => removeNotice(notice)}><Text style={s.actionText}>Lift</Text></TouchableOpacity></View>) : <Text style={s.detail}>No active bans.</Text>}
      </Section>

      <View onLayout={(e) => setSectionY((v) => ({ ...v, activity: e.nativeEvent.layout.y }))}><Section title="Recent admin and system activity">
        {adminLogs.length ? adminLogs.map((log) => <View key={log.id} style={s.caseRow}><Text style={s.rowTitle}>{log.title}</Text>{log.detail ? <Text style={s.detail}>{log.detail}</Text> : null}<Text style={s.meta}>{new Date(log.created_at).toLocaleString()}</Text></View>) : <Text style={s.detail}>No activity has been recorded yet.</Text>}
      </Section></View>
    </ScrollView>

    <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}><View style={s.modalWrap}><View style={s.modal}><Text style={s.modalTitle}>Create user account</Text><Text style={s.modalHint}>Supabase sends a confirmation email if email confirmation is enabled.</Text><TextInput style={s.input} value={newName} onChangeText={setNewName} placeholder="Full name" placeholderTextColor={C.muted} autoComplete="name"/><TextInput style={s.input} value={newEmail} onChangeText={setNewEmail} placeholder="Email address" placeholderTextColor={C.muted} autoCapitalize="none" keyboardType="email-address"/><TextInput style={s.input} value={newPassword} onChangeText={setNewPassword} placeholder="Temporary password (8+ characters)" placeholderTextColor={C.muted} secureTextEntry/><Text style={s.modalHint}>Assign role</Text><View style={s.roleRow}>{(["driver", "officer", "admin"] as Role[]).map((role) => <TouchableOpacity key={role} onPress={() => setNewRole(role)} style={[s.roleBtn, newRole === role && s.roleOn]}><Text style={s.actionText}>{role.toUpperCase()}</Text></TouchableOpacity>)}</View><View style={s.buttonRow}><TouchableOpacity style={s.secondaryBtn} onPress={() => setAddOpen(false)}><Text style={s.actionText}>Cancel</Text></TouchableOpacity><TouchableOpacity style={[s.primary, busy && { opacity: 0.5 }]} disabled={busy} onPress={() => void createUser()}><Text style={s.primaryText}>{busy ? "Creating…" : "Create account"}</Text></TouchableOpacity></View></View></View></Modal>

    <Modal visible={!!selectedUser} transparent animationType="slide" onRequestClose={() => { setSelectedUser(null); setPersonCase(null); }}><View style={s.modalWrap}><View style={[s.modal, { maxHeight: "92%" }]}><View style={s.modalHeader}><View style={{ flex: 1 }}><Text style={s.modalTitle}>{selectedUser?.name}</Text><Text style={s.modalHint}>{selectedUser?.email} · {selectedUser?.role}</Text></View><TouchableOpacity onPress={() => { setSelectedUser(null); setPersonCase(null); }}><Text style={s.link}>Close</Text></TouchableOpacity></View>{caseLoading ? <ActivityIndicator color={C.gold} /> : personCase && selectedUser ? <ScrollView>
      <View style={s.roleRow}>{(["driver", "officer", "admin"] as Role[]).map((role) => <TouchableOpacity key={role} onPress={() => void changeRole(selectedUser, role)} style={[s.roleBtn, selectedUser.role === role && s.roleOn]}><Text style={s.actionText}>{role.toUpperCase()}</Text></TouchableOpacity>)}</View>
      <View style={s.caseStats}><Stat label="Fines" value={personCase.fines.length}/><Stat label="Appeals" value={personCase.appeals.length}/><Stat label="Complaints" value={personCase.complaints.length}/></View>
      <CaseSection title="Fines">{personCase.fines.length ? personCase.fines.map((f) => <TouchableOpacity key={f.id} style={s.caseRow} onPress={() => openFine(f)}><Text style={s.rowTitle}>{f.id} · {f.plate} · MWK {Number(f.amount).toLocaleString()}</Text><Text style={s.meta}>{f.offence} · {f.status.toUpperCase()} · {new Date(f.issued_at).toLocaleDateString()}</Text></TouchableOpacity>) : <Text style={s.detail}>No fines linked to this account.</Text>}</CaseSection>
      <CaseSection title="Vehicles">{personCase.vehicles.length ? personCase.vehicles.map((v) => <Text key={v.id} style={s.caseRowText}>{v.plate} · {[v.make, v.model].filter(Boolean).join(" ")}</Text>) : <Text style={s.detail}>No registered vehicles.</Text>}</CaseSection>
      <CaseSection title="Appeals">{personCase.appeals.length ? personCase.appeals.map((a) => <Text key={a.id} style={s.caseRowText}>{a.fine_id} · {a.status.toUpperCase()} · {a.reason}</Text>) : <Text style={s.detail}>No appeals filed.</Text>}</CaseSection>
      <CaseSection title="Complaints">{personCase.complaints.length ? personCase.complaints.map((c) => <TouchableOpacity key={c.id} style={s.caseRow} onPress={() => setSelectedComplaint(c)}><Text style={s.rowTitle}>{c.subject} · {c.status.toUpperCase()}</Text><Text style={s.meta}>{c.evidence_paths.length} evidence files · {new Date(c.created_at).toLocaleDateString()}</Text></TouchableOpacity>) : <Text style={s.detail}>No complaints filed.</Text>}</CaseSection>
      <CaseSection title="Operational requests">{personCase.requests.length ? personCase.requests.map((r) => <Text key={r.id} style={s.caseRowText}>{r.request_type.replaceAll("_", " ")} · {r.subject} · {r.status.toUpperCase()}</Text>) : <Text style={s.detail}>No operational requests.</Text>}</CaseSection>
      <CaseSection title="Active enforcement notices">{personCase.notices.length ? personCase.notices.map((n) => <Text key={n.id} style={s.caseRowText}>{n.notice_type.toUpperCase()} · {n.target} · {n.reason}</Text>) : <Text style={s.detail}>No notices linked by account ID.</Text>}</CaseSection>
      <TouchableOpacity style={s.deleteBtn} onPress={() => deleteUser(selectedUser)}><Text style={s.deleteText}>Delete account</Text></TouchableOpacity>
    </ScrollView> : null}</View></View></Modal>

    <Modal visible={!!selectedComplaint} transparent animationType="slide" onRequestClose={() => setSelectedComplaint(null)}><View style={s.modalWrap}><View style={[s.modal, { maxHeight: "90%" }]}><View style={s.modalHeader}><Text style={s.modalTitle}>Complaint case</Text><TouchableOpacity onPress={() => setSelectedComplaint(null)}><Text style={s.link}>Close</Text></TouchableOpacity></View>{selectedComplaint ? <ScrollView><Text style={s.caseHeading}>{selectedComplaint.subject}</Text><Text style={s.detail}>{selectedComplaint.detail}</Text>{selectedComplaint.location ? <Text style={s.meta}>Location: {selectedComplaint.location}</Text> : null}<Text style={s.meta}>Submitted {new Date(selectedComplaint.created_at).toLocaleString()}</Text><Text style={s.modalHint}>Case status · {selectedComplaint.status.toUpperCase()}</Text><View style={s.roleRow}>{(["submitted", "reviewing", "resolved", "rejected"] as Complaint["status"][]).map((status) => <TouchableOpacity key={status} style={[s.roleBtn, selectedComplaint.status === status && s.roleOn]} onPress={() => void updateComplaint(selectedComplaint, "status", status)}><Text style={s.actionText}>{status.toUpperCase()}</Text></TouchableOpacity>)}</View><Text style={s.modalHint}>Media screening · {selectedComplaint.media_review_status.replaceAll("_", " ").toUpperCase()}</Text><View style={s.roleRow}>{(["pending", "review_required", "cleared"] as Complaint["media_review_status"][]).map((status) => <TouchableOpacity key={status} style={[s.roleBtn, selectedComplaint.media_review_status === status && s.roleOn]} onPress={() => void updateComplaint(selectedComplaint, "media_review_status", status)}><Text style={s.actionText}>{status.replaceAll("_", " ").toUpperCase()}</Text></TouchableOpacity>)}</View><CaseSection title={`Evidence files · ${selectedComplaint.evidence_paths.length}`}>{selectedComplaint.evidence_paths.length ? selectedComplaint.evidence_paths.map((path) => <TouchableOpacity key={path} style={s.downloadRow} disabled={!!downloading} onPress={() => void downloadEvidence(path)}><Text style={s.link}>{downloading === path ? "Preparing file…" : `Download ${path.split("/").pop()}`}</Text></TouchableOpacity>) : <Text style={s.detail}>No files attached.</Text>}</CaseSection></ScrollView> : null}</View></View></Modal>
  </View>;
}

function Stat({ label, value }: { label: string; value: number | string }) { return <View style={s.stat}><Text style={s.statValue}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>; }
function Section({ title, children }: { title: string; children: React.ReactNode }) { return <View style={s.section}><Text style={s.sectionTitle}>{title}</Text>{children}</View>; }
function CaseSection({ title, children }: { title: string; children: React.ReactNode }) { return <View style={s.caseSection}><Text style={s.sectionTitle}>{title}</Text>{children}</View>; }
function Action({ label, color, onPress }: { label: string; color: string; onPress: () => void }) { return <TouchableOpacity style={[s.actionBtn, { backgroundColor: color }]} onPress={onPress}><Text style={s.actionText}>{label}</Text></TouchableOpacity>; }

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg }, center: { justifyContent: "center", alignItems: "center" }, top: { paddingTop: 58, paddingHorizontal: 18, paddingBottom: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderColor: C.border }, menuBtn: { width: 42, height: 42, backgroundColor: "#111", borderWidth: 1, borderColor: "#333", borderRadius: 10, alignItems: "center", justifyContent: "center" }, menuText: { color: C.gold, fontSize: 18, fontWeight: "900" }, brand: { color: C.gold, fontWeight: "900", letterSpacing: 1, fontSize: 11 }, title: { color: C.text, fontSize: 21, fontWeight: "900", marginTop: 3 }, logout: { color: C.sub, fontWeight: "800" },
  overlay: { flex: 1, flexDirection: "row", backgroundColor: "rgba(0,0,0,0.62)" }, overlayTap: { flex: 1 }, sidebar: { width: 280, backgroundColor: "#111", padding: 16, borderRightWidth: 1, borderRightColor: "#333" }, sideTitle: { color: C.gold, fontWeight: "900", fontSize: 16, marginTop: 36 }, sideSub: { color: C.muted, marginTop: 5, marginBottom: 16 }, sideItem: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#2B2B2B" }, sideItemText: { color: "#E5E7EB", fontWeight: "800" }, sideLogout: { backgroundColor: "#292929", padding: 13, borderRadius: 10, alignItems: "center" }, sideLogoutText: { color: "#fff", fontWeight: "900" },
  content: { padding: 14, paddingBottom: 48 }, notice: { flexDirection: "row", alignItems: "center", gap: 10, borderLeftWidth: 4, borderColor: C.gold, backgroundColor: "#17384D", padding: 14, borderRadius: 10, marginBottom: 12 }, noticeTitle: { color: C.gold, fontWeight: "900" }, noticeText: { color: C.sub, marginTop: 5, lineHeight: 19 }, refresh: { color: C.gold, fontWeight: "900" }, statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }, stat: { flexBasis: "31%", flexGrow: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, padding: 10, borderRadius: 11, minHeight: 62 }, statValue: { color: C.gold, fontSize: 19, fontWeight: "900" }, statLabel: { color: C.muted, fontSize: 10, marginTop: 3 }, section: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, padding: 13, borderRadius: 12, marginBottom: 12 }, sectionTitle: { color: C.text, fontWeight: "900", fontSize: 16, marginBottom: 7 }, row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 9, paddingVertical: 11, borderTopWidth: 1, borderColor: C.border }, rowTitle: { color: C.text, fontWeight: "800" }, detail: { color: C.sub, marginTop: 4, fontSize: 13, lineHeight: 18 }, meta: { color: C.muted, marginTop: 5, fontSize: 11 }, link: { color: C.gold, fontWeight: "900", fontSize: 12 }, actions: { gap: 6 }, actionBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, alignItems: "center" }, actionText: { color: "#fff", fontWeight: "900", fontSize: 10 }, hint: { color: C.muted, fontSize: 12, marginTop: 8 }, primary: { backgroundColor: C.primary, padding: 13, borderRadius: 10, alignItems: "center", marginBottom: 8 }, primaryText: { color: C.text, fontWeight: "900" },
  modalWrap: { flex: 1, backgroundColor: "#000B", justifyContent: "flex-end" }, modal: { backgroundColor: C.card, padding: 17, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, borderColor: C.border }, modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }, modalTitle: { color: C.text, fontWeight: "900", fontSize: 20 }, modalHint: { color: C.muted, fontSize: 12, marginTop: 7, marginBottom: 8, lineHeight: 17 }, input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, color: C.text, padding: 13, borderRadius: 9, marginBottom: 9 }, roleRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginVertical: 7 }, roleBtn: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8 }, roleOn: { borderColor: C.gold, backgroundColor: "#28485B" }, buttonRow: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 9, marginTop: 10 }, secondaryBtn: { backgroundColor: "#496274", padding: 12, borderRadius: 8 },
  caseStats: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginVertical: 8 }, caseSection: { borderTopWidth: 1, borderColor: C.border, paddingTop: 11, marginTop: 11 }, caseRow: { borderTopWidth: 1, borderColor: C.border, paddingVertical: 10 }, caseRowText: { color: C.sub, paddingVertical: 9, borderTopWidth: 1, borderColor: C.border, lineHeight: 19 }, caseHeading: { color: C.gold, fontWeight: "900", fontSize: 17, marginBottom: 4 }, downloadRow: { paddingVertical: 10, borderTopWidth: 1, borderColor: C.border }, deleteBtn: { backgroundColor: "#451A1A", borderWidth: 1, borderColor: C.danger, padding: 13, borderRadius: 9, alignItems: "center", marginTop: 15, marginBottom: 8 }, deleteText: { color: "#FCA5A5", fontWeight: "900" },
});
