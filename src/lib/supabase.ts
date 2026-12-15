import { createClient } from '@supabase/supabase-js';
import { authRetryFetch } from './authRetryFetch';
import { withServerClock } from './serverClock';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as
  | string
  | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      global: { fetch: withServerClock(authRetryFetch) },
    })
  : null;