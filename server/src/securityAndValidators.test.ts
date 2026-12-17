import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import app from './app.js';
import { authMiddleware, DEFAULT_USER_ID } from './middleware/auth.js';
import { escapeCsvCell } from './routes/exportImport.js';
import {
  CreateExpenseSchema,
  CreateInvestmentSchema,
  CreateTxSchema,
} from './validators.js';

describe('CSV export formula injection protection', () => {
  it('prefixes dangerous spreadsheet formula triggers and quotes safely', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(escapeCsvCell('-200')).toBe('"\'-200"');
    expect(escapeCsvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(escapeCsvCell('HDFC "Top 100"')).toBe('"HDFC ""Top 100"""');
  });
});

describe('Input validators', () => {
  it('rounds floating paise cleanly to integer paise and accepts custom categories', () => {
    const tx = CreateTxSchema.parse({
      type: 'add',
      date: '2026-06-01',
      amount: 12345.6,
      price_per_share: 999.4,
    });
    expect(tx.amount).toBe(12346);
    expect(tx.price_per_share).toBe(999);

    const inv = CreateInvestmentSchema.parse({
      name: 'Bitcoin Wallet',
      category: 'Crypto',
    });
    expect(inv.category).toBe('Crypto');

    const exp = CreateExpenseSchema.parse({
      title: 'House Rent',
      category: 'Housing',
      amount: 1800000.2,
      date: '2026-03-01',
      is_recurring: true,
      frequency: 'monthly',
    });
    expect(exp.amount).toBe(1800000);
  });

  it('rejects bad dates and non-positive amounts', () => {
    expect(
      CreateTxSchema.safeParse({ type: 'add', date: '06/2026', amount: 1000 }).success
    ).toBe(false);
    expect(
      CreateExpenseSchema.safeParse({ title: 'Test', amount: -500, date: '2026-03-01' }).success
    ).toBe(false);
  });
});

describe('Security middleware & Express hardening', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    server = http.createServer(app);
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });
  });

  it('pins authMiddleware userId to default-profile even when spoofed headers are sent', () => {
    const fakeReq = {
      headers: { 'x-user-id': 'attacker', authorization: 'Bearer hacker' },
    } as any;
    let called = false;
    authMiddleware(fakeReq, {} as any, () => {
      called = true;
    });
    expect(called).toBe(true);
    expect(fakeReq.userId).toBe(DEFAULT_USER_ID);
  });

  it('sets defensive security headers and omits X-Powered-By', async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });

  it('returns 400 on malformed JSON instead of 500', async () => {
    const res = await fetch(`${baseUrl}/api/investments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBe('Invalid JSON request body');
  });

  it('does not expose removed legacy auth/profile routes', async () => {
    const [authRes, profRes] = await Promise.all([
      fetch(`${baseUrl}/api/auth/login`, { method: 'POST' }),
      fetch(`${baseUrl}/api/profiles`),
    ]);
    expect(authRes.status).toBe(404);
    expect(profRes.status).toBe(404);
  });

  it('registers DELETE /api/investments and DELETE /api/expenses collection routes', async () => {
    const [invRes, expRes] = await Promise.all([
      fetch(`${baseUrl}/api/investments`, { method: 'DELETE' }),
      fetch(`${baseUrl}/api/expenses`, { method: 'DELETE' }),
    ]);
    expect(invRes.status).not.toBe(404);
    expect(expRes.status).not.toBe(404);
  });
});
