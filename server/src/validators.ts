import { z } from 'zod';
import { computeMetrics } from './calculations.js';
import { getAllTxsForInvestment } from './helpers.js';

export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const TX_TYPES = ['add', 'withdraw', 'value_update'] as const;
export const EXPENSE_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;

export const positivePaiseSchema = z
  .number()
  .finite('Amount must be finite')
  .positive('Amount must be positive')
  .transform(v => Math.round(v));

export const optionalPositivePaiseSchema = z
  .number()
  .finite()
  .positive()
  .transform(v => Math.round(v))
  .nullable()
  .optional();

export const CreateInvestmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60),
});

export const UpdateInvestmentSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(60).optional(),
});

export const CreateTxSchema = z.object({
  type: z.enum(TX_TYPES),
  date: z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD'),
  amount: positivePaiseSchema,
  note: z.string().max(500).optional().nullable(),
  stock_name: z.string().max(100).optional().nullable(),
  shares: z.number().finite().positive().optional().nullable(),
  price_per_share: optionalPositivePaiseSchema,
});

export const UpdateTxSchema = z.object({
  type: z.enum(TX_TYPES).optional(),
  date: z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD').optional(),
  amount: positivePaiseSchema.optional(),
  note: z.string().max(500).optional().nullable(),
  stock_name: z.string().max(100).optional().nullable(),
  shares: z.number().finite().positive().optional().nullable(),
  price_per_share: optionalPositivePaiseSchema,
});

export const CreateExpenseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).default('Other'),
  amount: positivePaiseSchema,
  date: z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD'),
  is_recurring: z.boolean().default(false),
  frequency: z.enum(EXPENSE_FREQUENCIES).nullable().optional(),
  end_date: z.string().regex(DATE_REGEX, 'End date must be YYYY-MM-DD').nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export const UpdateExpenseSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  amount: positivePaiseSchema.optional(),
  date: z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD').optional(),
  is_recurring: z.boolean().optional(),
  frequency: z.enum(EXPENSE_FREQUENCIES).nullable().optional(),
  end_date: z.string().regex(DATE_REGEX, 'End date must be YYYY-MM-DD').nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

/**
 * Enforces date/amount rules and checks historical balance on withdrawals.
 */
export async function validateTransactionRules(
  type: string,
  date: string,
  amount: number,
  investmentId: number,
  userId: string,
  excludeTxId?: number
): Promise<string | null> {
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const txDate = new Date(date + 'T00:00:00');
  if (isNaN(txDate.getTime())) return 'Invalid transaction date.';
  if (txDate > today) return 'Transaction date cannot be in the future.';
  if (!Number.isFinite(amount) || amount <= 0) return 'Amount must be positive.';

  if (type === 'withdraw') {
    let txs = await getAllTxsForInvestment(investmentId, userId);
    if (excludeTxId) txs = txs.filter(t => t.id !== excludeTxId);
    const txsUpToDate = txs.filter(t => t.date <= date);
    const metrics = computeMetrics(txsUpToDate, new Date(date + 'T23:59:59'));
    if (amount > metrics.currentValue) {
      const inr = (metrics.currentValue / 100).toFixed(2);
      return `Withdrawal (₹${(amount / 100).toFixed(2)}) exceeds current value as of that date (₹${inr}).`;
    }
  }
  return null;
}
