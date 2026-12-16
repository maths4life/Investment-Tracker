// Shared types matching the server responses

export type Category = string;
export type TransactionType = 'add' | 'withdraw' | 'value_update';
export type ExpenseFrequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export const CATEGORIES = [
  'Stocks',
  'Mutual Funds',
  'Fixed Deposits',
  'Gold',
  'PPF/EPF',
  'Crypto',
  'Other',
] as const;

export const EXPENSE_CATEGORIES = [
  'Housing',
  'Bills & Utilities',
  'Food & Dining',
  'Transport',
  'Health',
  'Insurance',
  'EMI & Loans',
  'Shopping',
  'Entertainment',
  'Other',
] as const;

export interface Investment {
  id: number;
  name: string;
  category: Category;
  created_at: string;
}

export interface InvestmentWithMetrics extends Investment {
  totalAdded: number;
  totalWithdrawn: number;
  currentValue: number;
  profitLoss: number;
  returnPct: number | null;
  xirr: number | null;
  lastUpdated: string | null;
  updateDue: boolean;
}

export interface InvestmentDetail extends InvestmentWithMetrics {
  holdings: StockHolding[] | null;
  daysSinceUpdate: number | null;
}

export interface Transaction {
  id: number;
  investment_id: number;
  type: TransactionType;
  date: string;
  amount: number; // paise
  note: string | null;
  stock_name: string | null;
  shares: number | null;
  price_per_share: number | null;
  created_at: string;
}

export interface TransactionWithInvestment extends Transaction {
  investment_name: string;
  category: Category;
}

export interface StockHolding {
  stockName: string;
  sharesHeld: number;
  avgBuyPrice: number;
  totalCost: number;
  currentPrice?: number;
  currentValue?: number;
}

export interface Expense {
  id: number;
  title: string;
  category: string;
  amount: number; // paise
  date: string; // YYYY-MM-DD
  is_recurring: boolean;
  frequency: ExpenseFrequency | null;
  end_date: string | null;
  note: string | null;
  created_at: string;
}

export interface ExpenseCategoryBreakdown {
  category: string;
  totalToDate: number;
  monthlyRecurring: number;
  count: number;
}

export interface ExpenseMonthlyPoint {
  month: string; // YYYY-MM
  oneTime: number;
  recurring: number;
  total: number;
}

export interface ExpenseSummary {
  totalOneTimeToDate: number;
  totalRecurringToDate: number;
  totalExpensesToDate: number;
  monthlyRecurringBurn: number;
  annualRecurringProjected: number;
  activeRecurringCount: number;
  totalCount: number;
  upcomingScheduled: number;
  byCategory: ExpenseCategoryBreakdown[];
  monthlySeries: ExpenseMonthlyPoint[];
}

export interface ExpensesResponse {
  expenses: Expense[];
  summary: ExpenseSummary;
}

export interface DashboardData {
  totalValue: number;
  totalAdded: number;
  totalWithdrawn: number;
  profitLoss: number;
  returnPct: number | null;
  portfolioXIRR: number | null;
  allocation: AllocationItem[];
  targetAllocation?: Record<string, number>;
  best: PerformerItem | null;
  worst: PerformerItem | null;
  updatesDue: UpdateDueItem[];
  recentTransactions: TransactionWithInvestment[];
  expenseSummary?: ExpenseSummary;
  netWealth?: number;
}

export interface AllocationItem {
  category: string;
  added: number;
  currentValue: number;
  pct: number;
}

export interface PerformerItem {
  id: number;
  name: string;
  category: string;
  returnPct: number | null;
  currentValue: number;
  profitLoss: number;
}

export interface UpdateDueItem {
  id: number;
  name: string;
  daysSince: number | null;
}

export interface PortfolioPoint {
  date: string;
  value: number;
}

export interface Settings {
  [key: string]: string;
}

export interface ExcelImportAssetItem {
  name: string;
  category: string;
  type: TransactionType;
  date: string;
  amount: number; // paise
  note?: string | null;
  stock_name?: string | null;
  shares?: number | null;
  price_per_share?: number | null;
}

export interface ExcelImportExpenseItem {
  title: string;
  category: string;
  amount: number; // paise
  date: string;
  is_recurring: boolean;
  frequency?: ExpenseFrequency | null;
  end_date?: string | null;
  note?: string | null;
}

export interface ExcelImportPayload {
  assets: ExcelImportAssetItem[];
  expenses: ExcelImportExpenseItem[];
}

export interface ExcelImportResult {
  success: boolean;
  investmentsCreated: number;
  transactionsAdded: number;
  expensesAdded: number;
}
