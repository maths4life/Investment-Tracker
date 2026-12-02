import { Router } from 'express';
import { getGlobalProfiles, saveGlobalProfiles, supabase } from '../supabase.js';

const router = Router();

export interface AuthUser {
  id: string;
  username: string;
}

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const cleanUser = (username || '').trim();
    const cleanPass = String(password ?? '');

    if (!cleanUser) {
      res.status(400).json({ error: 'Username is required.' });
      return;
    }

    // 1. Check if username already exists (case-insensitive) in password settings
    const { data: passRows, error: passErr } = await supabase
      .from('settings')
      .select('user_id')
      .eq('key', 'password');

    if (passErr) throw passErr;

    if ((passRows || []).some(r => r.user_id.toLowerCase() === cleanUser.toLowerCase())) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    // Also check profiles list in __global__
    const profiles = await getGlobalProfiles();
    if (profiles.some(p => p.id.toLowerCase() === cleanUser.toLowerCase())) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    // 2. Save account password in settings
    const { error: upsertErr } = await supabase.from('settings').upsert([
      { user_id: cleanUser, key: 'password', value: cleanPass },
      { user_id: cleanUser, key: 'created_at', value: new Date().toISOString() },
    ]);

    if (upsertErr) throw upsertErr;

    // 3. Add to global profiles list
    const updatedProfiles = [...profiles, { id: cleanUser, name: `${cleanUser} Portfolio`, password: cleanPass }];
    await saveGlobalProfiles(updatedProfiles);

    res.status(201).json({
      success: true,
      user: { id: cleanUser, username: cleanUser },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;
    const cleanUser = (username || '').trim();
    const inputPass = String(password ?? '');

    if (!cleanUser) {
      res.status(400).json({ error: 'Username is required.' });
      return;
    }

    // 1. Check user-specific password in settings (case-insensitive username match)
    const { data: passRows, error: passErr } = await supabase
      .from('settings')
      .select('user_id, value')
      .eq('key', 'password');

    if (passErr) throw passErr;

    const passRow = (passRows || []).find(r => r.user_id.toLowerCase() === cleanUser.toLowerCase());
    if (passRow && passRow.value !== undefined && passRow.value !== null) {
      if (passRow.value === inputPass) {
        res.json({
          success: true,
          user: { id: passRow.user_id, username: passRow.user_id },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    // 2. Check global profiles list for pre-existing accounts
    const profiles = await getGlobalProfiles();
    const matched = profiles.find(p => p.id.toLowerCase() === cleanUser.toLowerCase());
    if (matched) {
      const hasPassword = matched.password !== undefined && matched.password !== null;
      const isMatch = hasPassword ? matched.password === inputPass : inputPass === 'admin123';
      if (isMatch) {
        const { error: cacheErr } = await supabase
          .from('settings')
          .upsert({ user_id: matched.id, key: 'password', value: inputPass });
        if (cacheErr) throw cacheErr;

        res.json({
          success: true,
          user: { id: matched.id, username: matched.id },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    // 3. Check if investments exist for a legacy profile
    const { data: invRows, error: invErr } = await supabase
      .from('investments')
      .select('user_id');

    if (invErr) throw invErr;

    const legacyInv = (invRows || []).find(r => r.user_id?.toLowerCase() === cleanUser.toLowerCase());
    if (legacyInv) {
      if (inputPass === 'admin123') {
        const { error: cacheErr } = await supabase
          .from('settings')
          .upsert({ user_id: legacyInv.user_id, key: 'password', value: inputPass });
        if (cacheErr) throw cacheErr;

        res.json({
          success: true,
          user: { id: legacyInv.user_id, username: legacyInv.user_id },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    res.status(404).json({ error: `Account "${cleanUser}" does not exist. Please click "Create Account".` });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password
router.post('/change-password', async (req, res, next) => {
  try {
    const userId = (req.headers['x-user-id'] as string)?.trim() || req.userId;
    const { newPassword } = req.body;
    const cleanPass = String(newPassword ?? '');

    if (!userId || userId === 'default-profile') {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    const { error: passErr } = await supabase
      .from('settings')
      .upsert({ user_id: userId, key: 'password', value: cleanPass });
    if (passErr) throw passErr;

    const profiles = await getGlobalProfiles();
    if (profiles.length > 0) {
      const updated = profiles.map(p =>
        p.id.toLowerCase() === userId.toLowerCase() ? { ...p, password: cleanPass } : p
      );
      await saveGlobalProfiles(updated);
    }

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
