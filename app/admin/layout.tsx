import { requireAdmin, requireStoreAdmin } from "@/lib/auth/require-admin";
import AdminShell from "@/components/AdminShell";

export default async function AdminLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ slug?: string }>;
}>) {
  const { slug } = await params;
  if (slug) await requireStoreAdmin(slug);
  else await requireAdmin();

  return <AdminShell storeSlug={slug}>{children}</AdminShell>;
}
