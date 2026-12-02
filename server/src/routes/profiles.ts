import { Router } from 'express';
import { getGlobalProfiles, saveGlobalProfiles, supabase, type StoredProfile } from '../supabase.js';

const router = Router();

export type ProfileItem = StoredProfile;

const DEFAULT_PROFILES: ProfileItem[] = [
  { id: 'Personal', name: 'Personal Portfolio' },
  { id: 'Family', name: 'Family Portfolio' },
];

async function getStoredProfiles(): Promise<ProfileItem[]> {
  const { data, error } = await supabase
    .from('settings')
    .select('value')
    .eq('user_id', '__global__')
    .eq('key', 'profiles')
    .maybeSingle();

  if (error) throw error;

  if (data?.value) {
    try {
      const parsed = JSON.parse(data.value);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }

  // If not yet saved in settings, check for existing user_ids in investments
  const { data: invRows, error: invErr } = await supabase
    .from('investments')
    .select('user_id');

  if (invErr) throw invErr;

  const existingUserIds = new Set<string>();
  for (const row of invRows || []) {
    if (row.user_id && row.user_id !== '__global__') {
      existingUserIds.add(row.user_id);
    }
  }

  const profilesMap = new Map<string, ProfileItem>();
  for (const p of DEFAULT_PROFILES) {
    profilesMap.set(p.id.toLowerCase(), p);
  }

  for (const userId of existingUserIds) {
    if (!profilesMap.has(userId.toLowerCase())) {
      profilesMap.set(userId.toLowerCase(), { id: userId, name: `${userId} Portfolio` });
    }
  }

  const combined = Array.from(profilesMap.values());
  await saveGlobalProfiles(combined);

  return combined;
}

// GET /api/profiles - Get all accounts/profiles from Supabase cloud
router.get('/', async (_req, res, next) => {
  try {
    const profiles = await getStoredProfiles();
    res.json(profiles);
  } catch (err) {
    next(err);
  }
});

// POST /api/profiles - Add a new profile
router.post('/', async (req, res, next) => {
  try {
    const { name } = req.body;
    const clean = (name || '').trim();
    if (!clean) {
      res.status(400).json({ error: 'Profile name is required' });
      return;
    }

    const profiles = await getStoredProfiles();
    const existing = profiles.find(p => p.id.toLowerCase() === clean.toLowerCase());
    if (existing) {
      res.json(existing);
      return;
    }

    const newProfile: ProfileItem = { id: clean, name: `${clean} Portfolio` };
    await saveGlobalProfiles([...profiles, newProfile]);

    res.status(201).json(newProfile);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/profiles/:id - Delete a profile and purge all its data
router.delete('/:id', async (req, res, next) => {
  try {
    const profileId = req.params.id;
    if (!profileId) {
      res.status(400).json({ error: 'Profile id is required' });
      return;
    }

    const profiles = await getGlobalProfiles();
    const updated = profiles.filter(p => p.id.toLowerCase() !== profileId.toLowerCase());
    await saveGlobalProfiles(updated);

    const results = await Promise.all([
      supabase.from('holdings_prices').delete().eq('user_id', profileId),
      supabase.from('transactions').delete().eq('user_id', profileId),
      supabase.from('investments').delete().eq('user_id', profileId),
      supabase.from('settings').delete().eq('user_id', profileId),
    ]);

    for (const r of results) {
      if (r.error) throw r.error;
    }

    res.json({ success: true, message: `Profile ${profileId} deleted successfully.` });
  } catch (err) {
    next(err);
  }
});

export default router;
