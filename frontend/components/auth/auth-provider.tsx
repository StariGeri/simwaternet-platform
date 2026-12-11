"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth-store";
import { getSession } from "@/server/auth";
import { readFromServer } from "@/lib/server-read";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setUser, clearUser } = useAuthStore();
  const router = useRouter();

  useEffect(() => {
    readFromServer(() => getSession())
      .then((user) => {
        if (user) {
          setUser(user);
        } else {
          clearUser();
          router.push("/login");
        }
      })
      // the session is checked on the server for every page as well
      .catch(() => undefined);
  }, [setUser, clearUser, router]);

  return <>{children}</>;
}
