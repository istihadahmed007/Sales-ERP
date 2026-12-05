import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyResourceError,
  evaluateTenantModuleEntitlement,
  getCollectionDisplayState,
  ResourceCollector,
} from './resource-loader.ts';

test('ResourceCollector distinguishes genuine empty results from API errors', async () => {
  const collector = new ResourceCollector();

  const genuineEmpty = await collector.load('quotations', 'Quotations', Promise.resolve([]), []);
  assert.deepEqual(genuineEmpty, []);
  assert.equal(getCollectionDisplayState(genuineEmpty.length, collector.getErrors(), 'quotations'), 'empty');

  const failingApiError = Object.assign(new Error('Permission missing: sales:read'), { status: 403 });
  const failedInvoices = await collector.load(
    'invoices',
    'Sales Invoices',
    Promise.reject(failingApiError),
    [],
  );
  assert.deepEqual(failedInvoices, []);
  assert.equal(
    getCollectionDisplayState(failedInvoices.length, collector.getErrors(), 'invoices'),
    'error',
  );
  assert.equal(collector.getErrors()[0]?.kind, 'forbidden');
  assert.equal(collector.getErrors()[0]?.status, 403);
});

test('classifyResourceError distinguishes 401 auth, 500 server, and network failures', () => {
  assert.equal(
    classifyResourceError('orders', 'Sales Orders', Object.assign(new Error('Unauthorized'), { status: 401 })).kind,
    'auth',
  );
  assert.equal(
    classifyResourceError('orders', 'Sales Orders', Object.assign(new Error('DB timeout'), { status: 503 })).kind,
    'server',
  );
  assert.equal(
    classifyResourceError('orders', 'Sales Orders', new TypeError('Failed to fetch')).kind,
    'network',
  );
});

test('evaluateTenantModuleEntitlement fails closed when module or company entitlement lookup errors', () => {
  const lookupErr = classifyResourceError('tenantModules', 'Business Modules', {
    status: 500,
    message: 'Internal Server Error',
  });

  const failedTenantCheck = evaluateTenantModuleEntitlement('SALES', {
    ok: false,
    error: lookupErr,
  });
  assert.equal(failedTenantCheck.known, false);
  assert.equal(failedTenantCheck.enabled, false);
  assert.equal(failedTenantCheck.error?.status, 500);

  const genuineDisabled = evaluateTenantModuleEntitlement('SALES', {
    ok: true,
    data: [],
  });
  assert.equal(genuineDisabled.known, true);
  assert.equal(genuineDisabled.enabled, false);
  assert.equal(genuineDisabled.error, null);

  const failedCompanyOverrideCheck = evaluateTenantModuleEntitlement(
    'RETAIL_POS',
    {
      ok: true,
      data: [{ status: 'ENABLED', module: { key: 'RETAIL_POS' } }],
    },
    {
      companyId: 'cmp-2',
      outcome: { ok: false, error: lookupErr },
    },
  );
  assert.equal(failedCompanyOverrideCheck.known, false);
  assert.equal(failedCompanyOverrideCheck.enabled, false);

  const siblingActivatedBlock = evaluateTenantModuleEntitlement(
    'RETAIL_POS',
    {
      ok: true,
      data: [{ status: 'ENABLED', module: { key: 'RETAIL_POS' } }],
    },
    {
      companyId: 'cmp-2',
      outcome: {
        ok: true,
        data: [{ companyId: 'cmp-1', isEnabled: true, module: { key: 'RETAIL_POS' } }],
      },
    },
  );
  assert.equal(siblingActivatedBlock.known, true);
  assert.equal(siblingActivatedBlock.enabled, false);
});
