import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import {
  AllowScopedCollection,
  CurrentAuthScope,
} from '../../../common/decorators/auth-scope.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequireModule } from '../../../common/decorators/require-module.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import {
  RequestWithContext,
  ResolvedAuthorizationScope,
} from '../../../common/decorators/tenant-context.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { extractRequestClientMeta } from '../../../common/utils/request-meta';
import {
  AccountQueryDto,
  AccountingScopeQueryDto,
  AllocatePaymentDto,
  BootstrapAccountingDto,
  CloseFiscalPeriodDto,
  ConfigureTaxAccountsDto,
  CreateAccountDto,
  CreateApBillDto,
  CreateArInvoiceDto,
  CreateBankAccountDto,
  CreateBankStatementDto,
  CreateCommissionDto,
  CreateExpenseDto,
  CreateFiscalYearDto,
  CreateJournalEntryDto,
  CreatePaymentDto,
  FinancialReportQueryDto,
  JournalQueryDto,
  MatchBankStatementLineDto,
  RejectJournalDto,
  ReverseJournalDto,
  UpdateAccountDto,
  UpsertExchangeRateDto,
  UpsertPostingRuleDto,
} from '../dto/accounting.dto';
import { AccountingJournalsService } from '../services/accounting-journals.service';
import { AccountingReportsService } from '../services/accounting-reports.service';
import { AccountingSetupService } from '../services/accounting-setup.service';
import { AccountingSubledgerService } from '../services/accounting-subledger.service';

@ApiTags('Accounting')
@ApiBearerAuth()
@UseGuards(ModuleEntitlementGuard)
@RequireModule(BUSINESS_MODULE_KEYS.ACCOUNTING)
@Controller({ path: 'tenants/:tenantId/accounting', version: '1' })
export class AccountingController {
  constructor(
    private readonly setupService: AccountingSetupService,
    private readonly journalsService: AccountingJournalsService,
    private readonly subledgerService: AccountingSubledgerService,
    private readonly reportsService: AccountingReportsService,
  ) {}

  // ===========================================================================
  // Bootstrap, Chart of Accounts, Taxes, FX Rates, Fiscal Periods & Rules
  // ===========================================================================

  @Post('bootstrap')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_MANAGE)
  @ApiOperation({ summary: 'Initialize standard Chart of Accounts, Fiscal Periods, Operating Bank, and Posting Rules' })
  @ApiParam({ name: 'tenantId', format: 'uuid' })
  bootstrap(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: BootstrapAccountingDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.bootstrap(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Get('accounts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_READ)
  @ApiOperation({ summary: 'List Chart of Accounts' })
  listAccounts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountQueryDto,
  ) {
    return this.setupService.listAccounts(tenantId, actor, scope, query);
  }

  @Post('accounts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_MANAGE)
  @ApiOperation({ summary: 'Create GL Account in Chart of Accounts' })
  createAccount(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateAccountDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.createAccount(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Patch('accounts/:accountId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_MANAGE)
  @ApiOperation({ summary: 'Update GL account status or posting allowance' })
  updateAccount(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpdateAccountDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.updateAccount(
      tenantId,
      accountId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Put('tax-rates/:taxRateId/accounts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_MANAGE)
  @ApiOperation({ summary: 'Map TaxRate to Output Tax Payable & Input Tax Recoverable GL accounts' })
  configureTaxAccounts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('taxRateId', ParseUUIDPipe) taxRateId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ConfigureTaxAccountsDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.configureTaxAccounts(
      tenantId,
      taxRateId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('exchange-rates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_READ)
  @ApiOperation({ summary: 'List multi-currency exchange rates' })
  listExchangeRates(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.setupService.listExchangeRates(tenantId, actor, scope, query);
  }

  @Put('exchange-rates')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_MANAGE)
  @ApiOperation({ summary: 'Upsert currency exchange rate' })
  upsertExchangeRate(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpsertExchangeRateDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.upsertExchangeRate(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('fiscal-periods')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PERIOD_READ)
  @ApiOperation({ summary: 'List fiscal periods' })
  listFiscalPeriods(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.setupService.listFiscalPeriods(tenantId, actor, scope, query);
  }

  @Post('fiscal-years')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE)
  @ApiOperation({ summary: 'Create Fiscal Year with 12 monthly Fiscal Periods' })
  createFiscalYear(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateFiscalYearDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.createFiscalYear(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('fiscal-periods/:periodId/close')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE)
  @ApiOperation({ summary: 'Close fiscal period and generate Closing Entry to Retained Earnings' })
  closeFiscalPeriod(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('periodId', ParseUUIDPipe) periodId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CloseFiscalPeriodDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.closeFiscalPeriod(
      tenantId,
      periodId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('fiscal-periods/:periodId/lock')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PERIOD_MANAGE)
  @ApiOperation({ summary: 'Permanently lock a closed fiscal period' })
  lockFiscalPeriod(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('periodId', ParseUUIDPipe) periodId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.lockFiscalPeriod(
      tenantId,
      periodId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Get('posting-rules')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_COA_READ)
  @ApiOperation({ summary: 'List automated double-entry posting rules' })
  listPostingRules(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.setupService.listPostingRules(tenantId, actor, scope, query);
  }

  @Put('posting-rules')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_RULES_MANAGE)
  @ApiOperation({ summary: 'Create or update an automated double-entry posting rule' })
  upsertPostingRule(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: UpsertPostingRuleDto,
    @Req() req: RequestWithContext,
  ) {
    return this.setupService.upsertPostingRule(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('events/:eventId/post')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_RULES_MANAGE)
  @ApiOperation({ summary: 'Process an Inventory or Procurement Domain Event through Posting Rules into GL' })
  postInventoryDomainEvent(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.postInventoryDomainEvent(
      tenantId,
      eventId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  // ===========================================================================
  // Journal Entries, Approvals, Posting & Reversals
  // ===========================================================================

  @Get('journals')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_READ)
  @ApiOperation({ summary: 'List journal entries with line items' })
  listJournals(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: JournalQueryDto,
  ) {
    return this.journalsService.listJournals(tenantId, actor, scope, query);
  }

  @Get('journals/:journalId')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_READ)
  @ApiOperation({ summary: 'Get single journal entry details' })
  getJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
  ) {
    return this.journalsService.getJournal(tenantId, journalId, actor, scope);
  }

  @Post('journals')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_CREATE)
  @ApiOperation({ summary: 'Create double-entry journal (draft, approval-pending, or immediate post)' })
  createJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateJournalEntryDto,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.createJournal(tenantId, actor, scope, dto, extractRequestClientMeta(req));
  }

  @Post('journals/:journalId/submit')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_CREATE)
  @ApiOperation({ summary: 'Submit draft journal entry for approval' })
  submitJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.submitJournal(
      tenantId,
      journalId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post('journals/:journalId/approve')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_APPROVE)
  @ApiOperation({ summary: 'Approve submitted journal entry' })
  approveJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.approveJournal(
      tenantId,
      journalId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post('journals/:journalId/reject')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_APPROVE)
  @ApiOperation({ summary: 'Reject submitted journal entry back to DRAFT' })
  rejectJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: RejectJournalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.rejectJournal(
      tenantId,
      journalId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('journals/:journalId/post')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_POST)
  @ApiOperation({ summary: 'Post approved/draft journal entry to General Ledger' })
  postJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.postJournal(
      tenantId,
      journalId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Post('journals/:journalId/reverse')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_JOURNAL_REVERSE)
  @ApiOperation({ summary: 'Post counter-balancing reversal journal for an immutable posted entry' })
  reverseJournal(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('journalId', ParseUUIDPipe) journalId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: ReverseJournalDto,
    @Req() req: RequestWithContext,
  ) {
    return this.journalsService.reverseJournal(
      tenantId,
      journalId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  // ===========================================================================
  // AR Invoices, AP Bills, Bank Accounts, Payments, Expenses, Commissions, Reconciliation
  // ===========================================================================

  @Get('ar-invoices')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AR_READ)
  @ApiOperation({ summary: 'List Accounts Receivable invoices, credit notes & customer refunds' })
  listArInvoices(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listArInvoices(tenantId, actor, scope, query);
  }

  @Post('ar-invoices')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AR_MANAGE)
  @ApiOperation({ summary: 'Create AR invoice / credit note / refund and post GL journal automatically' })
  createArInvoice(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateArInvoiceDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createArInvoice(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('ap-bills')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AP_READ)
  @ApiOperation({ summary: 'List Accounts Payable bills & vendor credit notes' })
  listApBills(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listApBills(tenantId, actor, scope, query);
  }

  @Post('ap-bills')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AP_MANAGE)
  @ApiOperation({ summary: 'Create AP bill / vendor credit note and post GL journal automatically' })
  createApBill(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateApBillDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createApBill(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('bank-accounts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_BANK_READ)
  @ApiOperation({ summary: 'List bank accounts with live GL book balances' })
  listBankAccounts(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listBankAccounts(tenantId, actor, scope, query);
  }

  @Post('bank-accounts')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_BANK_MANAGE)
  @ApiOperation({ summary: 'Create bank account linked to a GL bank/cash account' })
  createBankAccount(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateBankAccountDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createBankAccount(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('payments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PAYMENT_READ)
  @ApiOperation({ summary: 'List payment records and allocations' })
  listPayments(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listPayments(tenantId, actor, scope, query);
  }

  @Post('payments')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PAYMENT_MANAGE)
  @ApiOperation({ summary: 'Record inbound/outbound payment and optionally allocate with FX gain/loss' })
  createPayment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreatePaymentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createPayment(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('payments/:paymentId/allocate')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_PAYMENT_MANAGE)
  @ApiOperation({ summary: 'Allocate unallocated payment balance against AR invoices or AP bills' })
  allocatePayment(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: AllocatePaymentDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.allocatePayment(
      tenantId,
      paymentId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('expenses')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_EXPENSE_READ)
  @ApiOperation({ summary: 'List expense claims' })
  listExpenses(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listExpenses(tenantId, actor, scope, query);
  }

  @Post('expenses')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_EXPENSE_CREATE)
  @ApiOperation({ summary: 'Submit expense claim for approval' })
  createExpense(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateExpenseDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createExpense(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('expenses/:expenseId/approve-post')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_EXPENSE_APPROVE)
  @ApiOperation({ summary: 'Approve expense claim and post to GL / AP' })
  approveAndPostExpense(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.approveAndPostExpense(
      tenantId,
      expenseId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  @Get('commissions')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AP_READ)
  @ApiOperation({ summary: 'List salesperson commission accruals and payouts' })
  listCommissions(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listCommissions(tenantId, actor, scope, query);
  }

  @Post('commissions')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AP_MANAGE)
  @ApiOperation({ summary: 'Accrue (and optionally pay out) salesperson commission via GL posting rules' })
  recordCommission(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateCommissionDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.recordCommission(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Get('bank-statements')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_BANK_READ)
  @ApiOperation({ summary: 'List imported bank statements & reconciliation lines' })
  listBankStatements(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.subledgerService.listBankStatements(tenantId, actor, scope, query);
  }

  @Post('bank-statements')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE)
  @ApiOperation({ summary: 'Create/import bank statement for reconciliation' })
  createBankStatement(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: CreateBankStatementDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.createBankStatement(
      tenantId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bank-statements/:statementId/match')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE)
  @ApiOperation({ summary: 'Match bank statement line to payment/journal line or post bank adjustment' })
  matchStatementLine(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Body() dto: MatchBankStatementLineDto,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.matchBankStatementLine(
      tenantId,
      statementId,
      actor,
      scope,
      dto,
      extractRequestClientMeta(req),
    );
  }

  @Post('bank-statements/:statementId/complete')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_RECONCILE_MANAGE)
  @ApiOperation({ summary: 'Finalize bank reconciliation once all statement lines match or adjust' })
  completeBankReconciliation(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Req() req: RequestWithContext,
  ) {
    return this.subledgerService.completeBankReconciliation(
      tenantId,
      statementId,
      actor,
      scope,
      extractRequestClientMeta(req),
    );
  }

  // ===========================================================================
  // Financial Reports & Audit Logs (Computed strictly from Posted Ledger)
  // ===========================================================================

  @Get('reports/general-ledger')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'General Ledger running statement from posted entries' })
  getGeneralLedger(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getGeneralLedger(tenantId, actor, scope, query);
  }

  @Get('reports/trial-balance')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'Trial Balance derived directly from General Ledger' })
  getTrialBalance(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getTrialBalance(tenantId, actor, scope, query);
  }

  @Get('reports/profit-and-loss')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'Profit and Loss (Income Statement) computed from posted ledger' })
  getProfitAndLoss(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getProfitAndLoss(tenantId, actor, scope, query);
  }

  @Get('reports/balance-sheet')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'Balance Sheet computed from posted ledger (Assets = Liabilities + Equity)' })
  getBalanceSheet(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getBalanceSheet(tenantId, actor, scope, query);
  }

  @Get('reports/cash-flow')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'Cash Flow Statement (Operating, Investing, Financing) from posted ledger' })
  getCashFlowStatement(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getCashFlowStatement(tenantId, actor, scope, query);
  }

  @Get('reports/aging')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_REPORTS_READ)
  @ApiOperation({ summary: 'Accounts Receivable & Accounts Payable aging buckets' })
  getAgingReport(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: FinancialReportQueryDto,
  ) {
    return this.reportsService.getAgingReport(tenantId, actor, scope, query);
  }

  @Get('audit-logs')
  @AllowScopedCollection()
  @RequirePermissions(PERMISSION_KEYS.ACCOUNTING_AUDIT_READ)
  @ApiOperation({ summary: 'List immutable financial audit logs' })
  listFinancialAuditLogs(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentAuthScope() scope: ResolvedAuthorizationScope,
    @Query() query: AccountingScopeQueryDto,
  ) {
    return this.setupService.listFinancialAuditLogs(tenantId, actor, scope, query);
  }
}
