import { Router } from 'express';
import { z } from 'zod';
import { getGlobalProfiles, getReadySql, saveGlobalProfiles } from '../neon.js';

const router = Router();

const SettingsSchema = z.record(z.string());

// GET /api/settings
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();
    const rows = await sql`
      SELECT key, value
      FROM settings
      WHERE user_id = ${userId}
    `;

    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[String(row.key)] = String(row.value);
    }
    res.json(settings);
  } catch (err) {
    next(err);
  }
});

// PUT /api/settings
router.put('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const parsed = SettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const sql = await getReadySql();
    const entries = Object.entries(parsed.data);

    if (entries.length > 0) {
      await sql.transaction(txn =>
        entries.map(([key, value]) => txn`
          INSERT INTO settings (user_id, key, value)
          VALUES (${userId}, ${key}, ${value})
          ON CONFLICT (user_id, key)
          DO UPDATE SET value = EXCLUDED.value
        `)
      );
    }

    const rows = await sql`
      SELECT key, value
      FROM settings
      WHERE user_id = ${userId}
    `;

    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[String(row.key)] = String(row.value);
    }
    res.json(settings);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/settings/account - Delete all account data and profile entry
router.delete('/account', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();

    await sql.transaction(txn => [
      txn`DELETE FROM holdings_prices WHERE user_id = ${userId}`,
      txn`DELETE FROM transactions WHERE user_id = ${userId}`,
      txn`DELETE FROM investments WHERE user_id = ${userId}`,
      txn`DELETE FROM expenses WHERE user_id = ${userId}`,
      txn`DELETE FROM settings WHERE user_id = ${userId}`,
    ]);

    const profiles = await getGlobalProfiles();
    if (profiles.length > 0) {
      const updated = profiles.filter(p => p.id.toLowerCase() !== userId.toLowerCase());
      if (updated.length !== profiles.length) {
        await saveGlobalProfiles(updated);
      }
    }

    res.json({ success: true, message: `Account ${userId} deleted successfully.` });
  } catch (err) {
    next(err);
  }
});

export default router;
