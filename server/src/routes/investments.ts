import { Router } from 'express';
import { getReadySql } from '../neon.js';
import {
  buildInvestmentSummary,
  getInvestmentWithMetrics,
  getAllTxsForInvestment,
  getAllTxsForUser,
  normalizeInvestmentRow,
  resolveRangeFromDate,
} from '../helpers.js';
import { computeInvestmentHistory } from '../calculations.js';
import { CreateInvestmentSchema, UpdateInvestmentSchema } from '../validators.js';

const router = Router();

// GET /api/investments
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();

    const [rows, txByInv] = await Promise.all([
      sql`
        SELECT id, user_id, name, category, created_at
        FROM investments
        WHERE user_id = ${userId}
        ORDER BY created_at DESC, id DESC
      `,
      getAllTxsForUser(userId),
    ]);

    const today = new Date();
    const investments = rows.map(raw => {
      const inv = normalizeInvestmentRow(raw);
      return buildInvestmentSummary(inv, txByInv.get(inv.id) ?? [], today);
    });

    res.json(investments);
  } catch (err) {
    next(err);
  }
});

// POST /api/investments
router.post('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const parsed = CreateInvestmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { name, category } = parsed.data;
    const sql = await getReadySql();
    const rows = await sql`
      INSERT INTO investments (user_id, name, category)
      VALUES (${userId}, ${name}, ${category})
      RETURNING id, user_id, name, category, created_at
    `;

    res.status(201).json(normalizeInvestmentRow(rows[0]));
  } catch (err) {
    next(err);
  }
});

// GET /api/investments/:id
router.get('/:id', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    const inv = await getInvestmentWithMetrics(id, userId);
    if (!inv) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json(inv);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/investments/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }

    const parsed = UpdateInvestmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { name, category } = parsed.data;
    const sql = await getReadySql();

    if (name !== undefined || category !== undefined) {
      const updatedRows = await sql`
        UPDATE investments
        SET name = COALESCE(${name ?? null}, name),
            category = COALESCE(${category ?? null}, category)
        WHERE id = ${id} AND user_id = ${userId}
        RETURNING id
      `;
      if (updatedRows.length === 0) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
    }

    const updated = await getInvestmentWithMetrics(id, userId);
    if (!updated) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/investments
router.delete('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();

    await sql.transaction(txn => [
      txn`DELETE FROM holdings_prices WHERE user_id = ${userId}`,
      txn`DELETE FROM transactions WHERE user_id = ${userId}`,
      txn`DELETE FROM investments WHERE user_id = ${userId}`,
    ]);

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// DELETE /api/investments/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }

    const sql = await getReadySql();
    await sql`
      DELETE FROM investments
      WHERE id = ${id} AND user_id = ${userId}
    `;

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// GET /api/investments/:id/history
router.get('/:id/history', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }

    const sql = await getReadySql();
    const invRows = await sql`
      SELECT id
      FROM investments
      WHERE id = ${id} AND user_id = ${userId}
      LIMIT 1
    `;

    if (invRows.length === 0) {
      res.status(404).json({ error: 'Not found' });
      return;
    }

    const txs = await getAllTxsForInvestment(id, userId);
    if (txs.length === 0) {
      res.json([]);
      return;
    }

    const range = (req.query.range as string) || 'ALL';
    const today = new Date();
    const toDate = today.toISOString().slice(0, 10);
    const fromDate = resolveRangeFromDate(range, txs[0].date, today);

    const history = computeInvestmentHistory(txs, fromDate, toDate);
    res.json(history);
  } catch (err) {
    next(err);
  }
});

export default router;
