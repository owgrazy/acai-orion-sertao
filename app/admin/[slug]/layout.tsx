import { requireStoreAdmin } from "@/lib/auth/require-admin";

export default async function AdminStoreLayout({ children, params }: Readonly<{ children: React.ReactNode; params: Promise<{ slug: string }> }>) {
  const { slug } = await params;
  await requireStoreAdmin(slug);
  return children;
}
