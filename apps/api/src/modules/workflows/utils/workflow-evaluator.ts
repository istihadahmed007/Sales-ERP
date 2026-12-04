import { BadRequestException } from '@nestjs/common';
import {
  ConditionGroupInput,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
} from '@salesflow/contracts';
import { PERMISSION_KEYS } from '@salesflow/shared';

export const SENSITIVE_WORKFLOW_ACTION_DEFAULTS: Record<
  string,
  { isSensitive: boolean; defaultPermission: string }
> = {
  SEND_NOTIFICATION: {
    isSensitive: false,
    defaultPermission: PERMISSION_KEYS.NOTIFICATION_MANAGE,
  },
  CREATE_CRM_TASK: {
    isSensitive: false,
    defaultPermission: PERMISSION_KEYS.CRM_TASK_CREATE,
  },
  SEND_EMAIL: {
    isSensitive: false,
    defaultPermission: PERMISSION_KEYS.WORKFLOW_EXECUTE,
  },
  SEND_WHATSAPP_TEMPLATE: {
    isSensitive: false,
    defaultPermission: PERMISSION_KEYS.WORKFLOW_EXECUTE,
  },
  CALL_WEBHOOK: {
    isSensitive: true,
    defaultPermission: PERMISSION_KEYS.WEBHOOK_MANAGE,
  },
  ASSIGN_LEAD_OWNER: {
    isSensitive: true,
    defaultPermission: PERMISSION_KEYS.CRM_LEAD_ASSIGN,
  },
  UPDATE_RECORD_STATUS: {
    isSensitive: true,
    defaultPermission: PERMISSION_KEYS.WORKFLOW_EXECUTE,
  },
  EMIT_DOMAIN_EVENT: {
    isSensitive: false,
    defaultPermission: PERMISSION_KEYS.WORKFLOW_EXECUTE,
  },
};

export function isSensitiveActionNode(node: WorkflowNode): boolean {
  if (node.type !== 'ACTION') return false;
  if (node.isSensitive === true) return true;
  if (node.isSensitive === false) {
    // Hard-sensitive mutations cannot opt out of governance via client flags.
    if (node.actionType === 'ASSIGN_LEAD_OWNER' || node.actionType === 'UPDATE_RECORD_STATUS') {
      return true;
    }
    return false;
  }
  return Boolean(node.actionType && SENSITIVE_WORKFLOW_ACTION_DEFAULTS[node.actionType]?.isSensitive);
}

export function resolveRequiredPermissionForNode(node: WorkflowNode): string {
  if (node.requiredPermission && node.requiredPermission.trim().length > 0) {
    return node.requiredPermission.trim();
  }
  if (node.actionType && SENSITIVE_WORKFLOW_ACTION_DEFAULTS[node.actionType]) {
    return SENSITIVE_WORKFLOW_ACTION_DEFAULTS[node.actionType]!.defaultPermission;
  }
  return PERMISSION_KEYS.WORKFLOW_EXECUTE;
}

export function getNestedValue(source: unknown, dotPath: string): unknown {
  if (!dotPath || source === null || source === undefined) return undefined;
  const segments = dotPath.split('.').map((s) => s.trim()).filter(Boolean);
  let cursor: unknown = source;
  for (const key of segments) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

export interface ConditionEvaluationDetail {
  passed: boolean;
  trace: Array<{
    field?: string;
    operator?: string;
    actual?: unknown;
    expected?: unknown;
    passed: boolean;
  }>;
}

function isRuleGroup(
  item: ConditionGroupInput | { field: string; operator: string; value?: unknown },
): item is ConditionGroupInput {
  return 'rules' in item && Array.isArray(item.rules);
}

function evaluateLeaf(
  rule: { field: string; operator: string; value?: unknown },
  context: Record<string, unknown>,
): { actual: unknown; passed: boolean } {
  const actual = getNestedValue(context, rule.field);
  const expected = rule.value;

  switch (rule.operator) {
    case 'exists':
      return { actual, passed: actual !== undefined && actual !== null };
    case 'is_empty':
      return {
        actual,
        passed:
          actual === undefined ||
          actual === null ||
          actual === '' ||
          (Array.isArray(actual) && actual.length === 0),
      };
    case 'eq':
      if (typeof actual === 'number' || typeof expected === 'number') {
        return { actual, passed: Number(actual) === Number(expected) };
      }
      return {
        actual,
        passed: String(actual ?? '') === String(expected ?? ''),
      };
    case 'neq':
      if (typeof actual === 'number' || typeof expected === 'number') {
        return { actual, passed: Number(actual) !== Number(expected) };
      }
      return {
        actual,
        passed: String(actual ?? '') !== String(expected ?? ''),
      };
    case 'gt':
      return { actual, passed: Number(actual) > Number(expected) };
    case 'gte':
      return { actual, passed: Number(actual) >= Number(expected) };
    case 'lt':
      return { actual, passed: Number(actual) < Number(expected) };
    case 'lte':
      return { actual, passed: Number(actual) <= Number(expected) };
    case 'contains':
      if (Array.isArray(actual)) {
        return { actual, passed: actual.includes(expected) };
      }
      return {
        actual,
        passed: String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase()),
      };
    case 'not_contains':
      if (Array.isArray(actual)) {
        return { actual, passed: !actual.includes(expected) };
      }
      return {
        actual,
        passed: !String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase()),
      };
    case 'in': {
      const list = Array.isArray(expected)
        ? expected.map((v) => String(v))
        : String(expected ?? '')
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
      return { actual, passed: list.includes(String(actual ?? '')) };
    }
    case 'regex': {
      const pattern = String(expected ?? '');
      if (pattern.length > 120) return { actual, passed: false };
      try {
        const re = new RegExp(pattern, 'i');
        return { actual, passed: re.test(String(actual ?? '').slice(0, 1000)) };
      } catch {
        return { actual, passed: false };
      }
    }
    default:
      return { actual, passed: false };
  }
}

export function evaluateConditionConfig(
  config: Record<string, unknown>,
  context: Record<string, unknown>,
): ConditionEvaluationDetail {
  const group: ConditionGroupInput =
    config.conditionGroup && typeof config.conditionGroup === 'object'
      ? (config.conditionGroup as ConditionGroupInput)
      : config.field
        ? {
            match: 'ALL',
            rules: [
              {
                field: String(config.field),
                operator: String(config.operator ?? 'eq') as ConditionGroupInput['rules'][number] extends infer R
                  ? R extends { operator: infer O }
                    ? O
                    : never
                  : never,
                value: config.value,
              },
            ],
          }
        : { match: 'ALL', rules: [] };

  const trace: ConditionEvaluationDetail['trace'] = [];

  const evalGroup = (g: ConditionGroupInput): boolean => {
    if (!g.rules || g.rules.length === 0) return true;
    const results = g.rules.map((rule) => {
      if (isRuleGroup(rule)) {
        return evalGroup(rule);
      }
      const res = evaluateLeaf(rule, context);
      trace.push({
        field: rule.field,
        operator: rule.operator,
        actual: res.actual,
        expected: rule.value,
        passed: res.passed,
      });
      return res.passed;
    });
    return g.match === 'ANY' ? results.some(Boolean) : results.every(Boolean);
  };

  return {
    passed: evalGroup(group),
    trace,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderTemplateString(
  template: string | null | undefined,
  context: Record<string, unknown>,
  htmlEscape = false,
): string {
  if (!template) return '';
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, path: string) => {
    const val = getNestedValue(context, path);
    if (val === undefined || val === null) return '';
    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
    return htmlEscape ? escapeHtml(str) : str;
  });
}

function parseCronField(expr: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const part of expr.split(',')) {
    const trimmed = part.trim();
    if (trimmed === '*') {
      for (let i = min; i <= max; i++) values.add(i);
      continue;
    }
    const stepMatch = /^\*\/(\d+)$/.exec(trimmed);
    if (stepMatch) {
      const step = Math.max(1, Number(stepMatch[1]));
      for (let i = min; i <= max; i += step) values.add(i);
      continue;
    }
    const rangeMatch = /^(\d+)-(\d+)$/.exec(trimmed);
    if (rangeMatch) {
      const start = Math.max(min, Number(rangeMatch[1]));
      const end = Math.min(max, Number(rangeMatch[2]));
      for (let i = start; i <= end; i++) values.add(i);
      continue;
    }
    const num = Number(trimmed);
    if (Number.isInteger(num) && num >= min && num <= max) {
      values.add(num);
    }
  }
  return Array.from(values).sort((a, b) => a - b);
}

/**
 * Deterministic 5-field UTC cron calculator (`m h dom mon dow`) or interval helper.
 */
export function computeNextScheduledRun(
  fromDate: Date,
  cronExpr?: string | null,
  intervalMinutes?: number | null,
): Date {
  if (intervalMinutes && intervalMinutes > 0) {
    return new Date(fromDate.getTime() + intervalMinutes * 60_000);
  }

  if (!cronExpr || cronExpr.trim().length === 0) {
    return new Date(fromDate.getTime() + 60 * 60_000);
  }

  const parts = cronExpr.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new BadRequestException(
      `Invalid cron expression '${cronExpr}'. Expected 5 fields: 'min hour dom month dow'`,
    );
  }

  const mins = parseCronField(parts[0]!, 0, 59);
  const hours = parseCronField(parts[1]!, 0, 23);
  const doms = parseCronField(parts[2]!, 1, 31);
  const months = parseCronField(parts[3]!, 1, 12);
  const dows = parseCronField(parts[4]!, 0, 6);

  if (
    mins.length === 0 ||
    hours.length === 0 ||
    doms.length === 0 ||
    months.length === 0 ||
    dows.length === 0
  ) {
    throw new BadRequestException(`Cron expression '${cronExpr}' matched no valid UTC timestamps`);
  }

  const probe = new Date(fromDate.getTime() + 60_000);
  probe.setUTCSeconds(0, 0);

  // Search up to 31 days (44,640 minutes) forward cleanly
  for (let step = 0; step < 44_640; step++) {
    const m = probe.getUTCMinutes();
    const h = probe.getUTCHours();
    const dom = probe.getUTCDate();
    const mon = probe.getUTCMonth() + 1;
    const dow = probe.getUTCDay();
    if (
      mins.includes(m) &&
      hours.includes(h) &&
      doms.includes(dom) &&
      months.includes(mon) &&
      dows.includes(dow)
    ) {
      return probe;
    }
    probe.setUTCMinutes(probe.getUTCMinutes() + 1);
  }

  return new Date(fromDate.getTime() + 24 * 60 * 60_000);
}

/**
 * Validates workflow graph topology (single trigger, valid references, acyclic DAG) and governance rules.
 */
export function validateWorkflowGraph(graph: WorkflowGraph): void {
  const nodeMap = new Map<string, WorkflowNode>();
  for (const node of graph.nodes) {
    if (nodeMap.has(node.id)) {
      throw new BadRequestException(`Duplicate node ID '${node.id}' in workflow graph`);
    }
    nodeMap.set(node.id, node);
  }

  const triggers = graph.nodes.filter((n) => n.type === 'TRIGGER');
  if (triggers.length !== 1) {
    throw new BadRequestException('Workflow graph must contain exactly one TRIGGER node');
  }

  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const n of graph.nodes) {
    adjacency.set(n.id, []);
    inDegree.set(n.id, 0);
  }

  for (const edge of graph.edges) {
    if (!nodeMap.has(edge.sourceNodeId) || !nodeMap.has(edge.targetNodeId)) {
      throw new BadRequestException(
        `Edge '${edge.id}' references non-existent node (${edge.sourceNodeId} -> ${edge.targetNodeId})`,
      );
    }
    if (edge.sourceNodeId === edge.targetNodeId) {
      throw new BadRequestException(`Self-loop detected on node '${edge.sourceNodeId}'`);
    }
    adjacency.get(edge.sourceNodeId)!.push(edge.targetNodeId);
    inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
  }

  // Kahn's topological sort cycle detection
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  let visitedCount = 0;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visitedCount += 1;
    for (const next of adjacency.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }
  if (visitedCount !== graph.nodes.length) {
    throw new BadRequestException('Workflow graph contains a cycle and must be a DAG');
  }

  for (const node of graph.nodes) {
    if (node.type === 'ACTION') {
      if (!node.actionType) {
        throw new BadRequestException(`Action node '${node.label}' must define actionType`);
      }
      if (node.actionType === 'SEND_WHATSAPP_TEMPLATE') {
        const tplId = node.config?.templateId ?? node.config?.templateKey;
        if (!tplId || String(tplId).trim().length === 0) {
          throw new BadRequestException(
            `WhatsApp action node '${node.label}' must reference an approved NotificationTemplate`,
          );
        }
      }
      if (isSensitiveActionNode(node) && node.requireApproval === false) {
        throw new BadRequestException(
          `Sensitive action node '${node.label}' (${node.actionType}) cannot disable approval governance`,
        );
      }
    }
  }
}

export function edgeMatchesCondition(edge: WorkflowEdge, branchResult: string): boolean {
  return edge.branch === branchResult || (branchResult === 'APPROVED' && edge.branch === 'NEXT');
}
