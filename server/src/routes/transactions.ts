import { Router } from 'express';
import { getReadySql } from '../neon.js';
import { normalizeTxRow } from '../helpers.js';
import {
  CreateTxSchema,
  DATE_REGEX,
  TX_TYPES,
  validateTransactionRules,
} from '../validators.js';

const router = Router({ mergeParams: true });

// GET /api/investments/:id/transactions
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const investmentId = parseInt((req.params as { id?: string }).id ?? '', 10);
    if (isNaN(investmentId)) {
      res.status(400).json({ error: 'Invalid investment id' });
      return;
    }

    const { type, from, to, stock, q } = req.query as Record<string, string | undefined>;
    if (from && !DATE_REGEX.test(from)) {
      res.status(400).json({ error: 'Invalid "from" date filter (expected YYYY-MM-DD)' });
      return;
    }
    if (to && !DATE_REGEX.test(to)) {
      res.status(400).json({ error: 'Invalid "to" date filter (expected YYYY-MM-DD)' });
      return;
    }

    const sql = await getReadySql();
    const invRows = await sql`
      SELECT id FROM investments
      WHERE id = ${investmentId} AND user_id = ${userId}
      LIMIT 1
    `;
    if (invRows.length === 0) {
      res.status(404).json({ error: 'Investment not found' });
      return;
    }

    const conditions: string[] = ['investment_id = $1', 'user_id = $2'];
    const params: unknown[] = [investmentId, userId];
    let idx = 3;

    if (type && TX_TYPES.includes(type as (typeof TX_TYPES)[number])) {
      conditions.push(`type = $${idx++}`);
      params.push(type);
    }
    if (from) {
      conditions.push(`date >= $${idx++}::date`);
      params.push(from);
    }
    if (to) {
      conditions.push(`date <= $${idx++}::date`);
      params.push(to);
    }
    if (stock) {
      conditions.push(`stock_name ILIKE $${idx++}`);
      params.push(`%${stock}%`);
    }
    if (q) {
      conditions.push(`note ILIKE $${idx++}`);
      params.push(`%${q}%`);
    }

    const queryText = `
      SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
             amount, note, stock_name, shares, price_per_share, created_at
      FROM transactions
      WHERE ${conditions.join(' AND ')}
      ORDER BY date DESC, id DESC
    `;

    const rows = await sql.query(queryText, params);
    res.json(rows.map(r => normalizeTxRow(r)));
  } catch (err) {
    next(err);
  }
});

// POST /api/investments/:id/transactions
router.post('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const investmentId = parseInt((req.params as { id?: string }).id ?? '', 10);
    if (isNaN(investmentId)) {
      res.status(400).json({ error: 'Invalid investment id' });
      return;
    }

    const sql = await getReadySql();
    const invRows = await sql`
      SELECT id FROM investments
      WHERE id = ${investmentId} AND user_id = ${userId}
      LIMIT 1
    `;
    if (invRows.length === 0) {
      res.status(404).json({ error: 'Investment not found' });
      return;
    }

    const parsed = CreateTxSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { type, date, amount, note, stock_name, shares, price_per_share } = parsed.data;

    const bizError = await validateTransactionRules(type, date, amount, investmentId, userId);
    if (bizError) {
      res.status(422).json({ error: bizError });
      return;
    }

    const cleanStock = type === 'value_update' ? null : stock_name ?? null;
    const cleanShares = type === 'value_update' ? null : shares ?? null;
    const cleanPrice = type === 'value_update' ? null : price_per_share ?? null;

    const rows = await sql`
      INSERT INTO transactions (
        user_id, investment_id, type, date, amount, note, stock_name, shares, price_per_share
      )
      VALUES (
        ${userId}, ${investmentId}, ${type}, ${date}::date, ${amount},
        ${note ?? null}, ${cleanStock}, ${cleanShares}, ${cleanPrice}
      )
      RETURNING id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
                amount, note, stock_name, shares, price_per_share, created_at
    `;

    res.status(201).json(normalizeTxRow(rows[0]));
  } catch (err) {
    next(err);
  }
});

export default router;
