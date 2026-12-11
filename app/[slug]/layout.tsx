import { notFound } from "next/navigation";
import { getStoreBySlug } from "@/lib/store-context";

export default async function StoreLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await getStoreBySlug(slug);
  if (!store || !store.is_active) notFound();
  return <>{children}</>;
}
