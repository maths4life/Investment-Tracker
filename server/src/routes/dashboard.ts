import { Router } from 'express';
import { getReadySql } from '../neon.js';
import {
  computeMetrics,
  computePortfolioHistory,
  computePortfolioXIRR,
  computeExpenseMetrics,
  type TxRow,
  type InvestmentTxSet,
} from '../calculations.js';
import {
  getAllExpensesForUser,
  getAllTxsForUser,
  normalizeInvestmentRow,
  normalizeTxRow,
  type InvestmentRow,
} from '../helpers.js';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const today = new Date();
    const sql = await getReadySql();

    const [investmentsRaw, txByInv, recentRaw, targetRows, expenses] = await Promise.all([
      sql`
        SELECT id, user_id, name, category, created_at
        FROM investments
        WHERE user_id = ${userId}
      `,
      getAllTxsForUser(userId),
      sql`
        SELECT t.id, t.user_id, t.investment_id, t.type, to_char(t.date, 'YYYY-MM-DD') AS date,
               t.amount, t.note, t.stock_name, t.shares, t.price_per_share, t.created_at,
               i.name AS investment_name, i.category AS category
        FROM transactions t
        JOIN investments i ON i.id = t.investment_id
        WHERE t.user_id = ${userId}
        ORDER BY t.date DESC, t.id DESC
        LIMIT 8
      `,
      sql`
        SELECT value
        FROM settings
        WHERE user_id = ${userId} AND key = 'target_allocation'
        LIMIT 1
      `,
      getAllExpensesForUser(userId),
    ]);

    const investments: InvestmentRow[] = investmentsRaw.map(r => normalizeInvestmentRow(r));

    let totalAdded = 0;
    let totalWithdrawn = 0;
    let totalCurrentValue = 0;

    const categoryMap = new Map<string, { added: number; currentValue: number }>();
    const allTxs: TxRow[] = [];
    const perInvMetrics: { inv: InvestmentRow; metrics: ReturnType<typeof computeMetrics>; txs: TxRow[] }[] = [];
    const updateDueList: { id: number; name: string; daysSince: number | null }[] = [];

    for (const inv of investments) {
      const txs = txByInv.get(inv.id) ?? [];
      allTxs.push(...txs);
      const metrics = computeMetrics(txs, today);
      perInvMetrics.push({ inv, metrics, txs });

      totalAdded += metrics.totalAdded;
      totalWithdrawn += metrics.totalWithdrawn;
      totalCurrentValue += metrics.currentValue;

      if (!categoryMap.has(inv.category)) categoryMap.set(inv.category, { added: 0, currentValue: 0 });
      const cat = categoryMap.get(inv.category)!;
      cat.added += metrics.totalAdded;
      cat.currentValue += metrics.currentValue;

      if (metrics.currentValue > 0) {
        const valueUpdates = txs.filter(t => t.type === 'value_update');
        const lastVU = valueUpdates.sort((a, b) => b.date.localeCompare(a.date))[0];
        const daysSince = lastVU
          ? (today.getTime() - new Date(lastVU.date + 'T00:00:00').getTime()) / 86400000
          : null;
        if (daysSince === null || daysSince > 30) {
          updateDueList.push({
            id: inv.id,
            name: inv.name,
            daysSince: daysSince !== null ? Math.floor(daysSince) : null,
          });
        }
      }
    }

    const profitLoss = totalCurrentValue + totalWithdrawn - totalAdded;
    const returnPct = totalAdded === 0 ? null : profitLoss / totalAdded;
    const portfolioXIRR = computePortfolioXIRR(allTxs, totalCurrentValue, today);

    const allocation = Array.from(categoryMap.entries()).map(([category, { added, currentValue }]) => ({
      category,
      added,
      currentValue,
      pct: totalCurrentValue > 0 ? currentValue / totalCurrentValue : 0,
    }));

    const performers = perInvMetrics
      .filter(p => p.metrics.totalAdded > 0)
      .map(p => ({
        id: p.inv.id,
        name: p.inv.name,
        category: p.inv.category,
        returnPct: p.metrics.returnPct,
        currentValue: p.metrics.currentValue,
        profitLoss: p.metrics.profitLoss,
      }))
      .sort((a, b) => (b.returnPct ?? -Infinity) - (a.returnPct ?? -Infinity));

    const best = performers[0] ?? null;
    const worst = performers[performers.length - 1] ?? null;

    const recentTxs = recentRaw.map((t: Record<string, any>) => ({
      ...normalizeTxRow(t),
      investment_name: String(t.investment_name || ''),
      category: String(t.category || ''),
    }));

    let targetAllocation: Record<string, number> = {};
    const targetVal = targetRows[0]?.value as string | undefined;
    if (targetVal) {
      try {
        targetAllocation = JSON.parse(targetVal);
      } catch {}
    }

    const expenseSummary = computeExpenseMetrics(expenses, today);
    const netWealth = totalCurrentValue - expenseSummary.totalExpensesToDate;

    res.json({
      totalValue: totalCurrentValue,
      totalAdded,
      totalWithdrawn,
      profitLoss,
      returnPct,
      portfolioXIRR,
      allocation,
      targetAllocation,
      best,
      worst,
      updatesDue: updateDueList,
      recentTransactions: recentTxs,
      expenseSummary,
      netWealth,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/portfolio/history
router.get('/history', async (req, res, next) => {
  try {
    const userId = req.userId;
    const range = (req.query.range as string) || 'ALL';
    const today = new Date();
    const toDate = today.toISOString().slice(0, 10);
    const sql = await getReadySql();

    const [investmentsRaw, txByInv] = await Promise.all([
      sql`
        SELECT id, user_id, name, category, created_at
        FROM investments
        WHERE user_id = ${userId}
      `,
      getAllTxsForUser(userId),
    ]);

    const investments = investmentsRaw.map(r => normalizeInvestmentRow(r));
    const sets: InvestmentTxSet[] = investments.map(inv => ({
      investmentId: inv.id,
      txs: txByInv.get(inv.id) ?? [],
    }));

    const allTxs = sets.flatMap(s => s.txs);
    if (allTxs.length === 0) {
      res.json([]);
      return;
    }

    const earliestDate = allTxs.reduce((min, t) => (t.date < min ? t.date : min), allTxs[0].date);

    let fromDate: string;
    if (range === '1M') {
      const d = new Date(today);
      d.setMonth(d.getMonth() - 1);
      fromDate = d.toISOString().slice(0, 10);
    } else if (range === '6M') {
      const d = new Date(today);
      d.setMonth(d.getMonth() - 6);
      fromDate = d.toISOString().slice(0, 10);
    } else if (range === '1Y') {
      const d = new Date(today);
      d.setFullYear(d.getFullYear() - 1);
      fromDate = d.toISOString().slice(0, 10);
    } else {
      fromDate = earliestDate;
    }

    if (fromDate < earliestDate) fromDate = earliestDate;

    const history = computePortfolioHistory(sets, fromDate, toDate, today);

    const maxPoints = 200;
    if (history.length > maxPoints) {
      const step = Math.ceil(history.length / maxPoints);
      const sampled = history.filter((_, i) => i % step === 0 || i === history.length - 1);
      res.json(sampled);
      return;
    }

    res.json(history);
  } catch (err) {
    next(err);
  }
});

export default router;
