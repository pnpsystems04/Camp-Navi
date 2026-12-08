import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../contracts/database.types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_ANON_KEY as
  | string
  | undefined;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. See .env.example.",
  );
}

// Never use the service-role key in this browser client. RLS protects writes.
const databaseClient = createClient<Database>(supabaseUrl, supabasePublishableKey, {
  auth: {
    detectSessionInUrl: false,
  },
});
const civilianDemoClient = createClient<Database>(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Keep the temporary civilian identity separate from the administrator
    // session stored by the default client in this browser.
    storageKey: "campnavi-civilian-demo-auth-token",
  },
});

export type CampNaviSupabaseClient = SupabaseClient<Database>;

// New adapters should consume the generated schema through this export. The
// legacy alias stays intentionally broad until DEV-1 migrates existing UI RPC
// payloads to JSON-safe DTOs in its owned component files.
export const typedSupabase = databaseClient;
export const supabase = databaseClient as unknown as SupabaseClient;
export const civilianDemoSupabase = civilianDemoClient;

export const createEphemeralAuthClient = () =>
  createClient<Database>(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "implicit",
    },
  });
