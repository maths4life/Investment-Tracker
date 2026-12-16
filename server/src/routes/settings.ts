import { Router } from 'express';
import { z } from 'zod';
import { getReadySql } from '../neon.js';

const router = Router();

const SettingsSchema = z.record(z.string().min(1).max(100), z.string().max(10000));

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

export default router;
