import { Router } from 'express';
import { z } from 'zod';
import { getGlobalProfiles, saveGlobalProfiles, supabase } from '../supabase.js';

const router = Router();

const SettingsSchema = z.record(z.string());

// GET /api/settings
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const { data: rows, error } = await supabase
      .from('settings')
      .select('key, value')
      .eq('user_id', userId);

    if (error) throw error;

    const settings: Record<string, string> = {};
    for (const row of rows || []) settings[row.key] = row.value;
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

    const upserts = Object.entries(parsed.data).map(([key, value]) => ({
      user_id: userId,
      key,
      value,
    }));

    if (upserts.length > 0) {
      const { error } = await supabase
        .from('settings')
        .upsert(upserts, { onConflict: 'user_id,key' });

      if (error) throw error;
    }

    const { data: rows, error: fetchErr } = await supabase
      .from('settings')
      .select('key, value')
      .eq('user_id', userId);

    if (fetchErr) throw fetchErr;

    const settings: Record<string, string> = {};
    for (const row of rows || []) settings[row.key] = row.value;
    res.json(settings);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/settings/account - Delete all account data and profile entry
router.delete('/account', async (req, res, next) => {
  try {
    const userId = req.userId;
    const results = await Promise.all([
      supabase.from('holdings_prices').delete().eq('user_id', userId),
      supabase.from('transactions').delete().eq('user_id', userId),
      supabase.from('investments').delete().eq('user_id', userId),
      supabase.from('settings').delete().eq('user_id', userId),
    ]);

    for (const r of results) {
      if (r.error) throw r.error;
    }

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
