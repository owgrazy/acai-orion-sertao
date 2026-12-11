export const DEFAULT_STORE_SLUG = "sertao";

export function getStoreSlugFromPathname(pathname: string | undefined) {
  const first = (pathname || "").split("/").filter(Boolean)[0];
  if (!first || ["menu", "cart", "login", "account", "my-orders", "order", "admin", "api", "reset-password"].includes(first)) {
    return DEFAULT_STORE_SLUG;
  }
  return first.toLowerCase();
}

export function storePath(slug: string | undefined, path = "") {
  const normalized = slug || DEFAULT_STORE_SLUG;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return normalized === DEFAULT_STORE_SLUG ? suffix : `/${normalized}${suffix}`;
}
