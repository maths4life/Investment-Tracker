import { Router } from 'express';
import { supabase } from '../supabase.js';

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

    // 1. Check if username already exists in settings or investments
    const { data: existingPass } = await supabase
      .from('settings')
      .select('value')
      .eq('user_id', cleanUser)
      .eq('key', 'password')
      .maybeSingle();

    if (existingPass) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    // Also check profiles list in __global__
    const { data: profilesRow } = await supabase
      .from('settings')
      .select('value')
      .eq('user_id', '__global__')
      .eq('key', 'profiles')
      .maybeSingle();

    let profiles: { id: string; name: string; password?: string }[] = [];
    if (profilesRow?.value) {
      try {
        profiles = JSON.parse(profilesRow.value) || [];
      } catch {}
    }

    if (profiles.some(p => p.id.toLowerCase() === cleanUser.toLowerCase())) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    // 2. Save account password in settings
    await supabase.from('settings').upsert([
      { user_id: cleanUser, key: 'password', value: cleanPass },
      { user_id: cleanUser, key: 'created_at', value: new Date().toISOString() },
    ]);

    // 3. Add to global profiles list
    const updatedProfiles = [...profiles, { id: cleanUser, name: `${cleanUser} Portfolio`, password: cleanPass }];
    await supabase
      .from('settings')
      .upsert({ user_id: '__global__', key: 'profiles', value: JSON.stringify(updatedProfiles) });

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
    const masterKey = process.env.VITE_MASTER_KEY || 'admin123';

    if (!cleanUser) {
      res.status(400).json({ error: 'Username is required.' });
      return;
    }

    // 1. Check user-specific password in settings
    const { data: passRow } = await supabase
      .from('settings')
      .select('value')
      .eq('user_id', cleanUser)
      .eq('key', 'password')
      .maybeSingle();

    if (passRow?.value !== undefined && passRow?.value !== null) {
      const storedPass = passRow.value;
      if (storedPass === inputPass || inputPass === masterKey) {
        res.json({
          success: true,
          user: { id: cleanUser, username: cleanUser },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    // 2. Check global profiles list for pre-existing accounts
    const { data: profilesRow } = await supabase
      .from('settings')
      .select('value')
      .eq('user_id', '__global__')
      .eq('key', 'profiles')
      .maybeSingle();

    let profiles: { id: string; name: string; password?: string }[] = [];
    if (profilesRow?.value) {
      try {
        profiles = JSON.parse(profilesRow.value) || [];
      } catch {}
    }

    const matched = profiles.find(p => p.id.toLowerCase() === cleanUser.toLowerCase());
    if (matched) {
      const storedPass = matched.password;
      const isMatch = storedPass ? (storedPass === inputPass || inputPass === masterKey) : (inputPass === 'admin123' || inputPass === masterKey);
      if (isMatch) {
        // Cache password in settings table for fast future lookups
        await supabase.from('settings').upsert({ user_id: matched.id, key: 'password', value: inputPass });
        res.json({
          success: true,
          user: { id: matched.id, username: matched.id },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    // 3. Check if investments exist for this user
    const { data: invRows } = await supabase
      .from('investments')
      .select('id')
      .eq('user_id', cleanUser)
      .limit(1);

    if (invRows && invRows.length > 0) {
      // Legacy account with investments but no password set: allow admin123 or masterKey
      if (inputPass === 'admin123' || inputPass === masterKey) {
        await supabase.from('settings').upsert({ user_id: cleanUser, key: 'password', value: inputPass });
        res.json({
          success: true,
          user: { id: cleanUser, username: cleanUser },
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
    const userId = req.userId;
    const { newPassword } = req.body;
    const cleanPass = String(newPassword ?? '');

    if (!userId) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }

    // Save in settings
    await supabase.from('settings').upsert({ user_id: userId, key: 'password', value: cleanPass });

    // Also update in profiles list
    const { data: profilesRow } = await supabase
      .from('settings')
      .select('value')
      .eq('user_id', '__global__')
      .eq('key', 'profiles')
      .maybeSingle();

    if (profilesRow?.value) {
      try {
        const profiles: { id: string; name: string; password?: string }[] = JSON.parse(profilesRow.value);
        const updated = profiles.map(p => p.id.toLowerCase() === userId.toLowerCase() ? { ...p, password: cleanPass } : p);
        await supabase.from('settings').upsert({ user_id: '__global__', key: 'profiles', value: JSON.stringify(updated) });
      } catch {}
    }

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
