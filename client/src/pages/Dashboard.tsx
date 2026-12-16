import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import {
  Wallet,
  IndianRupee,
  TrendingUp,
  TrendingDown,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  AlertTriangle,
  Award,
  ArrowRight,
  Plus,
  FileSpreadsheet,
  Repeat,
  Receipt,
  Scale,
} from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { getDashboard, getPortfolioHistory, getInvestments } from '../lib/api';
import { DashboardData, PortfolioPoint, InvestmentWithMetrics } from '../types';

const ExcelImportModal = lazy(() => import('../components/ExcelImportModal'));
import {
  formatINR,
  formatCompact,
  formatReturn,
  formatPL,
  formatDate,
  formatXIRR,
  plClass,
  returnClass,
  categoryColor,
} from '../lib/format';
import { useTheme } from '../context/ThemeContext';

const RANGES = ['1M', '6M', '1Y', 'ALL'] as const;

export default function Dashboard() {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { data, loading, error, refetch } = useApi<DashboardData>(getDashboard);
  const {
    data: investments,
    loading: invLoading,
    refetch: refetchInvestments,
  } = useApi<InvestmentWithMetrics[]>(getInvestments);
  const [range, setRange] = useState<(typeof RANGES)[number]>('1Y');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [excelOpen, setExcelOpen] = useState(false);

  const { data: history, loading: histLoading } = useApi<PortfolioPoint[]>(
    useCallback(() => getPortfolioHistory(range), [range])
  );

  // Sync updates-due badge & sidebar asset classes without extra API fetches
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('portfolio-updates-due', { detail: data?.updatesDue ?? [] })
    );
  }, [data?.updatesDue]);

  useEffect(() => {
    if (investments) {
      window.dispatchEvent(
        new CustomEvent('portfolio-investments-updated', { detail: investments })
      );
    }
  }, [investments]);

  const sortedHoldings = useMemo(() => {
    if (!investments) return [];
    return [...investments].sort((a, b) => b.currentValue - a.currentValue);
  }, [investments]);

  const activeSlice = useMemo(() => {
    if (!data || !activeCategory) return null;
    return data.allocation.find(a => a.category === activeCategory) ?? null;
  }, [data, activeCategory]);

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1F1F23' : '#E5E7EB';
  const tickFill = isDark ? '#9CA3AF' : '#6B7280';
  const tooltipBg = isDark ? '#18181B' : '#FFFFFF';
  const tooltipBorder = isDark ? '#27272A' : '#E5E7EB';
  const areaStroke = isDark ? '#F4F4F5' : '#09090B';
  const barAddedColor = isDark ? '#3F3F46' : '#CBD5E1';
  const barCurrentColor = '#10B981';

  const handleRefreshAll = () => {
    refetch();
    refetchInvestments();
  };

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-fill rounded-lg" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="card p-5 h-32 bg-fill/40" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="card p-5 h-80 bg-fill/40" />
          <div className="card p-5 h-80 bg-fill/40" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="card p-6 border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20">
        <p className="text-sm font-medium text-negative mb-3">Failed to load portfolio: {error}</p>
        <button type="button" onClick={handleRefreshAll} className="btn">
          Try again
        </button>
      </div>
    );
  }

  if (!data) return null;

  const {
    totalValue,
    totalAdded,
    totalWithdrawn,
    profitLoss,
    returnPct,
    portfolioXIRR,
    allocation,
    targetAllocation,
    best,
    worst,
    updatesDue,
    recentTransactions,
    expenseSummary,
    netWealth,
  } = data;

  const netInvested = totalAdded - totalWithdrawn;
  const holdingsCount = investments?.length ?? 0;
  const computedNetWealth = netWealth ?? totalValue - (expenseSummary?.totalExpensesToDate ?? 0);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Portfolio Overview</h1>
          <p className="text-sm text-muted mt-0.5">
            Track asset allocation, returns, XIRR, and recent holdings activity in INR
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshAll}
            className="btn gap-1.5"
            title="Refresh portfolio metrics"
          >
            <RefreshCw size={14} className={loading || invLoading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setExcelOpen(true)}
            className="btn gap-1.5"
            title="Import assets and expenses from Excel"
          >
            <FileSpreadsheet size={14} />
            <span>Import Excel</span>
          </button>
          <Link to="/investments?add=1" className="btn btn-primary gap-1.5">
            <Plus size={14} />
            <span>Add Investment</span>
          </Link>
        </div>
      </div>

      {/* Empty portfolio callout */}
      {!invLoading && holdingsCount === 0 && (
        <div className="card p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-dashed">
          <div>
            <h2 className="text-base font-semibold text-text">Welcome to your Investment Portfolio</h2>
            <p className="text-sm text-muted mt-1">
              Add your first stock, mutual fund, fixed deposit, gold, or PPF/EPF holding to start tracking performance and XIRR.
            </p>
          </div>
          <Link to="/investments?add=1" className="btn btn-primary shrink-0 gap-1.5">
            <Plus size={14} />
            <span>Add First Investment</span>
          </Link>
        </div>
      )}

      {/* Updates Due Alert */}
      {updatesDue.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong className="font-semibold">{updatesDue.length}</strong>{' '}
              {updatesDue.length === 1 ? 'investment needs' : 'investments need'} a fresh market valuation:
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {updatesDue.map(item => (
              <Link
                key={item.id}
                to={`/investments/${item.id}`}
                className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors"
              >
                <span>{item.name}</span>
                {item.daysSince !== null && (
                  <span className="text-[11px] opacity-75">({item.daysSince}d)</span>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* KPI Stat Grid (4 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Total Portfolio Value */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-muted">Total Portfolio Value</span>
            <div className="p-2 rounded-lg bg-fill text-text">
              <Wallet size={16} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tracking-tight text-text tabular-nums">
              {formatINR(totalValue)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span className={`font-medium inline-flex items-center gap-0.5 ${returnClass(returnPct)}`}>
              {formatReturn(returnPct)}
            </span>
            <span className="text-muted">
              {holdingsCount} {holdingsCount === 1 ? 'holding' : 'holdings'}
            </span>
          </div>
        </div>

        {/* Card 2: Net Capital Invested */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-muted">Net Invested Capital</span>
            <div className="p-2 rounded-lg bg-fill text-text">
              <IndianRupee size={16} />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold tracking-tight text-text tabular-nums">
              {formatINR(netInvested)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-muted">
            <span>Added {formatCompact(totalAdded)}</span>
            <span>Out {formatCompact(totalWithdrawn)}</span>
          </div>
        </div>

        {/* Card 3: Total P&L */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-muted">Total Profit / Loss</span>
            <div
              className={`p-2 rounded-lg ${
                profitLoss >= 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-positive'
                  : 'bg-red-50 dark:bg-red-950/50 text-negative'
              }`}
            >
              {profitLoss >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
            </div>
          </div>
          <div className="mt-3">
            <span className={`text-2xl font-bold tracking-tight tabular-nums ${plClass(profitLoss)}`}>
              {formatPL(profitLoss)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full font-medium ${
                returnPct === null
                  ? 'bg-fill text-muted'
                  : returnPct >= 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-positive'
                  : 'bg-red-50 dark:bg-red-950/50 text-negative'
              }`}
            >
              {formatReturn(returnPct)}
            </span>
            <span className="text-muted">Overall return</span>
          </div>
        </div>

        {/* Card 4: Portfolio XIRR */}
        <div className="card p-5 hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-muted">Portfolio XIRR</span>
            <div className="p-2 rounded-lg bg-fill text-text">
              <Percent size={16} />
            </div>
          </div>
          <div className="mt-3">
            <span
              className={`text-2xl font-bold tracking-tight tabular-nums ${
                portfolioXIRR === null
                  ? 'text-text'
                  : portfolioXIRR >= 0
                  ? 'text-positive'
                  : 'text-negative'
              }`}
            >
              {formatXIRR(portfolioXIRR)}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-muted">
            <span className="truncate max-w-[160px]">
              {best ? `Top: ${best.name}` : 'Annualized return'}
            </span>
            <span>p.a.</span>
          </div>
        </div>
      </div>

      {/* Complete Wealth & Expenses Strip */}
      {expenseSummary && (
        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div>
              <h2 className="text-sm font-semibold text-text">Wealth & Expense Picture</h2>
              <p className="text-xs text-muted">
                Combined view of portfolio assets alongside one-time and recurring outflows
              </p>
            </div>
            <Link
              to="/expenses"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-text transition-colors"
            >
              <span>Manage Expenses</span>
              <ArrowRight size={13} />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-fill/50 border border-divider">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Total Expenses (To Date)</span>
                <TrendingDown size={14} className="text-negative" />
              </div>
              <p className="text-lg font-bold text-negative tabular-nums mt-1.5">
                {formatINR(expenseSummary.totalExpensesToDate)}
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                One-time {formatCompact(expenseSummary.totalOneTimeToDate)} · Recurring{' '}
                {formatCompact(expenseSummary.totalRecurringToDate)}
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-fill/50 border border-divider">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Monthly Recurring Burn</span>
                <Repeat size={14} />
              </div>
              <p className="text-lg font-bold text-text tabular-nums mt-1.5">
                {formatINR(expenseSummary.monthlyRecurringBurn)}
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                {expenseSummary.activeRecurringCount} active recurring{' '}
                {expenseSummary.activeRecurringCount === 1 ? 'bill' : 'bills'}
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-fill/50 border border-divider">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Projected Annual Recurring</span>
                <Receipt size={14} />
              </div>
              <p className="text-lg font-bold text-text tabular-nums mt-1.5">
                {formatINR(expenseSummary.annualRecurringProjected)}
              </p>
              <p className="text-[11px] text-muted mt-0.5">Annualized recurring run-rate</p>
            </div>

            <div className="p-3.5 rounded-lg bg-fill/50 border border-divider">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Net Position (Assets − Expenses)</span>
                <Scale size={14} className={plClass(computedNetWealth)} />
              </div>
              <p className={`text-lg font-bold tabular-nums mt-1.5 ${plClass(computedNetWealth)}`}>
                {formatPL(computedNetWealth)}
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                Assets {formatCompact(totalValue)} vs Spend {formatCompact(expenseSummary.totalExpensesToDate)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Dual Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Portfolio Value Over Time */}
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-text">Portfolio Value Over Time</h2>
              <p className="text-xs text-muted mt-0.5">Historical valuation trajectory in INR</p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-fill">
              {RANGES.map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    range === r
                      ? 'bg-surface text-text shadow-sm'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {histLoading ? (
            <div className="h-[270px] flex items-center justify-center text-xs text-muted">
              Loading chart...
            </div>
          ) : !history || history.length === 0 ? (
            <div className="h-[270px] flex items-center justify-center text-xs text-muted">
              Add transactions to visualize portfolio history
            </div>
          ) : (
            <div className="h-[270px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="portfolioAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={areaStroke} stopOpacity={isDark ? 0.22 : 0.14} />
                      <stop offset="95%" stopColor={areaStroke} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={d => formatDate(d)}
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={28}
                  />
                  <YAxis
                    tickFormatter={v => formatCompact(Number(v))}
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    labelFormatter={l => formatDate(String(l))}
                    formatter={(value: number) => [formatINR(value), 'Portfolio Value']}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={areaStroke}
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#portfolioAreaFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Category Comparison Bar Chart */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-text">Invested vs Current Value</h2>
              <p className="text-xs text-muted mt-0.5">Category capital deployed vs market value</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: barAddedColor }} />
                Invested
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: barCurrentColor }} />
                Current
              </span>
            </div>
          </div>

          {allocation.length === 0 ? (
            <div className="h-[270px] flex items-center justify-center text-xs text-muted">
              No category allocation data yet
            </div>
          ) : (
            <div className="h-[270px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={allocation} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                  <XAxis
                    dataKey="category"
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={v => formatCompact(Number(v))}
                    tick={{ fontSize: 11, fill: tickFill }}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value: number, name: string) => [
                      formatINR(value),
                      name === 'added' ? 'Invested' : 'Current Value',
                    ]}
                  />
                  <Bar dataKey="added" name="added" fill={barAddedColor} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="currentValue" name="currentValue" fill={barCurrentColor} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Grid: 2/3 Left + 1/3 Right */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left 2/3 Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Top Holdings Table */}
          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-divider flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-text">Top Holdings</h2>
                <p className="text-xs text-muted mt-0.5">
                  Ranked by current value — click any row to view transactions
                </p>
              </div>
              <Link
                to="/investments"
                className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-text transition-colors"
              >
                <span>All {holdingsCount} holdings</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            {sortedHoldings.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted">
                No holdings added yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Investment</th>
                      <th className="text-right">Invested</th>
                      <th className="text-right">Current Value</th>
                      <th className="text-right">P&L / Return</th>
                      <th className="text-right hidden sm:table-cell">XIRR</th>
                      <th className="text-right hidden md:table-cell">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedHoldings.slice(0, 8).map(inv => {
                      const netInv = inv.totalAdded - inv.totalWithdrawn;
                      return (
                        <tr
                          key={inv.id}
                          onClick={() => navigate(`/investments/${inv.id}`)}
                          className="cursor-pointer"
                        >
                          <td>
                            <div className="font-medium text-text">{inv.name}</div>
                            <div className="inline-flex items-center gap-1.5 text-xs text-muted mt-0.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: categoryColor(inv.category) }}
                              />
                              <span>{inv.category}</span>
                            </div>
                          </td>
                          <td className="text-right tabular-nums text-muted">
                            {formatINR(netInv)}
                          </td>
                          <td className="text-right tabular-nums font-medium text-text">
                            {formatINR(inv.currentValue)}
                          </td>
                          <td className="text-right tabular-nums">
                            <div className={`font-medium ${plClass(inv.profitLoss)}`}>
                              {formatPL(inv.profitLoss)}
                            </div>
                            <div className={`text-[11px] ${returnClass(inv.returnPct)}`}>
                              {formatReturn(inv.returnPct)}
                            </div>
                          </td>
                          <td className="text-right tabular-nums hidden sm:table-cell text-muted">
                            {formatXIRR(inv.xirr)}
                          </td>
                          <td className="text-right hidden md:table-cell">
                            {inv.updateDue ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                Update due
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/50 text-positive">
                                Current
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Performance Highlights Row (Best & Worst Performers) */}
          {(best || worst) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {best && (
                <Link
                  to={`/investments/${best.id}`}
                  className="card p-4 hover:shadow-md transition-shadow flex items-start justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-positive">
                      <Award size={14} />
                      <span>Best Performer</span>
                    </div>
                    <p className="text-sm font-semibold text-text mt-1.5 truncate group-hover:underline">
                      {best.name}
                    </p>
                    <p className="text-xs text-muted mt-0.5">
                      {best.category} · {formatINR(best.currentValue)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 dark:bg-emerald-950/50 text-positive">
                      {formatReturn(best.returnPct)}
                    </span>
                    <p className={`text-xs font-medium mt-1.5 tabular-nums ${plClass(best.profitLoss)}`}>
                      {formatPL(best.profitLoss)}
                    </p>
                  </div>
                </Link>
              )}

              {worst && (
                <Link
                  to={`/investments/${worst.id}`}
                  className="card p-4 hover:shadow-md transition-shadow flex items-start justify-between gap-3 group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <TrendingDown size={14} className={worst.profitLoss < 0 ? 'text-negative' : ''} />
                      <span>Lowest Return</span>
                    </div>
                    <p className="text-sm font-semibold text-text mt-1.5 truncate group-hover:underline">
                      {worst.name}
                    </p>
                    <p className="text-xs text-muted mt-0.5">
                      {worst.category} · {formatINR(worst.currentValue)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        worst.returnPct !== null && worst.returnPct < 0
                          ? 'bg-red-50 dark:bg-red-950/50 text-negative'
                          : 'bg-fill text-muted'
                      }`}
                    >
                      {formatReturn(worst.returnPct)}
                    </span>
                    <p className={`text-xs font-medium mt-1.5 tabular-nums ${plClass(worst.profitLoss)}`}>
                      {formatPL(worst.profitLoss)}
                    </p>
                  </div>
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Right 1/3 Column */}
        <div className="space-y-6">
          {/* Interactive Asset Allocation Donut */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h2 className="text-base font-semibold text-text">Asset Allocation</h2>
                <p className="text-xs text-muted mt-0.5">Hover slice or category to inspect</p>
              </div>
              <Link
                to="/settings"
                className="text-xs font-medium text-muted hover:text-text transition-colors"
              >
                Targets
              </Link>
            </div>

            {allocation.length === 0 || totalValue === 0 ? (
              <div className="h-52 flex items-center justify-center text-xs text-muted">
                No valuation data to break down yet
              </div>
            ) : (
              <>
                <div className="relative h-52 flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={allocation}
                        dataKey="currentValue"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={84}
                        paddingAngle={2}
                        stroke="none"
                        onMouseLeave={() => setActiveCategory(null)}
                      >
                        {allocation.map(item => {
                          const isDimmed = activeCategory !== null && activeCategory !== item.category;
                          return (
                            <Cell
                              key={item.category}
                              fill={categoryColor(item.category)}
                              fillOpacity={isDimmed ? 0.3 : 1}
                              onMouseEnter={() => setActiveCategory(item.category)}
                              className="cursor-pointer transition-opacity outline-none"
                            />
                          );
                        })}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Center label (never obscured by floating tooltip) */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span className="text-[11px] font-medium text-muted truncate max-w-[100px]">
                      {activeSlice ? activeSlice.category : 'Total Value'}
                    </span>
                    <span className="text-sm font-bold text-text tabular-nums mt-0.5">
                      {formatCompact(activeSlice ? activeSlice.currentValue : totalValue)}
                    </span>
                    <span className="text-[11px] font-medium text-muted tabular-nums">
                      {activeSlice ? `${(activeSlice.pct * 100).toFixed(1)}%` : '100%'}
                    </span>
                  </div>
                </div>

                {/* Category Legend & Target Comparison */}
                <div className="space-y-2.5 mt-3 pt-3 border-t border-divider">
                  {allocation.map(item => {
                    const targetPct = targetAllocation?.[item.category];
                    const highlighted = activeCategory === item.category;
                    const actualPct = item.pct * 100;
                    return (
                      <button
                        key={item.category}
                        type="button"
                        onMouseEnter={() => setActiveCategory(item.category)}
                        onMouseLeave={() => setActiveCategory(null)}
                        onClick={() => navigate(`/investments?category=${encodeURIComponent(item.category)}`)}
                        className={`w-full text-left p-1.5 -mx-1.5 rounded-lg transition-colors ${
                          highlighted ? 'bg-fill' : 'hover:bg-fill/60'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="inline-flex items-center gap-2 font-medium text-text">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: categoryColor(item.category) }}
                            />
                            {item.category}
                          </span>
                          <span className="tabular-nums text-muted">
                            <strong className="font-semibold text-text">{actualPct.toFixed(1)}%</strong>
                            {typeof targetPct === 'number' && targetPct > 0 && (
                              <span className="ml-1 text-[11px]">/ {targetPct}%</span>
                            )}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-fill overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(2, actualPct))}%`,
                              backgroundColor: categoryColor(item.category),
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Recent Activity Feed (Template List02 style) */}
          <div className="card p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-text">
                Recent Activity
                <span className="text-xs font-normal text-muted ml-1.5">
                  ({recentTransactions.length})
                </span>
              </h2>
              <span className="text-xs text-muted">Latest Entries</span>
            </div>

            {recentTransactions.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                No transactions logged yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {recentTransactions.slice(0, 6).map(tx => {
                  const isAdd = tx.type === 'add';
                  const isWithdraw = tx.type === 'withdraw';
                  return (
                    <Link
                      key={tx.id}
                      to={`/investments/${tx.investment_id}`}
                      className="group flex items-center justify-between p-2 -mx-2 rounded-lg hover:bg-fill transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`p-2 rounded-lg shrink-0 ${
                            isAdd
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-positive'
                              : isWithdraw
                              ? 'bg-red-50 dark:bg-red-950/50 text-negative'
                              : 'bg-fill text-text'
                          }`}
                        >
                          {isAdd ? (
                            <ArrowDownRight size={15} />
                          ) : isWithdraw ? (
                            <ArrowUpRight size={15} />
                          ) : (
                            <RefreshCw size={15} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-text truncate">
                            {tx.investment_name}
                          </p>
                          <p className="text-[11px] text-muted truncate">
                            {isAdd ? 'Added' : isWithdraw ? 'Withdrawn' : 'Value Update'} ·{' '}
                            {formatDate(tx.date)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            isAdd
                              ? 'text-positive'
                              : isWithdraw
                              ? 'text-negative'
                              : 'text-text'
                          }`}
                        >
                          {isAdd ? '+' : isWithdraw ? '−' : ''}
                          {formatINR(tx.amount)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            <div className="pt-4 mt-4 border-t border-divider">
              <Link
                to="/investments"
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-medium
                  bg-gradient-to-r from-zinc-900 to-zinc-800 dark:from-zinc-100 dark:to-zinc-200
                  text-white dark:text-zinc-900 hover:from-zinc-800 hover:to-zinc-700
                  dark:hover:from-zinc-200 dark:hover:to-zinc-300 shadow-sm transition-all"
              >
                <span>View All Investments</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {excelOpen && (
        <Suspense fallback={null}>
          <ExcelImportModal
            open={excelOpen}
            onClose={() => setExcelOpen(false)}
            onImported={handleRefreshAll}
          />
        </Suspense>
      )}
    </div>
  );
}
