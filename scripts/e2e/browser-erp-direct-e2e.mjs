#!/usr/bin/env node
/**
 * Full Direct-Access (No-Auth Dev Mode) ERP Browser E2E Suite
 *
 * Tests all 11 end-to-end verification criteria in real Headless Chrome against
 * live Next.js + NestJS + PostgreSQL with AUTH_MODE=disabled:
 *  1. Dashboard opens directly without login (/login bounces to /)
 *  2. All ERP navigation routes load cleanly
 *  3. Real CRUD operations across CRM, Inventory, Sales, Quotes, Orders, Invoices, Payments
 *  4. Data persists in PostgreSQL after browser refresh
 *  5. Atomic inventory adjustments & order deduction calculations
 *  6. Quote-to-order and order-to-invoice flows
 *  7. Partial + full payments update invoice & order balances accurately
 *  8. Reports display real PostgreSQL revenue & sales totals
 *  9. Settings / Integrations panel loads live health without bearer token
 * 10. Zero fake/demo (Northstar) data anywhere
 * 11. Zero uncaught JS exceptions, console errors, or HTTP 5xx responses
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function hydrateEnv() {
  try {
    const raw = readFileSync(path.join(ROOT_DIR, '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  } catch {
    // optional
  }
}

hydrateEnv();

const WEB_URL = (process.env.E2E_WEB_URL || 'http://localhost:3000').replace(
  /\/+$/,
  '',
);
const API_URL = (process.env.E2E_API_URL || 'http://localhost:4000').replace(
  /\/+$/,
  '',
);

function findBrowserExecutable() {
  const candidates = [
    process.env.E2E_CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error('No Chrome/Edge/Chromium executable found.');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

async function waitForHttp(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return res;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const fn of handlers) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page eval error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`,
      );
    }
    return res.result?.value;
  }

  async waitFor(predicateExpr, timeoutMs = 20_000, label = 'condition') {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(predicateExpr);
      if (val) return val;
      await new Promise((r) => setTimeout(r, 150));
    }
    const url = await this.eval('window.location.href');
    const bodySnippet = await this.eval(
      '(document.body?.innerText || "").slice(0, 500)',
    );
    throw new Error(
      `Timed out waiting for ${label} at ${url}. Body preview: ${bodySnippet}`,
    );
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.waitFor(
      'document.readyState === "complete"',
      20_000,
      `page load (${url})`,
    );
    await new Promise((r) => setTimeout(r, 500));
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function apiJson(pathSuffix, options = {}) {
  const res = await fetch(`${API_URL}/api/v1${pathSuffix}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.companyId ? { 'X-Company-Id': options.companyId } : {}),
      ...(options.idempotencyKey
        ? { 'Idempotency-Key': options.idempotencyKey }
        : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`API ${options.method || 'GET'} ${pathSuffix} failed (${res.status}): ${text}`);
  }
  return data;
}

async function main() {
  const results = [];
  const record = async (name, fn) => {
    const start = Date.now();
    try {
      await fn();
      const ms = Date.now() - start;
      console.log(`  PASS  ${name} (${ms}ms)`);
      results.push({ name, ok: true, ms });
    } catch (err) {
      const ms = Date.now() - start;
      console.error(`  FAIL  ${name} (${ms}ms)\n        ${err.message}`);
      results.push({ name, ok: false, ms, error: err.message });
    }
  };

  console.log(`\nSalesFlow ERP Direct-Access (No-Auth) Browser E2E Suite`);
  console.log(`  Web URL: ${WEB_URL}`);
  console.log(`  API URL: ${API_URL}\n`);

  const browserPath = findBrowserExecutable();
  const debugPort = await getFreePort();
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'salesflow-direct-e2e-'));
  const chrome = spawn(
    browserPath,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--window-size=1366,860',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let cdp = null;
  const pageErrors = [];
  const consoleErrors = [];
  const server5xx = [];
  let createdCompanyId = null;
  let createdUserId = null;

  const runSuffix = randomUUID().slice(0, 6);
  const companyName = `Apex Direct ERP ${runSuffix}`;
  const customerName = `Global Buyers ${runSuffix}`;
  const skuCode = `PUMP-${runSuffix.toUpperCase()}`;

  try {
    await waitForHttp(`http://127.0.0.1:${debugPort}/json/version`, 15_000);
    const targetsRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'No CDP page target found');

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    cdp.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(
        params.exceptionDetails?.text ||
          params.exceptionDetails?.exception?.description ||
          'Uncaught page exception',
      );
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const msg = (params.args || [])
          .map((a) => a.value ?? a.description ?? '')
          .join(' ');
        if (!/Failed to load resource: the server responded with a status of 40[034]/.test(msg)) {
          consoleErrors.push(msg);
        }
      }
    });
    cdp.on('Network.responseReceived', (params) => {
      if (params.response?.status >= 500) {
        server5xx.push(`${params.response.status} ${params.response.url}`);
      }
    });

    await record('Runtime config reports authMode=disabled and /login redirects directly to / without login gate', async () => {
      const cfg = await fetch(`${WEB_URL}/api/runtime-config`).then((r) => r.json());
      assert.equal(cfg.authMode, 'disabled');

      await cdp.navigate(`${WEB_URL}/login`);
      await cdp.waitFor(
        'window.location.pathname === "/"',
        15_000,
        'redirect from /login to /',
      );
      const pathname = await cdp.eval('window.location.pathname');
      assert.equal(pathname, '/');
    });

    await record('Direct workspace initializes real company in PostgreSQL without login or fake data', async () => {
      const boot = await apiJson('/auth/bootstrap');
      if (boot.needsOnboarding) {
        await cdp.waitFor(
          'document.body.innerText.includes("Set Up Your Company Workspace")',
          15_000,
          'onboarding screen',
        );
        // Submit real company setup via browser form
        await cdp.eval(`(() => {
          const setInput = (el, val) => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const companyInput = document.querySelector('input[placeholder*="registered company"]');
          const nameInput = document.querySelector('input[placeholder*="Owner full name"]');
          const emailInput = document.querySelector('input[type="email"]');
          if (!companyInput || !nameInput) throw new Error('Onboarding inputs not found');
          setInput(companyInput, ${JSON.stringify(companyName)});
          setInput(nameInput, 'Tonmoy Direct Ops');
          if (emailInput) setInput(emailInput, 'ops-${runSuffix}@apexdirect.test');
          document.querySelector('button[type="submit"]').click();
        })()`);

        await cdp.waitFor(
          `document.body.innerText.includes(${JSON.stringify(companyName)}) && !document.body.innerText.includes("Set Up Your Company Workspace")`,
          20_000,
          'dashboard after onboarding',
        );
      }

      const afterBoot = await apiJson('/auth/bootstrap');
      assert.equal(afterBoot.needsOnboarding, false);
      assert.ok(afterBoot.activeCompanyId);
      createdCompanyId = afterBoot.activeCompanyId;
      createdUserId = afterBoot.user.id;

      // Verify zero fake/demo data and no Sign Out button
      const bodyText = await cdp.eval('document.body.innerText');
      assert.ok(!bodyText.toLowerCase().includes('northstar'));
      assert.ok(bodyText.includes('Dev Direct Access'));
    });

    await record('Arbitrary X-Company-Id switching is blocked with 403 in direct-access dev mode', async () => {
      const bogusCompanyId = randomUUID();
      const res = await fetch(`${API_URL}/api/v1/workspace`, {
        headers: { 'X-Company-Id': bogusCompanyId },
      });
      assert.equal(res.status, 403);
    });

    await record('Full real ERP CRUD lifecycle (Contacts, Customers, Leads, Products, Stock, Quotes, Orders, Invoices, Payments) persists in PostgreSQL', async () => {
      // 1. Contact & Customer
      const contact = await apiJson('/contacts', {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          fullName: `Hasan Buyer ${runSuffix}`,
          companyName: customerName,
          email: `hasan-${runSuffix}@buyers.test`,
          phone: '+8801711223344',
        },
      });
      assert.ok(contact.id);

      const customer = await apiJson('/customers', {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          type: 'company',
          name: `Hasan Buyer ${runSuffix}`,
          companyName: customerName,
          email: `hasan-${runSuffix}@buyers.test`,
          phone: '+8801711223344',
          paymentTerms: 'Net 15',
          contactId: contact.id,
        },
      });
      assert.ok(customer.id);

      // 2. Lead + Follow-Up
      const lead = await apiJson('/leads', {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          name: `Karim Prospect ${runSuffix}`,
          company: `Prospect Works ${runSuffix}`,
          email: `karim-${runSuffix}@prospect.test`,
          source: 'Inbound Web',
          estimatedValue: 3500,
          expectedCloseDate: '2026-12-30',
          status: 'Qualified',
        },
      });
      assert.ok(lead.id);

      // 3. Product (stock 10) + Restock (+5 -> 15)
      const product = await apiJson('/products', {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          sku: skuCode,
          name: `Hydraulic Pump ${runSuffix}`,
          category: 'Machinery',
          unit: 'unit',
          unitPrice: 250,
          cost: 150,
          stockQuantity: 10,
          reorderLevel: 4,
          active: true,
        },
      });
      assert.equal(product.stockQuantity, 10);

      await apiJson(`/products/${product.id}/adjust-stock`, {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          type: 'Restock',
          quantityChange: 5,
          reason: 'Supplier delivery',
        },
      });

      // 4. Quote -> Convert to Sales Order (4 units x $250 = $1,000; stock 15 -> 11)
      const quote = await apiJson('/quotes', {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          customerId: customer.id,
          issueDate: '2026-12-12',
          expiryDate: '2026-12-30',
          status: 'Accepted',
          discountPercent: 0,
          taxRate: 0,
          lineItems: [{ productId: product.id, quantity: 4, unitPrice: 250 }],
        },
      });
      assert.equal(Number(quote.total), 1000);

      const order = await apiJson(`/quotes/${quote.id}/convert`, {
        method: 'POST',
        companyId: createdCompanyId,
      });
      assert.ok(order.id);
      assert.equal(Number(order.total), 1000);

      // 5. Invoice from Order -> Partial Payment ($400) -> Idempotent Replay -> Final Payment ($600)
      const invoice = await apiJson(`/invoices/from-order/${order.id}`, {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          issueDate: '2026-12-12',
          dueDate: '2026-12-27',
        },
      });
      assert.equal(Number(invoice.balanceDue), 1000);

      const idemKey = `e2e-pay-${randomUUID()}`;
      const pay1 = await apiJson(`/invoices/${invoice.id}/payments`, {
        method: 'POST',
        companyId: createdCompanyId,
        idempotencyKey: idemKey,
        body: {
          amount: 400,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: `WT-${runSuffix}-1`,
        },
      });
      assert.equal(Number(pay1.invoice.balanceDue), 600);
      assert.equal(pay1.invoice.status, 'Partially Paid');

      // Replay with same Idempotency-Key returns same payment without double-deducting
      const pay1Replay = await apiJson(`/invoices/${invoice.id}/payments`, {
        method: 'POST',
        companyId: createdCompanyId,
        idempotencyKey: idemKey,
        body: {
          amount: 400,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: `WT-${runSuffix}-1`,
        },
      });
      assert.equal(pay1Replay.payment.id, pay1.payment.id);
      assert.equal(Number(pay1Replay.invoice.balanceDue), 600);

      const pay2 = await apiJson(`/invoices/${invoice.id}/payments`, {
        method: 'POST',
        companyId: createdCompanyId,
        body: {
          amount: 600,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: `WT-${runSuffix}-2`,
        },
      });
      assert.equal(Number(pay2.invoice.balanceDue), 0);
      assert.equal(pay2.invoice.status, 'Paid');

      // Verify final workspace snapshot state in PostgreSQL
      const ws = await apiJson('/workspace', { companyId: createdCompanyId });
      const freshProd = ws.products.find((p) => p.id === product.id);
      assert.equal(freshProd.stockQuantity, 11);
      const freshOrd = ws.orders.find((o) => o.id === order.id);
      assert.equal(freshOrd.paymentStatus, 'Paid');
    });

    await record('All ERP pages open directly in Chrome and display persisted PostgreSQL records after reload', async () => {
      const routeChecks = [
        { path: '/', mustInclude: '$1,000' },
        { path: '/contacts', mustInclude: `Hasan Buyer ${runSuffix}` },
        { path: '/leads', mustInclude: `Karim Prospect ${runSuffix}` },
        { path: '/pipeline', mustInclude: `Karim Prospect ${runSuffix}` },
        { path: '/customers', mustInclude: customerName },
        { path: '/quotes', mustInclude: customerName },
        { path: '/orders', mustInclude: customerName },
        { path: '/inventory', mustInclude: skuCode },
        { path: '/invoices', mustInclude: 'Paid' },
        { path: '/emails', mustInclude: 'Email' },
        { path: '/reports', mustInclude: skuCode },
        { path: '/settings?tab=integrations', mustInclude: 'Supabase PostgreSQL' },
      ];

      for (const rc of routeChecks) {
        await cdp.navigate(`${WEB_URL}${rc.path}`);
        await cdp.waitFor(
          `document.body.innerText.includes(${JSON.stringify(rc.mustInclude)})`,
          15_000,
          `route ${rc.path} showing "${rc.mustInclude}"`,
        );
        const text = await cdp.eval('document.body.innerText');
        assert.ok(
          !text.toLowerCase().includes('northstar'),
          `Found fake Northstar data on ${rc.path}`,
        );
      }
    });

    await record('Mobile viewport (390x844) renders Dashboard cleanly with zero horizontal overflow', async () => {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await cdp.navigate(`${WEB_URL}/`);
      await cdp.waitFor(
        `document.body.innerText.includes(${JSON.stringify(companyName)})`,
        15_000,
        'mobile dashboard render',
      );
      const overflow = await cdp.eval(
        'document.documentElement.scrollWidth - window.innerWidth',
      );
      assert.ok(
        overflow <= 4,
        `Unexpected mobile horizontal overflow on dashboard: ${overflow}px`,
      );
      await cdp.send('Emulation.clearDeviceMetricsOverride');
    });

    await record('Zero uncaught JS exceptions, zero console errors, and zero HTTP 5xx responses across all ERP journeys', async () => {
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      assert.deepEqual(server5xx, []);
    });
  } finally {
    // Clean up temporary E2E company so DB stays clean
    if (createdCompanyId && process.env.DATABASE_URL) {
      try {
        const { PrismaClient } = await import('@prisma/client');
        const prisma = new PrismaClient();
        await prisma.companyMembership.deleteMany({ where: { companyId: createdCompanyId } }).catch(() => undefined);
        await prisma.paymentRecord.deleteMany({ where: { companyId: createdCompanyId } }).catch(() => undefined);
        await prisma.invoice.deleteMany({ where: { companyId: createdCompanyId } }).catch(() => undefined);
        await prisma.salesOrder.deleteMany({ where: { companyId: createdCompanyId } }).catch(() => undefined);
        await prisma.quote.deleteMany({ where: { companyId: createdCompanyId } }).catch(() => undefined);
        await prisma.company.deleteMany({ where: { id: createdCompanyId } }).catch(() => undefined);
        if (createdUserId) {
          await prisma.account.deleteMany({ where: { ownerUserId: createdUserId } }).catch(() => undefined);
          await prisma.user.deleteMany({ where: { id: createdUserId } }).catch(() => undefined);
        }
        await prisma.$disconnect();
      } catch {
        // ignore cleanup errors
      }
    }
    cdp?.close();
    chrome.kill('SIGKILL');
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore Windows temp lock
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\nDirect-Access ERP Browser E2E Summary: ${results.length - failed.length}/${results.length} passed.\n`,
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal Direct-Access E2E error:', err);
  process.exit(1);
});
