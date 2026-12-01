import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const authEmailDomain =
  (import.meta.env.VITE_AUTH_EMAIL_DOMAIN as string | undefined)?.trim() || 'ludo.private';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  }
);

/**
 * Maps a private username (e.g. "player1") to its synthetic Supabase Auth email.
 * Never embeds passwords or administrative secrets in the client.
 */
export function usernameToAuthEmail(username: string): string {
  const normalized = username.trim().toLowerCase();
  if (normalized.includes('@')) {
    return normalized;
  }
  return `${normalized}@${authEmailDomain}`;
}
