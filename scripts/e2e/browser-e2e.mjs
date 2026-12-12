#!/usr/bin/env node
/**
 * Real Browser-Based End-to-End Test Suite for SalesFlow ERP
 *
 * Drives an installed Chromium/Chrome/Edge browser via Chrome DevTools Protocol (CDP)
 * against the running Next.js web app and NestJS API server (zero extra npm deps).
 *
 * Usage:
 *   node scripts/e2e/browser-e2e.mjs
 *
 * Optional env:
 *   E2E_WEB_URL=http://127.0.0.1:3000
 *   E2E_API_URL=http://127.0.0.1:4000
 *   E2E_CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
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
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env optional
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
  throw new Error(
    'No Chrome/Edge/Chromium executable found. Set E2E_CHROME_PATH.',
  );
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

  async waitFor(predicateExpr, timeoutMs = 15_000, label = 'condition') {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(predicateExpr);
      if (val) return val;
      await new Promise((r) => setTimeout(r, 150));
    }
    const url = await this.eval('window.location.href');
    const bodySnippet = await this.eval(
      '(document.body?.innerText || "").slice(0, 400)',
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
    // Allow React hydration & router redirects to settle
    await new Promise((r) => setTimeout(r, 600));
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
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

  console.log(`\nSalesFlow ERP Browser E2E Suite`);
  console.log(`  Web URL: ${WEB_URL}`);
  console.log(`  API URL: ${API_URL}\n`);

  // 1. Live API HTTP endpoint checks
  await record('API /health/live returns 200 ok and /health/ready responds cleanly', async () => {
    const live = await fetch(`${API_URL}/api/v1/health/live`);
    assert.equal(live.status, 200);
    const liveJson = await live.json();
    assert.equal(liveJson.status, 'ok');

    const ready = await fetch(`${API_URL}/api/v1/health/ready`);
    assert.ok(ready.status === 200 || ready.status === 503);
    const readyJson = await ready.json();
    assert.ok(readyJson.dependencies?.postgres);
    assert.ok(readyJson.dependencies?.redis);
  });

  await record('API protects /health/worker-ping, /workspace, and /auth/bootstrap against unauthenticated access', async () => {
    const ping = await fetch(`${API_URL}/api/v1/health/worker-ping`, {
      method: 'POST',
    });
    assert.equal(ping.status, 401);

    const ws = await fetch(`${API_URL}/api/v1/workspace`);
    assert.equal(ws.status, 401);

    const boot = await fetch(`${API_URL}/api/v1/auth/bootstrap`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(boot.status, 401);
  });

  // Launch real headless Chrome with CDP
  const browserPath = findBrowserExecutable();
  const debugPort = await getFreePort();
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'salesflow-e2e-'));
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
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let cdp = null;
  const pageErrors = [];
  const server5xx = [];
  const consoleErrors = [];

  // Optional Prisma client for real two-step unsubscribe verification
  let prisma = null;
  let seededCleanup = null;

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
        // Ignore expected 400/401/404 network error logs caused by intentional negative tests
        if (!/Failed to load resource: the server responded with a status of 40[014]/.test(msg)) {
          consoleErrors.push(msg);
        }
      }
    });
    cdp.on('Network.responseReceived', (params) => {
      if (params.response?.status >= 500) {
        server5xx.push(`${params.response.status} ${params.response.url}`);
      }
    });

    await record('Protected ERP routes redirect unauthenticated users to /login with sanitized ?next= query preserved', async () => {
      await cdp.navigate(`${WEB_URL}/orders?orderId=ord-check-1`);
      await cdp.waitFor(
        'window.location.pathname === "/login"',
        15_000,
        'redirect to /login',
      );
      const href = await cdp.eval('window.location.href');
      const parsed = new URL(href);
      assert.equal(parsed.pathname, '/login');
      assert.equal(parsed.searchParams.get('next'), '/orders?orderId=ord-check-1');

      const text = await cdp.eval('document.body.innerText');
      assert.ok(text.includes('SalesFlow ERP'));
      assert.ok(!text.toLowerCase().includes('northstar'));
    });

    await record('Login page switches modes cleanly and shows clear error on failed login', async () => {
      // Switch to Create an account mode
      await cdp.eval(`(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const signupBtn = btns.find(b => /create an account/i.test(b.textContent || ''));
        if (!signupBtn) throw new Error('Create an account button not found');
        signupBtn.click();
      })()`);

      await cdp.waitFor(
        'document.querySelector("#login-name") !== null',
        5_000,
        'signup mode',
      );

      // Switch back to Sign In and submit invalid credentials
      await cdp.eval(`(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const signInTab = btns.find(b => /back to sign in/i.test(b.textContent || ''));
        if (!signInTab) throw new Error('Back to Sign In button not found');
        signInTab.click();
      })()`);

      await cdp.waitFor(
        'document.querySelector("#login-email") !== null && document.querySelector("#login-password") !== null',
        5_000,
        'sign-in form',
      );

      await cdp.eval(`(() => {
        const setInput = (el, val) => {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        setInput(document.querySelector('#login-email'), 'e2e-nonexistent-user@example.com');
        setInput(document.querySelector('#login-password'), 'InvalidPassword123!');
        document.querySelector('button[type=submit]').click();
      })()`);

      await cdp.waitFor(
        '/invalid|credentials|error|failed|not configured/i.test(document.body.innerText)',
        15_000,
        'failed login error message',
      );
      const stillOnLogin = await cdp.eval('window.location.pathname');
      assert.equal(stillOnLogin, '/login');
    });

    await record('OAuth callback rejects open-redirect ?next=//evil.example and surfaces OAuth errors safely on /login', async () => {
      await cdp.navigate(
        `${WEB_URL}/auth/callback?error=access_denied&error_description=OAuth+cancelled+by+user&next=//evil.example/steal`,
      );
      await cdp.waitFor(
        'window.location.pathname === "/login"',
        15_000,
        'callback redirect to /login',
      );
      const origin = await cdp.eval('window.location.origin');
      assert.equal(origin, WEB_URL);
      const text = await cdp.eval('document.body.innerText');
      assert.ok(text.includes('OAuth cancelled by user'));
    });

    await record('/auth/reset-password renders expired-session recovery guidance cleanly without errors', async () => {
      await cdp.navigate(`${WEB_URL}/auth/reset-password`);
      await cdp.waitFor(
        '/expired|invalid|back to sign in|request a new/i.test(document.body.innerText)',
        15_000,
        'reset-password expired session UI',
      );
    });

    await record('Mobile viewport (390x844) renders /login cleanly with zero horizontal overflow', async () => {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await cdp.navigate(`${WEB_URL}/login`);
      await cdp.waitFor(
        'document.querySelector("input[type=email]") !== null',
        10_000,
        'mobile login render',
      );
      const overflow = await cdp.eval(
        'document.documentElement.scrollWidth - window.innerWidth',
      );
      assert.ok(
        overflow <= 2,
        `Unexpected mobile horizontal overflow: ${overflow}px`,
      );
      await cdp.send('Emulation.clearDeviceMetricsOverride');
    });

    if (process.env.DATABASE_URL) {
      await record('Two-step scanner-safe /unsubscribe page previews without mutating DB and unsubscribes on user click', async () => {
        const { PrismaClient } = await import('@prisma/client');
        prisma = new PrismaClient();
        const suffix = randomUUID().slice(0, 8);
        const userId = randomUUID();
        const accountId = randomUUID();
        const companyId = randomUUID();
        const contactId = randomUUID();
        const token = `e2e-unsub-${randomUUID()}`;

        await prisma.user.create({
          data: {
            id: userId,
            email: `e2e-unsub-${suffix}@salesflow.test`,
            fullName: 'E2E Unsub Owner',
          },
        });
        await prisma.account.create({
          data: {
            id: accountId,
            name: `E2E Account ${suffix}`,
            ownerUserId: userId,
          },
        });
        await prisma.company.create({
          data: {
            id: companyId,
            accountId,
            name: `E2E Unsub Corp ${suffix}`,
            baseCurrency: 'USD',
            timezone: 'UTC',
          },
        });
        await prisma.contact.create({
          data: {
            id: contactId,
            companyId,
            fullName: 'E2E Recipient',
            email: `recipient-${suffix}@client.test`,
            emailNormalized: `recipient-${suffix}@client.test`,
            source: 'MANUAL',
            marketingOptIn: true,
            unsubscribeToken: token,
          },
        });

        seededCleanup = async () => {
          await prisma.company.deleteMany({ where: { id: companyId } }).catch(() => undefined);
          await prisma.account.deleteMany({ where: { id: accountId } }).catch(() => undefined);
          await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
          await prisma.$disconnect();
        };

        // Step 1: Open /unsubscribe?token=... (GET preview only)
        await cdp.navigate(`${WEB_URL}/unsubscribe?token=${encodeURIComponent(token)}`);
        await cdp.waitFor(
          `document.body.innerText.includes("E2E Unsub Corp ${suffix}")`,
          15_000,
          'unsubscribe preview render',
        );

        // Verify GET preview did NOT mutate marketingOptIn in PostgreSQL!
        const beforeClick = await prisma.contact.findUniqueOrThrow({
          where: { id: contactId },
        });
        assert.equal(beforeClick.marketingOptIn, true);
        assert.equal(beforeClick.unsubscribedAt, null);

        // Step 2: Click the confirmation button -> triggers POST /api/v1/public/unsubscribe
        await cdp.eval(`(() => {
          const btn = Array.from(document.querySelectorAll('button')).find(
            b => /confirm unsubscribe|unsubscribe/i.test(b.textContent || '')
          );
          if (!btn) throw new Error('Confirm Unsubscribe button not found');
          btn.click();
        })()`);

        await cdp.waitFor(
          '/unsubscribed|opted out/i.test(document.body.innerText) && !document.querySelector("button")',
          15_000,
          'unsubscribe confirmation state',
        );

        const afterClick = await prisma.contact.findUniqueOrThrow({
          where: { id: contactId },
        });
        assert.equal(afterClick.marketingOptIn, false);
        assert.ok(afterClick.unsubscribedAt !== null);
      });
    }

    await record('Zero uncaught JS exceptions, zero console errors, and zero HTTP 5xx responses across all browser journeys', async () => {
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      assert.deepEqual(server5xx, []);
    });
  } finally {
    if (seededCleanup) await seededCleanup();
    cdp?.close();
    chrome.kill('SIGKILL');
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore Windows locked temp cleanup
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\nBrowser E2E Summary: ${results.length - failed.length}/${results.length} passed.\n`,
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal E2E runner error:', err);
  process.exit(1);
});
