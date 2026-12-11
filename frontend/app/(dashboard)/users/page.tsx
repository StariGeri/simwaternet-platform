"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/stores/auth-store";
import { useRouter } from "next/navigation";
import { getUsers, changeUserRole, UserEntry } from "@/server/users";
import { readFromServer } from "@/lib/server-read";
import { useToast } from "@/hooks/use-toast";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

const ROLES = ["admin", "operator", "viewer"] as const;

const roleBadgeVariant = (role: string) => {
  switch (role) {
    case "admin":
      return "destructive" as const;
    case "operator":
      return "default" as const;
    default:
      return "secondary" as const;
  }
};

export default function UsersPage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const { toast } = useToast();
  const [users, setUsers] = useState<UserEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [changingId, setChangingId] = useState<number | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      const data = await readFromServer(() => getUsers());
      setUsers(data);
    } catch {
      toast({ title: "Failed to load users", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!user) return;
    if (user.role !== "admin") {
      router.push("/");
      return;
    }
    void loadUsers();
  }, [user, router, loadUsers]);

  const handleRoleChange = async (userId: number, newRole: string) => {
    setChangingId(userId);
    try {
      const updated = await changeUserRole(userId, newRole);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: updated.role } : u))
      );
      toast({
        title: "Role updated",
        description: `User role changed to ${updated.role}`,
      });
    } catch (err) {
      toast({
        title: "Failed to change role",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setChangingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Loading users...</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">User Management</h1>

      <div className="border rounded-lg overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="text-left p-3 text-sm font-medium">Email</th>
              <th className="text-left p-3 text-sm font-medium">Role</th>
              <th className="text-left p-3 text-sm font-medium">Created</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSelf = user?.id === u.id;
              return (
                <tr key={u.id} className="border-b last:border-b-0">
                  <td className="p-3 text-sm">
                    {u.email}
                    {isSelf && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        (you)
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    {isSelf ? (
                      <Badge variant={roleBadgeVariant(u.role)}>{u.role}</Badge>
                    ) : (
                      <Select
                        value={u.role}
                        onValueChange={(val) => handleRoleChange(u.id, val)}
                        disabled={changingId === u.id}
                      >
                        <SelectTrigger className="w-32 h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLES.map((role) => (
                            <SelectItem key={role} value={role}>
                              {role}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  <td className="p-3 text-sm text-muted-foreground">
                    {new Date(u.created_at).toLocaleDateString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
