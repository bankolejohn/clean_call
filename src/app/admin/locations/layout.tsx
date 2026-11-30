import { AdminGuard } from "@/components/admin/admin-guard";

// Server-side ADMIN enforcement (Requirements 21.7, 21.8); see admin-guard.tsx.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGuard>{children}</AdminGuard>;
}
