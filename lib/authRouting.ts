import { supabase } from "./supabaseClient";

export type AppRole = "driver" | "officer" | "admin";
export type DashboardPath = "/driver-home" | "/officer-home" | "/admin-home";

export const dashboardByRole: Record<AppRole, DashboardPath> = {
  driver: "/driver-home",
  officer: "/officer-home",
  admin: "/admin-home",
};

export async function getDashboardForUser(userId: string) {
  if (!supabase) return { path: null, error: "Supabase is not configured." };

  const { data, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (error) return { path: null, error: error.message };

  const role = data?.role as AppRole | undefined;
  if (!role || !(role in dashboardByRole)) {
    return { path: null, error: "Your account does not have a valid app role." };
  }

  return { path: dashboardByRole[role], error: null };
}
