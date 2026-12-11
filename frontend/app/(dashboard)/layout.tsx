import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider } from "@/components/auth/auth-provider";
import { JobFollower } from "@/components/jobs/JobFollower";

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthProvider>
      <SidebarProvider>
        <AppSidebar />
        <main className="flex-1 overflow-auto">{children}</main>
        <Toaster />
        {/* follows the cities being generated and the simulations being computed, on every page */}
        <JobFollower />
      </SidebarProvider>
    </AuthProvider>
  );
}
