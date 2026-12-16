import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Coins,
  Cpu,
  Home,
  Landmark,
  Layers,
  Menu,
  Moon,
  PieChart,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  Sun,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { getInvestments } from '../lib/api';
import type { DashboardData, InvestmentWithMetrics } from '../types';

type MenuState = 'full' | 'collapsed' | 'hidden';
type UpdateDueItem = DashboardData['updatesDue'][number];

const BASE_ASSET_CATEGORIES = [
  'Mutual Funds',
  'Stocks',
  'Fixed Deposits',
  'Gold',
  'PPF/EPF',
] as const;

const CATEGORY_ICON_MAP: Record<string, typeof PieChart> = {
  'Mutual Funds': PieChart,
  'Stocks': TrendingUp,
  'Fixed Deposits': Landmark,
  'Gold': Coins,
  'PPF/EPF': Shield,
  'Crypto': Cpu,
  'Other': Layers,
};

function getCategoryLabel(category: string): string {
  return category === 'PPF/EPF' ? 'PPF / EPF' : category;
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [menuState, setMenuState] = useState<MenuState>('full');
  const [isHovered, setIsHovered] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [assetsExpanded, setAssetsExpanded] = useState(true);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') ?? '');
  const [updatesDue, setUpdatesDue] = useState<UpdateDueItem[]>([]);
  const [investments, setInvestments] = useState<InvestmentWithMetrics[] | null>(null);
  const [expandedClasses, setExpandedClasses] = useState<Record<string, boolean>>({});

  // Sync mobile/desktop breakpoint
  useEffect(() => {
    const handleResize = () => {
      const desktop = window.innerWidth >= 1024;
      setIsMobile(!desktop);
      if (!desktop) {
        setIsMobileMenuOpen(false);
      } else {
        setMenuState(prev => (prev === 'hidden' ? 'full' : prev));
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Listen for updates-due & investments broadcasts without extra API requests
  useEffect(() => {
    const onUpdates = (e: Event) => {
      const detail = (e as CustomEvent<UpdateDueItem[]>).detail;
      if (Array.isArray(detail)) setUpdatesDue(detail);
    };
    const onInvestments = (e: Event) => {
      const detail = (e as CustomEvent<InvestmentWithMetrics[]>).detail;
      if (Array.isArray(detail)) setInvestments(detail);
    };
    const onRefreshSidebar = () => {
      getInvestments()
        .then(list => setInvestments(list))
        .catch(() => {});
    };
    window.addEventListener('portfolio-updates-due', onUpdates);
    window.addEventListener('portfolio-investments-updated', onInvestments);
    window.addEventListener('portfolio-refresh-sidebar', onRefreshSidebar);
    return () => {
      window.removeEventListener('portfolio-updates-due', onUpdates);
      window.removeEventListener('portfolio-investments-updated', onInvestments);
      window.removeEventListener('portfolio-refresh-sidebar', onRefreshSidebar);
    };
  }, []);

  // Load investments once on direct visits to routes that don't fetch investments themselves
  useEffect(() => {
    if (
      investments === null &&
      location.pathname !== '/' &&
      location.pathname !== '/investments'
    ) {
      getInvestments()
        .then(list => setInvestments(list))
        .catch(() => {});
    }
  }, [investments, location.pathname]);

  const assetClassEntries = useMemo(() => {
    const grouped = new Map<string, InvestmentWithMetrics[]>();
    for (const base of BASE_ASSET_CATEGORIES) {
      grouped.set(base, []);
    }
    for (const inv of investments ?? []) {
      const list = grouped.get(inv.category);
      if (list) list.push(inv);
      else grouped.set(inv.category, [inv]);
    }
    return Array.from(grouped.entries()).map(([category, items]) => ({
      category,
      label: getCategoryLabel(category),
      icon: CATEGORY_ICON_MAP[category] ?? Layers,
      items,
    }));
  }, [investments]);

  // Sync top search box with ?q param when visiting /investments
  useEffect(() => {
    setSearchQuery(searchParams.get('q') ?? '');
  }, [searchParams]);

  const toggleDesktopMenu = () => {
    setMenuState(prev => (prev === 'full' ? 'collapsed' : 'full'));
  };

  const showText =
    isMobile ? isMobileMenuOpen : menuState === 'full' || (menuState === 'collapsed' && isHovered);

  const sidebarWidthClass = isMobile
    ? 'w-64'
    : menuState === 'collapsed' && !isHovered
    ? 'w-16'
    : 'w-64';

  const desktopMarginLeft = isMobile ? '0px' : menuState === 'collapsed' && !isHovered ? '4rem' : '16rem';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/investments?q=${encodeURIComponent(q)}` : '/investments');
  };

  const activeCategory = searchParams.get('category') || '';

  // Dynamic breadcrumb label
  const breadcrumbLabel = (() => {
    if (location.pathname === '/') return 'Overview';
    if (location.pathname === '/investments') {
      return activeCategory ? activeCategory : 'Holdings';
    }
    if (location.pathname.startsWith('/investments/')) return 'Investment Detail';
    if (location.pathname === '/expenses') return 'Expenses';
    if (location.pathname === '/settings') return 'Settings';
    return 'Portfolio';
  })();

  const renderSidebarBody = () => (
    <div className="h-full flex flex-col">
      {/* Sidebar Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-divider shrink-0">
        <Link
          to="/"
          onClick={() => isMobile && setIsMobileMenuOpen(false)}
          className="flex items-center gap-3 min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <TrendingUp className="w-4 h-4" />
          </div>
          {showText && (
            <span className="text-base font-semibold text-text truncate">WealthTrack</span>
          )}
        </Link>
        {isMobile && (
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-fill"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Sidebar Nav Sections */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-4 px-2.5 space-y-6">
        {/* Overview Section */}
        <div>
          {showText && (
            <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
              Overview
            </div>
          )}
          <div className="space-y-1">
            <NavLink
              to="/"
              end
              onClick={() => isMobile && setIsMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center px-3 py-2 text-sm rounded-lg transition-colors relative group ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-fill'
                }`
              }
              title={!showText ? 'Dashboard' : undefined}
            >
              <Home className="w-4 h-4 shrink-0" />
              {showText && <span className="ml-3 truncate">Dashboard</span>}
            </NavLink>

            <NavLink
              to="/investments"
              end
              onClick={() => isMobile && setIsMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center px-3 py-2 text-sm rounded-lg transition-colors relative group ${
                  isActive && !activeCategory
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-fill'
                }`
              }
              title={!showText ? 'All Holdings' : undefined}
            >
              <Wallet className="w-4 h-4 shrink-0" />
              {showText && <span className="ml-3 flex-1 truncate">Holdings</span>}
            </NavLink>

            <NavLink
              to="/expenses"
              onClick={() => isMobile && setIsMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center px-3 py-2 text-sm rounded-lg transition-colors relative group ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-fill'
                }`
              }
              title={!showText ? 'Expenses' : undefined}
            >
              <Receipt className="w-4 h-4 shrink-0" />
              {showText && <span className="ml-3 flex-1 truncate">Expenses</span>}
            </NavLink>
          </div>
        </div>

        {/* Asset Classes Section (dynamically expands with Crypto & custom categories) */}
        <div>
          {showText ? (
            <button
              type="button"
              onClick={() => setAssetsExpanded(v => !v)}
              className="w-full flex items-center justify-between px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-text"
            >
              <span>Asset Classes</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${assetsExpanded ? 'rotate-180' : ''}`}
              />
            </button>
          ) : (
            <div className="my-2 border-t border-divider mx-2" />
          )}

          {(assetsExpanded || !showText) && (
            <div className="space-y-1">
              {assetClassEntries.map(item => {
                const isCatActive =
                  location.pathname === '/investments' && activeCategory === item.category;
                const Icon = item.icon;
                const hasItems = item.items.length > 0;
                const isOpen = expandedClasses[item.category] ?? isCatActive;
                return (
                  <div key={item.category}>
                    <div
                      className={`flex items-center rounded-lg transition-colors ${
                        isCatActive
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                          : 'text-gray-700 dark:text-gray-300 hover:bg-fill'
                      }`}
                    >
                      <Link
                        to={`/investments?category=${encodeURIComponent(item.category)}`}
                        onClick={() => isMobile && setIsMobileMenuOpen(false)}
                        className="flex-1 flex items-center px-3 py-2 text-sm min-w-0"
                        title={!showText ? item.label : undefined}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        {showText && <span className="ml-3 truncate">{item.label}</span>}
                      </Link>
                      {showText && hasItems && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedClasses(prev => ({
                              ...prev,
                              [item.category]: !isOpen,
                            }))
                          }
                          className="mr-1.5 px-1.5 py-0.5 rounded text-[11px] text-muted hover:text-text inline-flex items-center gap-0.5"
                          title={`Show ${item.label} investments`}
                        >
                          <span>{item.items.length}</span>
                          <ChevronRight
                            className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                          />
                        </button>
                      )}
                    </div>

                    {showText && hasItems && isOpen && (
                      <div className="ml-6 pl-3 border-l border-divider my-1 space-y-0.5">
                        {item.items.map(inv => (
                          <NavLink
                            key={inv.id}
                            to={`/investments/${inv.id}`}
                            onClick={() => isMobile && setIsMobileMenuOpen(false)}
                            className={({ isActive }) =>
                              `block px-2 py-1 text-xs rounded-md truncate transition-colors ${
                                isActive
                                  ? 'text-blue-600 dark:text-blue-400 font-medium bg-blue-50/70 dark:bg-blue-950/30'
                                  : 'text-muted hover:text-text hover:bg-fill'
                              }`
                            }
                          >
                            {inv.name}
                          </NavLink>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer Nav */}
      <div className="px-2.5 py-3 border-t border-divider space-y-1 shrink-0">
        <NavLink
          to="/settings"
          onClick={() => isMobile && setIsMobileMenuOpen(false)}
          className={({ isActive }) =>
            `flex items-center px-3 py-2 text-sm rounded-lg transition-colors ${
              isActive
                ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-medium'
                : 'text-gray-700 dark:text-gray-300 hover:bg-fill'
            }`
          }
          title={!showText ? 'Settings' : undefined}
        >
          <Settings className="w-4 h-4 shrink-0" />
          {showText && <span className="ml-3 truncate">Settings</span>}
        </NavLink>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-bg text-text">
      {/* Mobile Sidebar Drawer + Backdrop */}
      {isMobile ? (
        <>
          <aside
            className={`fixed inset-y-0 left-0 z-50 w-64 bg-surface border-r border-divider transform transition-transform duration-200 ease-in-out ${
              isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {renderSidebarBody()}
          </aside>
          {isMobileMenuOpen && (
            <div
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setIsMobileMenuOpen(false)}
            />
          )}
        </>
      ) : (
        /* Desktop Fixed Collapsible Sidebar */
        <aside
          className={`fixed inset-y-0 left-0 z-30 bg-surface border-r border-divider transition-all duration-200 ease-in-out ${sidebarWidthClass}`}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {renderSidebarBody()}
        </aside>
      )}

      {/* Main Content Shell */}
      <div
        className="flex-1 flex flex-col min-w-0 transition-all duration-200 ease-in-out"
        style={{ marginLeft: desktopMarginLeft }}
      >
        {/* Top Navbar */}
        <header className="h-16 bg-surface border-b border-divider sticky top-0 z-20 flex items-center justify-between px-4 lg:px-6 gap-3 shrink-0">
          {/* Left: Toggle + Breadcrumbs */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => (isMobile ? setIsMobileMenuOpen(v => !v) : toggleDesktopMenu())}
              className="p-2 rounded-lg text-muted hover:text-text hover:bg-fill transition-colors"
              title="Toggle Menu"
              aria-label="Toggle Menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <nav className="hidden sm:flex items-center gap-2 text-sm text-muted truncate">
              <Link to="/" className="flex items-center hover:text-text transition-colors">
                <Home className="w-4 h-4 mr-1.5" />
                Portfolio
              </Link>
              <span>/</span>
              <span className="text-text font-medium truncate">{breadcrumbLabel}</span>
            </nav>
          </div>

          {/* Center: Search */}
          <form onSubmit={handleSearchSubmit} className="hidden md:flex flex-1 max-w-md mx-4">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search holdings or categories..."
                className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg bg-fill/70 border border-divider text-text placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50"
              />
            </div>
          </form>

          {/* Right: Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-full text-muted hover:text-text hover:bg-fill transition-colors"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Updates Due Bell Dropdown */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="relative p-2 rounded-full text-muted hover:text-text hover:bg-fill transition-colors"
                  title="Valuation reminders"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {updatesDue.length > 0 && (
                    <span className="absolute top-0.5 right-0.5 h-4 min-w-[16px] px-1 flex items-center justify-center rounded-full text-[10px] font-semibold bg-red-500 text-white">
                      {updatesDue.length}
                    </span>
                  )}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="w-72 bg-surface border border-divider rounded-xl shadow-lg p-2 z-50"
                >
                  <div className="px-2 py-1.5 text-xs font-semibold text-text border-b border-divider mb-1">
                    Value Updates Due ({updatesDue.length})
                  </div>
                  {updatesDue.length === 0 ? (
                    <div className="px-2 py-3 text-xs text-muted text-center">
                      All holdings are up to date.
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto space-y-1">
                      {updatesDue.map(item => (
                        <DropdownMenu.Item key={item.id} asChild>
                          <Link
                            to={`/investments/${item.id}`}
                            className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs hover:bg-fill cursor-pointer outline-none"
                          >
                            <span className="font-medium text-text truncate pr-2">{item.name}</span>
                            <span className="text-[11px] text-negative shrink-0">
                              {item.daysSince !== null ? `${item.daysSince}d ago` : 'Never'}
                            </span>
                          </Link>
                        </DropdownMenu.Item>
                      ))}
                    </div>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            <Link
              to="/settings"
              className="hidden sm:inline-flex p-2 rounded-full text-muted hover:text-text hover:bg-fill transition-colors"
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </Link>

            <Link
              to="/investments?add=1"
              className="btn btn-primary py-1.5 px-3 text-xs rounded-lg ml-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add Investment</span>
              <span className="sm:hidden">Add</span>
            </Link>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          <div className="max-w-content mx-auto w-full min-w-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
