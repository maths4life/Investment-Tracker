import { Router } from 'express';
import { getGlobalProfiles, getReadySql, saveGlobalProfiles, type StoredProfile } from '../neon.js';

const router = Router();

export type ProfileItem = StoredProfile;

const DEFAULT_PROFILES: ProfileItem[] = [
  { id: 'Personal', name: 'Personal Portfolio' },
  { id: 'Family', name: 'Family Portfolio' },
];

async function getStoredProfiles(): Promise<ProfileItem[]> {
  const existing = await getGlobalProfiles();
  if (existing.length > 0) return existing;

  const sql = await getReadySql();
  const invRows = await sql`SELECT DISTINCT user_id FROM investments`;

  const existingUserIds = new Set<string>();
  for (const row of invRows) {
    const uid = String(row.user_id || '');
    if (uid && uid !== '__global__') {
      existingUserIds.add(uid);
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

// GET /api/profiles - Get all accounts/profiles from Neon PostgreSQL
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

    const sql = await getReadySql();
    await sql.transaction(txn => [
      txn`DELETE FROM holdings_prices WHERE user_id = ${profileId}`,
      txn`DELETE FROM transactions WHERE user_id = ${profileId}`,
      txn`DELETE FROM investments WHERE user_id = ${profileId}`,
      txn`DELETE FROM expenses WHERE user_id = ${profileId}`,
      txn`DELETE FROM settings WHERE user_id = ${profileId}`,
    ]);

    res.json({ success: true, message: `Profile ${profileId} deleted successfully.` });
  } catch (err) {
    next(err);
  }
});

export default router;
