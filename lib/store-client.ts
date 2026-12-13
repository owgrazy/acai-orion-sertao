export const DEFAULT_STORE_SLUG = "sertao";

const RESERVED_ROOT_SEGMENTS = new Set(["menu", "cart", "login", "account", "my-orders", "order", "p", "api", "reset-password"]);
const RESERVED_ADMIN_SEGMENTS = new Set(["orders", "products", "delivery-areas", "store", "commercial", "memberships", "clone", "stores"]);

export function getStoreSlugFromPathname(pathname: string | undefined) {
  const segments = (pathname || "").split("/").filter(Boolean).map((segment) => segment.toLowerCase());
  const first = segments[0];
  if (!first) return DEFAULT_STORE_SLUG;
  if (first === "admin") {
    const adminSlug = segments[1];
    return adminSlug && !RESERVED_ADMIN_SEGMENTS.has(adminSlug) ? adminSlug : DEFAULT_STORE_SLUG;
  }
  if (RESERVED_ROOT_SEGMENTS.has(first) || first === "admin") return DEFAULT_STORE_SLUG;
  return first;
}

export function hasExplicitStoreContext(pathname: string | undefined) {
  const first = (pathname || "").split("/").filter(Boolean)[0]?.toLowerCase();
  return Boolean(first && !RESERVED_ROOT_SEGMENTS.has(first) && first !== "admin");
}

export function storePath(slug: string | undefined, path = "") {
  const normalized = slug || DEFAULT_STORE_SLUG;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return normalized === DEFAULT_STORE_SLUG ? suffix : `/${normalized}${suffix}`;
}
