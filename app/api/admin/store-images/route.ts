import { NextResponse } from "next/server";
import { requireStoreAdmin } from "@/lib/auth/require-admin";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

function oldPath(url: string | null, slug: string) {
  const marker = "/product-images/";
  const path = url?.includes(marker) ? url.split(marker)[1] : null;
  return path && path.startsWith(`${slug}/store-cover/`) ? path : null;
}

export async function POST(request: Request) {
  let formData: FormData;
  try { formData = await request.formData(); } catch { return NextResponse.json({ ok: false, error: "Upload inválido." }, { status: 400 }); }
  const rawStoreSlug = formData.get("storeSlug");
  const storeSlug = String(rawStoreSlug || "").trim().toLowerCase();
  if (!storeSlug) return NextResponse.json({ ok: false, error: "Informe a unidade da imagem." }, { status: 400 });
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Selecione uma imagem." }, { status: 400 });
  const extension = EXTENSIONS[file.type];
  if (!extension) return NextResponse.json({ ok: false, error: "Use JPEG, PNG, WebP ou GIF." }, { status: 400 });
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) return NextResponse.json({ ok: false, error: "A imagem deve ter no máximo 5 MB." }, { status: 400 });
  const { supabase, storeId } = await requireStoreAdmin(storeSlug);
  if (!storeId) return NextResponse.json({ ok: false, error: "Unidade não encontrada." }, { status: 404 });
  const { data: store, error: readError } = await supabase.from("stores").select("cover_image_url").eq("id", storeId).single();
  if (readError) return NextResponse.json({ ok: false, error: "Não foi possível carregar a foto atual." }, { status: 500 });
  const path = `${storeSlug}/store-cover/${crypto.randomUUID()}.${extension}`;
  const uploaded = await supabase.storage.from("product-images").upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type });
  if (uploaded.error) return NextResponse.json({ ok: false, error: "Não foi possível enviar a foto." }, { status: 500 });
  const publicUrl = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  const updated = await supabase.from("stores").update({ cover_image_url: publicUrl }).eq("id", storeId);
  if (updated.error) { await supabase.storage.from("product-images").remove([path]); return NextResponse.json({ ok: false, error: "Não foi possível salvar a foto da unidade." }, { status: 500 }); }
  const previous = oldPath(store.cover_image_url, storeSlug);
  if (previous) await supabase.storage.from("product-images").remove([previous]);
  return NextResponse.json({ ok: true, url: publicUrl });
}

export async function DELETE(request: Request) {
  let body: { storeSlug?: string } = {};
  try { body = await request.json(); } catch { /* empty body uses legacy Sertão */ }
  const storeSlug = String(body.storeSlug || "").trim().toLowerCase();
  if (!storeSlug) return NextResponse.json({ ok: false, error: "Informe a unidade da imagem." }, { status: 400 });
  const { supabase, storeId } = await requireStoreAdmin(storeSlug);
  if (!storeId) return NextResponse.json({ ok: false, error: "Unidade não encontrada." }, { status: 404 });
  const { data: store } = await supabase.from("stores").select("cover_image_url").eq("id", storeId).single();
  const updated = await supabase.from("stores").update({ cover_image_url: null }).eq("id", storeId);
  if (updated.error) return NextResponse.json({ ok: false, error: "Não foi possível remover a foto." }, { status: 500 });
  const previous = oldPath(store?.cover_image_url ?? null, storeSlug);
  if (previous) await supabase.storage.from("product-images").remove([previous]);
  return NextResponse.json({ ok: true });
}
