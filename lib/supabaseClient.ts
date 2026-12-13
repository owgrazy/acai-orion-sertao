import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const isSupabaseConfigured = Boolean(url && anonKey);

// Keep production builds inspectable without silently inventing credentials.
// Any browser operation still fails explicitly when the environment is absent.
export const supabase = isSupabaseConfigured
  ? createBrowserClient(url!, anonKey!)
  : new Proxy({} as ReturnType<typeof createBrowserClient>, {
      get() {
        throw new Error("Supabase client is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      },
    });
