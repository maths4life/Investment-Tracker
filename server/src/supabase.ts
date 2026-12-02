import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://xlrnebbbdtmzpbwpiyib.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_GUbOiJBCecM3wfqq_o94nQ_kt_1zNc6';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export interface StoredProfile {
  id: string;
  name: string;
  password?: string;
}

/**
 * Checks whether an error returned or thrown by Supabase represents a network/DNS/pause failure.
 */
export function isDbConnectivityError(err: unknown): boolean {
  const serialized = typeof err === 'object' && err !== null
    ? `${(err as { message?: string }).message ?? ''} ${(err as { details?: string }).details ?? ''}`
    : String(err ?? '');
  return (
    serialized.includes('fetch failed') ||
    serialized.includes('ENOTFOUND') ||
    serialized.includes('getaddrinfo') ||
    serialized.includes('ECONNREFUSED') ||
    serialized.includes('ETIMEDOUT') ||
    serialized.includes('EAI_AGAIN')
  );
}

/**
 * Reads the global profile registry stored in settings under __global__ / profiles.
 */
export async function getGlobalProfiles(): Promise<StoredProfile[]> {
  const { data, error } = await supabase
    .from('settings')
    .select('value')
    .eq('user_id', '__global__')
    .eq('key', 'profiles')
    .maybeSingle();

  if (error) throw error;
  if (!data?.value) return [];

  try {
    const parsed = JSON.parse(data.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Saves the global profile registry stored in settings under __global__ / profiles.
 */
export async function saveGlobalProfiles(profiles: StoredProfile[]): Promise<void> {
  const { error } = await supabase
    .from('settings')
    .upsert({ user_id: '__global__', key: 'profiles', value: JSON.stringify(profiles) });

  if (error) throw error;
}
