// API client

const BASE = '/api';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const currentProfile =
    localStorage.getItem('auth_username') ||
    localStorage.getItem('app_current_profile') ||
    'default-profile';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-user-id': currentProfile,
    ...(options?.headers as Record<string, string>),
  };

  const res = await fetch(BASE + url, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let body: { error?: string; message?: string; details?: unknown } = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      // Non-JSON response such as HTML 404/502/504 from reverse proxy
    }
    const errMsg =
      (body.error === 'Database connection failed' && body.message ? body.message : null) ||
      body.error ||
      body.message ||
      (res.status === 404 ? `API route not found (HTTP 404 on ${url})` : null) ||
      (res.statusText ? `${res.status} ${res.statusText}` : `Server error (HTTP ${res.status})`);
    throw new ApiError(res.status, errMsg, body.details);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

// Health
export const checkHealthApi = () =>
  request<{ status: string; db?: string; message?: string; error?: string }>('/health');

// Auth
export const loginApi = (username: string, password: string) =>
  request<{ success: boolean; user: { id: string; username: string } }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

export const registerApi = (username: string, password: string) =>
  request<{ success: boolean; user: { id: string; username: string } }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

export const changePasswordApi = (newPassword: string) =>
  request<{ success: boolean; message: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });

// Profiles
export interface ProfileAccount {
  id: string;
  name: string;
}
export const getProfiles = () => request<ProfileAccount[]>('/profiles');
export const createProfile = (name: string) =>
  request<ProfileAccount>('/profiles', { method: 'POST', body: JSON.stringify({ name }) });
export const deleteProfile = (id: string) =>
  request<{ success: boolean; message: string }>(`/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' });

// Dashboard
export const getDashboard = () => request<import('../types').DashboardData>('/dashboard');
export const getPortfolioHistory = (range: string) => request<import('../types').PortfolioPoint[]>(`/portfolio/history?range=${range}`);

// Investments
export const getInvestments = () => request<import('../types').InvestmentWithMetrics[]>('/investments');
export const createInvestment = (data: { name: string; category: string }) =>
  request<import('../types').Investment>('/investments', { method: 'POST', body: JSON.stringify(data) });
export const getInvestment = (id: number) => request<import('../types').InvestmentDetail>(`/investments/${id}`);
export const updateInvestment = (id: number, data: Partial<{ name: string; category: string }>) =>
  request<import('../types').InvestmentDetail>(`/investments/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteInvestment = (id: number) =>
  request<void>(`/investments/${id}`, { method: 'DELETE' });
export const getInvestmentHistory = (id: number, range: string) =>
  request<import('../types').PortfolioPoint[]>(`/investments/${id}/history?range=${range}`);

// Transactions
export const getTransactions = (investmentId: number, params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return request<import('../types').Transaction[]>(`/investments/${investmentId}/transactions${qs}`);
};
export const createTransaction = (investmentId: number, data: Omit<import('../types').Transaction, 'id' | 'investment_id' | 'created_at'>) =>
  request<import('../types').Transaction>(`/investments/${investmentId}/transactions`, { method: 'POST', body: JSON.stringify(data) });
export const updateTransaction = (id: number, data: Partial<Omit<import('../types').Transaction, 'id' | 'investment_id' | 'created_at'>>) =>
  request<import('../types').Transaction>(`/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteTransaction = (id: number) =>
  request<void>(`/transactions/${id}`, { method: 'DELETE' });

// Settings
export const getSettings = () => request<import('../types').Settings>('/settings');
export const updateSettings = (data: import('../types').Settings) =>
  request<import('../types').Settings>('/settings', { method: 'PUT', body: JSON.stringify(data) });
export const deleteAccount = () =>
  request<{ success: boolean; message: string }>('/settings/account', { method: 'DELETE' });

// Export / Import
export const exportJSON = () => window.open('/api/export/json', '_blank');
export const exportCSV = () => window.open('/api/export/csv', '_blank');
export const importJSON = (data: unknown) =>
  request<{ success: boolean; invested: number; transactions: number }>('/import/json', { method: 'POST', body: JSON.stringify(data) });

