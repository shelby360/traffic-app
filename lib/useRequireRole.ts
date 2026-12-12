import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { dashboardByRole, getDashboardForUser, type AppRole } from "./authRouting";
import { supabase } from "./supabaseClient";

export function useRequireRole(role: AppRole) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let active = true;

    const checkAccess = async () => {
      if (!supabase) {
        router.replace("/");
        return;
      }

      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        if (active) router.replace("/");
        return;
      }

      const result = await getDashboardForUser(data.user.id);
      if (!active) return;

      if (result.path !== dashboardByRole[role]) {
        router.replace(result.path ?? "/");
        return;
      }

      setAuthorized(true);
    };

    void checkAccess().catch(() => {
      if (active) router.replace("/");
    });

    return () => {
      active = false;
    };
  }, [role, router]);

  return authorized;
}
