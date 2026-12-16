import { Router } from 'express';
import { getGlobalProfiles, getReadySql, saveGlobalProfiles } from '../neon.js';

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

    const sql = await getReadySql();

    // 1. Check if username already exists (case-insensitive)
    const passRows = await sql`
      SELECT user_id
      FROM settings
      WHERE key = 'password'
    `;

    if (passRows.some(r => String(r.user_id).toLowerCase() === cleanUser.toLowerCase())) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    const profiles = await getGlobalProfiles();
    if (profiles.some(p => p.id.toLowerCase() === cleanUser.toLowerCase())) {
      res.status(400).json({ error: 'An account with this username already exists. Please sign in.' });
      return;
    }

    const nowIso = new Date().toISOString();
    await sql.transaction(txn => [
      txn`
        INSERT INTO settings (user_id, key, value)
        VALUES (${cleanUser}, 'password', ${cleanPass})
        ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value
      `,
      txn`
        INSERT INTO settings (user_id, key, value)
        VALUES (${cleanUser}, 'created_at', ${nowIso})
        ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value
      `,
    ]);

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

    const sql = await getReadySql();

    const passRows = await sql`
      SELECT user_id, value
      FROM settings
      WHERE key = 'password'
    `;

    const passRow = passRows.find(r => String(r.user_id).toLowerCase() === cleanUser.toLowerCase());
    if (passRow && passRow.value !== undefined && passRow.value !== null) {
      if (String(passRow.value) === inputPass) {
        res.json({
          success: true,
          user: { id: String(passRow.user_id), username: String(passRow.user_id) },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const profiles = await getGlobalProfiles();
    const matched = profiles.find(p => p.id.toLowerCase() === cleanUser.toLowerCase());
    if (matched) {
      const hasPassword = matched.password !== undefined && matched.password !== null;
      const isMatch = hasPassword ? matched.password === inputPass : inputPass === 'admin123';
      if (isMatch) {
        await sql`
          INSERT INTO settings (user_id, key, value)
          VALUES (${matched.id}, 'password', ${inputPass})
          ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value
        `;

        res.json({
          success: true,
          user: { id: matched.id, username: matched.id },
        });
        return;
      }
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    const invRows = await sql`SELECT DISTINCT user_id FROM investments`;
    const legacyInv = invRows.find(r => String(r.user_id || '').toLowerCase() === cleanUser.toLowerCase());
    if (legacyInv) {
      if (inputPass === 'admin123') {
        const legacyUserId = String(legacyInv.user_id);
        await sql`
          INSERT INTO settings (user_id, key, value)
          VALUES (${legacyUserId}, 'password', ${inputPass})
          ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value
        `;

        res.json({
          success: true,
          user: { id: legacyUserId, username: legacyUserId },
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

    const sql = await getReadySql();
    await sql`
      INSERT INTO settings (user_id, key, value)
      VALUES (${userId}, 'password', ${cleanPass})
      ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value
    `;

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
