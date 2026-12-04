import { BadRequestException } from '@nestjs/common';
import {
  computeNextScheduledRun,
  evaluateConditionConfig,
  renderTemplateString,
  validateWorkflowGraph,
} from './workflow-evaluator';

describe('workflow-evaluator', () => {
  it('evaluates nested ALL/ANY conditions against dot-path context', () => {
    const res = evaluateConditionConfig(
      {
        conditionGroup: {
          match: 'ALL',
          rules: [
            { field: 'payload.amount', operator: 'gte', value: 1000 },
            {
              match: 'ANY',
              rules: [
                { field: 'payload.country', operator: 'eq', value: 'US' },
                { field: 'payload.vipTier', operator: 'in', value: ['GOLD', 'PLATINUM'] },
              ],
            },
          ],
        },
      },
      { payload: { amount: 2500, country: 'CA', vipTier: 'PLATINUM' } },
    );
    expect(res.passed).toBe(true);
    expect(res.trace).toHaveLength(3);

    const fail = evaluateConditionConfig(
      { field: 'payload.amount', operator: 'gt', value: 5000 },
      { payload: { amount: 2500 } },
    );
    expect(fail.passed).toBe(false);
  });

  it('interpolates variables and escapes HTML safely', () => {
    const plain = renderTemplateString('Booking {{payload.code}} status={{payload.status}}', {
      payload: { code: 'BKG-10', status: 'CONFIRMED' },
    });
    expect(plain).toBe('Booking BKG-10 status=CONFIRMED');

    const escaped = renderTemplateString('<p>Hello {{payload.name}}</p>', {
      payload: { name: '<script>alert(1)</script>' },
    }, true);
    expect(escaped).toBe('<p>Hello &lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });

  it('computes deterministic UTC cron schedules and rejects cycles / governance opt-out', () => {
    const base = new Date('2026-11-30T10:07:00.000Z');
    const next = computeNextScheduledRun(base, '*/15 * * * *', null);
    expect(next.toISOString()).toBe('2026-11-30T10:15:00.000Z');

    expect(() =>
      validateWorkflowGraph({
        nodes: [
          { id: 't1', type: 'TRIGGER', label: 'Start', position: { x: 0, y: 0 }, config: {} },
          {
            id: 'a1',
            type: 'ACTION',
            label: 'Bad Loop',
            position: { x: 100, y: 0 },
            actionType: 'SEND_NOTIFICATION',
            config: {},
          },
          {
            id: 'a2',
            type: 'ACTION',
            label: 'Step 2',
            position: { x: 200, y: 0 },
            actionType: 'SEND_NOTIFICATION',
            config: {},
          },
        ],
        edges: [
          { id: 'e1', sourceNodeId: 't1', targetNodeId: 'a1', branch: 'NEXT' },
          { id: 'e2', sourceNodeId: 'a1', targetNodeId: 'a2', branch: 'NEXT' },
          { id: 'e3', sourceNodeId: 'a2', targetNodeId: 'a1', branch: 'NEXT' },
        ],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateWorkflowGraph({
        nodes: [
          { id: 't1', type: 'TRIGGER', label: 'Start', position: { x: 0, y: 0 }, config: {} },
          {
            id: 's1',
            type: 'ACTION',
            label: 'Reassign Lead',
            position: { x: 120, y: 0 },
            actionType: 'ASSIGN_LEAD_OWNER',
            requireApproval: false,
            config: {},
          },
        ],
        edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 's1', branch: 'NEXT' }],
      }),
    ).toThrow(BadRequestException);
  });
});
