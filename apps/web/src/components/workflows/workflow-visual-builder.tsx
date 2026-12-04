'use client';

import { useRef, useState } from 'react';
import {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_CONDITION_OPERATORS,
  WORKFLOW_EDGE_BRANCHES,
} from '@salesflow/contracts';
import { PERMISSION_KEYS, WORKFLOW_EVENT_KEYS } from '@salesflow/shared';
import {
  Clock,
  FlaskConical,
  GitBranch,
  Link2,
  Play,
  Plus,
  Power,
  PowerOff,
  Save,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiRequest, TenantMemberRecord } from '@/lib/crm-client';
import {
  NotificationTemplateRecord,
  WebhookEndpointRecord,
  WorkflowDefinitionRecord,
  WorkflowExecutionRecord,
} from '@/lib/workflows-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  members: TenantMemberRecord[];
  workflows: WorkflowDefinitionRecord[];
  templates: NotificationTemplateRecord[];
  webhooks: WebhookEndpointRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

const NODE_STYLE: Record<WorkflowNode['type'], string> = {
  TRIGGER: 'border-emerald-500 bg-emerald-50/90 text-emerald-950',
  CONDITION: 'border-amber-500 bg-amber-50/90 text-amber-950',
  DELAY: 'border-indigo-500 bg-indigo-50/90 text-indigo-950',
  APPROVAL: 'border-rose-500 bg-rose-50/90 text-rose-950',
  ACTION: 'border-teal-600 bg-white text-slate-900',
};

const NODE_W = 196;
const NODE_H = 74;

const SUPPORTED_EVENT_OPTIONS = Object.values(WORKFLOW_EVENT_KEYS);

const PRESET_GRAPHS: Array<{
  label: string;
  key: string;
  name: string;
  triggerType: 'EVENT' | 'SCHEDULED';
  eventName?: string;
  scheduleIntervalMinutes?: number;
  graph: WorkflowGraph;
}> = [
  {
    label: 'VIP Lead Approval & Assign',
    key: 'WF_LEAD_VIP_ASSIGN',
    name: 'VIP Lead Conditional Approval & Reassign',
    triggerType: 'EVENT',
    eventName: WORKFLOW_EVENT_KEYS.LEAD_CREATED,
    graph: {
      nodes: [
        { id: 't1', type: 'TRIGGER', label: 'Lead Created', position: { x: 30, y: 120 }, config: {} },
        {
          id: 'c1',
          type: 'CONDITION',
          label: 'Expected >= 10,000?',
          position: { x: 270, y: 120 },
          config: { field: 'payload.expectedValue', operator: 'gte', value: 10000 },
        },
        {
          id: 'app1',
          type: 'APPROVAL',
          label: 'Manager Approval',
          position: { x: 520, y: 40 },
          requiredPermission: PERMISSION_KEYS.CRM_LEAD_ASSIGN,
          config: {},
        },
        {
          id: 'a1',
          type: 'ACTION',
          label: 'Notify Standard Lead',
          position: { x: 520, y: 210 },
          actionType: 'SEND_NOTIFICATION',
          config: { title: 'New Standard Lead: {{payload.fullName}}', message: 'Lead {{payload.code}}' },
        },
        {
          id: 'a2',
          type: 'ACTION',
          label: 'Assign VIP Owner',
          position: { x: 770, y: 40 },
          actionType: 'ASSIGN_LEAD_OWNER',
          isSensitive: true,
          requireApproval: true,
          requiredPermission: PERMISSION_KEYS.CRM_LEAD_ASSIGN,
          config: { leadId: '{{payload.leadId}}', ownerUserId: '' },
        },
      ],
      edges: [
        { id: 'e1', sourceNodeId: 't1', targetNodeId: 'c1', branch: 'NEXT' },
        { id: 'e2', sourceNodeId: 'c1', targetNodeId: 'app1', branch: 'TRUE' },
        { id: 'e3', sourceNodeId: 'c1', targetNodeId: 'a1', branch: 'FALSE' },
        { id: 'e4', sourceNodeId: 'app1', targetNodeId: 'a2', branch: 'APPROVED' },
      ],
    },
  },
  {
    label: 'Order Delay -> Email & Hook',
    key: 'WF_ORDER_CONFIRM_HOOK',
    name: 'Order Confirmed Delayed Email & Webhook',
    triggerType: 'EVENT',
    eventName: WORKFLOW_EVENT_KEYS.ORDER_CONFIRMED,
    graph: {
      nodes: [
        { id: 't1', type: 'TRIGGER', label: 'Order Confirmed', position: { x: 30, y: 120 }, config: {} },
        {
          id: 'd1',
          type: 'DELAY',
          label: 'Wait 5s Followup',
          position: { x: 270, y: 120 },
          config: { delaySeconds: 5 },
        },
        {
          id: 'a1',
          type: 'ACTION',
          label: 'Email Customer',
          position: { x: 520, y: 120 },
          actionType: 'SEND_EMAIL',
          config: { to: '{{payload.email}}', subject: 'Order Confirmed', body: 'Order {{payload.orderNumber}} is confirmed.' },
        },
      ],
      edges: [
        { id: 'e1', sourceNodeId: 't1', targetNodeId: 'd1', branch: 'NEXT' },
        { id: 'e2', sourceNodeId: 'd1', targetNodeId: 'a1', branch: 'NEXT' },
      ],
    },
  },
  {
    label: 'Overdue Task / Low Stock Alert',
    key: 'WF_SLA_STOCK_ALERT',
    name: 'Low Stock & Overdue Task Escalation',
    triggerType: 'EVENT',
    eventName: WORKFLOW_EVENT_KEYS.STOCK_LOW,
    graph: {
      nodes: [
        { id: 't1', type: 'TRIGGER', label: 'Low Stock Trigger', position: { x: 30, y: 120 }, config: {} },
        {
          id: 'a1',
          type: 'ACTION',
          label: 'Create Procurement Task',
          position: { x: 280, y: 120 },
          actionType: 'CREATE_CRM_TASK',
          config: { title: 'Restock SKU: {{payload.sku}}', dueOffsetHours: 12 },
        },
      ],
      edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'a1', branch: 'NEXT' }],
    },
  },
];

export function WorkflowVisualBuilder({
  accessToken,
  tenantId,
  companyId,
  members,
  workflows,
  templates,
  webhooks,
  onRefresh,
  onNotify,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wfKey, setWfKey] = useState(PRESET_GRAPHS[0]!.key);
  const [wfName, setWfName] = useState(PRESET_GRAPHS[0]!.name);
  const [triggerType, setTriggerType] = useState<'EVENT' | 'SCHEDULED' | 'MANUAL'>('EVENT');
  const [eventName, setEventName] = useState<string>(WORKFLOW_EVENT_KEYS.LEAD_CREATED);
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState('60');
  const [scheduleCron, setScheduleCron] = useState('');
  const [testModeEnabled, setTestModeEnabled] = useState(false);
  const [graph, setGraph] = useState<WorkflowGraph>(() => structuredClone(PRESET_GRAPHS[0]!.graph));
  const [selectedNodeId, setSelectedNodeId] = useState<string>('t1');
  const [newEdgeBranch, setNewEdgeBranch] =
    useState<(typeof WORKFLOW_EDGE_BRANCHES)[number]>('NEXT');
  const [newEdgeTarget, setNewEdgeTarget] = useState<string>('');
  const [busy, setBusy] = useState(false);

  // Test mode runner
  const [samplePayloadJson, setSamplePayloadJson] = useState(
    '{\n  "leadId": "00000000-0000-0000-0000-000000000001",\n  "code": "LD-9001",\n  "fullName": "Enterprise Lead",\n  "email": "lead@example.com",\n  "phone": "+15550192837",\n  "expectedValue": 18000\n}',
  );
  const [lastTestRun, setLastTestRun] = useState<WorkflowExecutionRecord | null>(null);

  const dragRef = useRef<{ nodeId: string; startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  const selectedWorkflow = workflows.find((w) => w.id === editingId) ?? null;
  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? graph.nodes[0]!;

  function loadWorkflowIntoBuilder(wf: WorkflowDefinitionRecord) {
    setEditingId(wf.id);
    setWfKey(wf.key);
    setWfName(wf.name);
    setTriggerType(wf.triggerType);
    setEventName(wf.eventName ?? WORKFLOW_EVENT_KEYS.LEAD_CREATED);
    setScheduleIntervalMinutes(wf.scheduleIntervalMinutes ? String(wf.scheduleIntervalMinutes) : '60');
    setScheduleCron(wf.scheduleCron ?? '');
    setTestModeEnabled(wf.testModeEnabled);
    setGraph(structuredClone(wf.graphDefinition));
    setSelectedNodeId(wf.graphDefinition.nodes[0]?.id ?? 't1');
    setLastTestRun(null);
  }

  function applyPreset(idx: number) {
    const p = PRESET_GRAPHS[idx]!;
    setEditingId(null);
    setWfKey(`${p.key}_${workflows.length + 1}`);
    setWfName(p.name);
    setTriggerType(p.triggerType);
    setEventName(p.eventName ?? WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED);
    setScheduleIntervalMinutes(p.scheduleIntervalMinutes ? String(p.scheduleIntervalMinutes) : '60');
    setGraph(structuredClone(p.graph));
    setSelectedNodeId(p.graph.nodes[0]?.id ?? 't1');
    setLastTestRun(null);
  }

  function addNode(type: WorkflowNode['type']) {
    const id = `${type.toLowerCase().slice(0, 3)}_${Date.now().toString(36).slice(-4)}`;
    const maxX = graph.nodes.reduce((m, n) => Math.max(m, n.position.x), 40);
    const node: WorkflowNode = {
      id,
      type,
      label:
        type === 'CONDITION'
          ? 'Rule Condition'
          : type === 'DELAY'
            ? 'Delay Step'
            : type === 'APPROVAL'
              ? 'Approval Gate'
              : type === 'ACTION'
                ? 'Execute Action'
                : 'Event Trigger',
      position: { x: Math.min(780, maxX + 220), y: 120 },
      actionType: type === 'ACTION' ? 'SEND_NOTIFICATION' : undefined,
      requiredPermission:
        type === 'APPROVAL' ? PERMISSION_KEYS.WORKFLOW_APPROVE : undefined,
      config:
        type === 'CONDITION'
          ? { field: 'payload.expectedValue', operator: 'gte', value: 1000 }
          : type === 'DELAY'
            ? { delaySeconds: 30 }
            : type === 'ACTION'
              ? { title: 'Workflow Alert', message: 'Triggered for {{event.name}}' }
              : {},
    };

    const nextEdges = [...graph.edges];
    if (selectedNode && selectedNode.id !== id) {
      nextEdges.push({
        id: `e_${id}`,
        sourceNodeId: selectedNode.id,
        targetNodeId: id,
        branch: selectedNode.type === 'CONDITION' ? 'TRUE' : selectedNode.type === 'APPROVAL' ? 'APPROVED' : 'NEXT',
      });
    }
    setGraph({ nodes: [...graph.nodes, node], edges: nextEdges });
    setSelectedNodeId(id);
  }

  function updateSelectedNode(patch: Partial<WorkflowNode>) {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n)),
    }));
  }

  function updateSelectedConfig(patch: Record<string, unknown>) {
    updateSelectedNode({ config: { ...(selectedNode.config ?? {}), ...patch } });
  }

  function removeSelectedNode() {
    if (selectedNode.type === 'TRIGGER') {
      onNotify('TRIGGER node cannot be deleted from workflow graph.', 'err');
      return;
    }
    const nextNodes = graph.nodes.filter((n) => n.id !== selectedNode.id);
    const nextEdges = graph.edges.filter(
      (e) => e.sourceNodeId !== selectedNode.id && e.targetNodeId !== selectedNode.id,
    );
    setGraph({ nodes: nextNodes, edges: nextEdges });
    setSelectedNodeId(nextNodes[0]?.id ?? '');
  }

  function addEdgeFromSelected() {
    if (!newEdgeTarget || newEdgeTarget === selectedNode.id) return;
    const edge: WorkflowEdge = {
      id: `edge_${Date.now().toString(36).slice(-4)}`,
      sourceNodeId: selectedNode.id,
      targetNodeId: newEdgeTarget,
      branch: newEdgeBranch,
    };
    setGraph((prev) => ({ ...prev, edges: [...prev.edges, edge] }));
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const { nodeId, startX, startY, origX, origY } = dragRef.current;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              position: {
                x: Math.max(10, Math.min(820, Math.round(origX + dx))),
                y: Math.max(10, Math.min(340, Math.round(origY + dy))),
              },
            }
          : n,
      ),
    }));
  }

  async function handleSaveWorkflow(activateNow = false) {
    setBusy(true);
    try {
      if (editingId) {
        await apiRequest(accessToken, `/tenants/${tenantId}/workflows/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: wfName,
            triggerType,
            eventName: triggerType === 'EVENT' ? eventName : undefined,
            scheduleCron: triggerType === 'SCHEDULED' && scheduleCron ? scheduleCron : undefined,
            scheduleIntervalMinutes:
              triggerType === 'SCHEDULED' && !scheduleCron
                ? Number(scheduleIntervalMinutes || 60)
                : undefined,
            testModeEnabled,
            graphDefinition: graph,
          }),
        });
        onNotify(`Workflow '${wfName}' updated.`);
      } else {
        const created = await apiRequest<WorkflowDefinitionRecord>(
          accessToken,
          `/tenants/${tenantId}/workflows`,
          {
            method: 'POST',
            body: JSON.stringify({
              companyId: companyId || undefined,
              key: wfKey,
              name: wfName,
              triggerType,
              eventName: triggerType === 'EVENT' ? eventName : undefined,
              scheduleCron: triggerType === 'SCHEDULED' && scheduleCron ? scheduleCron : undefined,
              scheduleIntervalMinutes:
                triggerType === 'SCHEDULED' && !scheduleCron
                  ? Number(scheduleIntervalMinutes || 60)
                  : undefined,
              testModeEnabled,
              activateNow,
              graphDefinition: graph,
            }),
          },
        );
        setEditingId(created.id);
        onNotify(`Workflow '${wfName}' saved (${created.status}).`);
      }
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save workflow', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(wf: WorkflowDefinitionRecord) {
    setBusy(true);
    try {
      const action = wf.status === 'ACTIVE' ? 'disable' : 'enable';
      await apiRequest(accessToken, `/tenants/${tenantId}/workflows/${wf.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify(`Workflow '${wf.name}' ${action}d.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status toggle failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleRunTest(simulateOnly: boolean) {
    if (!editingId) {
      onNotify('Save the workflow first before running Test Mode.', 'err');
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(samplePayloadJson) as Record<string, unknown>;
    } catch {
      onNotify('Sample JSON payload is invalid.', 'err');
      return;
    }

    setBusy(true);
    try {
      const run = await apiRequest<WorkflowExecutionRecord>(
        accessToken,
        `/tenants/${tenantId}/workflows/${editingId}/test`,
        {
          method: 'POST',
          body: JSON.stringify({ simulateOnly, companyId: companyId || undefined, payload }),
        },
      );
      setLastTestRun(run);
      onNotify(`Test run completed (${run.status}).`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Test run failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Saved Workflows Strip & Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-700">Saved Workflows ({workflows.length}):</span>
          {workflows.map((wf) => (
            <div
              key={wf.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
                editingId === wf.id
                  ? 'border-teal-600 bg-teal-50 text-teal-950'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <button
                type="button"
                onClick={() => loadWorkflowIntoBuilder(wf)}
                className="font-medium hover:underline"
              >
                {wf.name}
              </button>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  wf.status === 'ACTIVE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : wf.status === 'DISABLED'
                      ? 'bg-slate-200 text-slate-600'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {wf.status}
              </span>
              <button
                type="button"
                title={wf.status === 'ACTIVE' ? 'Disable workflow' : 'Enable workflow'}
                onClick={() => toggleStatus(wf)}
                className="text-slate-500 hover:text-slate-900"
              >
                {wf.status === 'ACTIVE' ? (
                  <PowerOff className="h-3.5 w-3.5 text-rose-600" />
                ) : (
                  <Power className="h-3.5 w-3.5 text-emerald-700" />
                )}
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-500">Blueprints:</span>
          {PRESET_GRAPHS.map((p, idx) => (
            <button
              key={p.key}
              type="button"
              onClick={() => applyPreset(idx)}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-50"
            >
              + {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Metadata & Governance Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
        <div className="grid flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="text-[11px] text-slate-500">Workflow Key</span>
            <input
              disabled={Boolean(editingId)}
              value={wfKey}
              onChange={(e) => setWfKey(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase disabled:bg-slate-100"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-500">Name</span>
            <input
              value={wfName}
              onChange={(e) => setWfName(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-500">Trigger Mode</span>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as 'EVENT' | 'SCHEDULED' | 'MANUAL')}
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="EVENT">Business Event</option>
              <option value="SCHEDULED">Scheduled (Cron / Interval)</option>
              <option value="MANUAL">Manual Run</option>
            </select>
          </label>
          {triggerType === 'EVENT' ? (
            <label className="block">
              <span className="text-[11px] text-slate-500">Trigger Event</span>
              <select
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
              >
                {SUPPORTED_EVENT_OPTIONS.map((ev) => (
                  <option key={ev} value={ev}>
                    {ev}
                  </option>
                ))}
              </select>
            </label>
          ) : triggerType === 'SCHEDULED' ? (
            <label className="block">
              <span className="text-[11px] text-slate-500">Interval (min) / Cron</span>
              <div className="mt-0.5 flex gap-1">
                <input
                  type="number"
                  min="1"
                  value={scheduleIntervalMinutes}
                  onChange={(e) => setScheduleIntervalMinutes(e.target.value)}
                  className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
                />
                <input
                  placeholder="*/15 * * * *"
                  value={scheduleCron}
                  onChange={(e) => setScheduleCron(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
                />
              </div>
            </label>
          ) : (
            <div />
          )}
          <label className="flex items-center gap-2 pt-4 text-slate-700">
            <input
              type="checkbox"
              checked={testModeEnabled}
              onChange={(e) => setTestModeEnabled(e.target.checked)}
            />
            <span>Run Incoming Events in Test Mode</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSaveWorkflow(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{editingId ? 'Save Changes' : 'Save Draft'}</span>
          </button>
          {!editingId && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSaveWorkflow(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Save &amp; Enable</span>
            </button>
          )}
          {selectedWorkflow && (
            <button
              type="button"
              disabled={busy}
              onClick={() => toggleStatus(selectedWorkflow)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-white ${
                selectedWorkflow.status === 'ACTIVE'
                  ? 'bg-rose-700 hover:bg-rose-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              {selectedWorkflow.status === 'ACTIVE' ? (
                <>
                  <PowerOff className="h-3.5 w-3.5" />
                  <span>Disable</span>
                </>
              ) : (
                <>
                  <Power className="h-3.5 w-3.5" />
                  <span>Enable</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Node Builder Canvas + Inspector Split */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Visual Graph Canvas */}
        <div className="lg:col-span-8 space-y-2 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 text-xs">
            <span className="font-semibold text-slate-900">
              Visual Node Canvas (Drag nodes to arrange · Click node to inspect)
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => addNode('CONDITION')}
                className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900"
              >
                <GitBranch className="h-3 w-3" />
                <span>+ Condition</span>
              </button>
              <button
                type="button"
                onClick={() => addNode('DELAY')}
                className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-900"
              >
                <Clock className="h-3 w-3" />
                <span>+ Delay</span>
              </button>
              <button
                type="button"
                onClick={() => addNode('APPROVAL')}
                className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-900"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>+ Approval Gate</span>
              </button>
              <button
                type="button"
                onClick={() => addNode('ACTION')}
                className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-900"
              >
                <Plus className="h-3 w-3" />
                <span>+ Action</span>
              </button>
            </div>
          </div>

          <div
            onPointerMove={handlePointerMove}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerLeave={() => {
              dragRef.current = null;
            }}
            className="relative h-[430px] w-full overflow-auto rounded-lg border border-slate-200 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:18px_18px]"
          >
            <div className="relative h-[410px] min-w-[1020px]">
              {/* SVG Edges */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full">
                <defs>
                  <marker
                    id="wf-arrow"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M 0 0 L 8 4 L 0 8 z" fill="#475569" />
                  </marker>
                </defs>
                {graph.edges.map((edge) => {
                  const src = graph.nodes.find((n) => n.id === edge.sourceNodeId);
                  const tgt = graph.nodes.find((n) => n.id === edge.targetNodeId);
                  if (!src || !tgt) return null;
                  const x1 = src.position.x + NODE_W;
                  const y1 = src.position.y + NODE_H / 2;
                  const x2 = tgt.position.x;
                  const y2 = tgt.position.y + NODE_H / 2;
                  const cx = (x1 + x2) / 2;
                  const strokeColor =
                    edge.branch === 'FALSE' || edge.branch === 'REJECTED' || edge.branch === 'ON_FAILURE'
                      ? '#e11d48'
                      : edge.branch === 'TRUE' || edge.branch === 'APPROVED'
                        ? '#059669'
                        : '#475569';
                  return (
                    <g key={edge.id}>
                      <path
                        d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth={2}
                        markerEnd="url(#wf-arrow)"
                      />
                      <text
                        x={cx}
                        y={(y1 + y2) / 2 - 6}
                        textAnchor="middle"
                        className="fill-slate-700 font-mono text-[10px] font-semibold"
                      >
                        {edge.branch}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Visual Nodes */}
              {graph.nodes.map((node) => {
                const isSelected = node.id === selectedNode.id;
                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      dragRef.current = {
                        nodeId: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: node.position.x,
                        origY: node.position.y,
                      };
                    }}
                    style={{
                      left: `${node.position.x}px`,
                      top: `${node.position.y}px`,
                      width: `${NODE_W}px`,
                      height: `${NODE_H}px`,
                    }}
                    className={`absolute cursor-grab select-none rounded-xl border-2 px-3 py-2 shadow-sm transition-shadow ${NODE_STYLE[node.type]} ${
                      isSelected ? 'ring-2 ring-slate-900 ring-offset-2' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-80">
                      <span className="inline-flex items-center gap-1">
                        {node.type === 'TRIGGER' && <Zap className="h-3 w-3" />}
                        {node.type === 'CONDITION' && <GitBranch className="h-3 w-3" />}
                        {node.type === 'DELAY' && <Clock className="h-3 w-3" />}
                        {node.type === 'APPROVAL' && <ShieldCheck className="h-3 w-3" />}
                        {node.type === 'ACTION' && <Play className="h-3 w-3" />}
                        <span>{node.type}</span>
                      </span>
                      {(node.isSensitive ||
                        node.actionType === 'ASSIGN_LEAD_OWNER' ||
                        node.actionType === 'CALL_WEBHOOK' ||
                        node.actionType === 'UPDATE_RECORD_STATUS') && (
                        <span className="rounded bg-rose-700 px-1 text-[9px] text-white">
                          GOV
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold">{node.label}</p>
                    <p className="truncate font-mono text-[10px] opacity-75">
                      {node.type === 'ACTION'
                        ? node.actionType
                        : node.type === 'TRIGGER'
                          ? triggerType === 'EVENT'
                            ? eventName
                            : triggerType
                          : node.type === 'DELAY'
                            ? `${Number(node.config?.delaySeconds ?? 0)}s wait`
                            : node.type === 'CONDITION'
                              ? `${String(node.config?.field ?? '')} ${String(node.config?.operator ?? 'eq')}`
                              : node.requiredPermission ?? 'workflow:approve'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Node & Edge Inspector */}
        <div className="lg:col-span-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <p className="font-semibold text-slate-900">Node Inspector · {selectedNode.type}</p>
              <p className="font-mono text-[10px] text-slate-500">ID: {selectedNode.id}</p>
            </div>
            {selectedNode.type !== 'TRIGGER' && (
              <button
                type="button"
                onClick={removeSelectedNode}
                className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete</span>
              </button>
            )}
          </div>

          <label className="block">
            <span className="text-[11px] text-slate-500">Node Label</span>
            <input
              value={selectedNode.label}
              onChange={(e) => updateSelectedNode({ label: e.target.value })}
              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>

          {selectedNode.type === 'CONDITION' && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
              <p className="font-semibold text-amber-900">Conditional Rule</p>
              <input
                placeholder="Field path (e.g. payload.expectedValue)"
                value={String(selectedNode.config?.field ?? '')}
                onChange={(e) => updateSelectedConfig({ field: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={String(selectedNode.config?.operator ?? 'eq')}
                  onChange={(e) => updateSelectedConfig({ operator: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                >
                  {WORKFLOW_CONDITION_OPERATORS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Expected value"
                  value={String(selectedNode.config?.value ?? '')}
                  onChange={(e) => updateSelectedConfig({ value: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                />
              </div>
            </div>
          )}

          {selectedNode.type === 'DELAY' && (
            <label className="block">
              <span className="text-[11px] text-slate-500">Delay Seconds</span>
              <input
                type="number"
                min="0"
                value={Number(selectedNode.config?.delaySeconds ?? 0)}
                onChange={(e) => updateSelectedConfig({ delaySeconds: Number(e.target.value) })}
                className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </label>
          )}

          {selectedNode.type === 'APPROVAL' && (
            <label className="block">
              <span className="text-[11px] text-slate-500">Required Permission For Approver</span>
              <input
                value={selectedNode.requiredPermission ?? PERMISSION_KEYS.WORKFLOW_APPROVE}
                onChange={(e) => updateSelectedNode({ requiredPermission: e.target.value })}
                className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </label>
          )}

          {selectedNode.type === 'ACTION' && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <label className="block">
                <span className="text-[11px] text-slate-500">Action Type</span>
                <select
                  value={selectedNode.actionType ?? 'SEND_NOTIFICATION'}
                  onChange={(e) =>
                    updateSelectedNode({
                      actionType: e.target.value as (typeof WORKFLOW_ACTION_TYPES)[number],
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                >
                  {WORKFLOW_ACTION_TYPES.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </label>

              {selectedNode.actionType === 'SEND_EMAIL' && (
                <>
                  <select
                    value={String(selectedNode.config?.templateId ?? '')}
                    onChange={(e) => updateSelectedConfig({ templateId: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    <option value="">Custom inline email (or pick Email template)</option>
                    {templates
                      .filter((t) => t.channel === 'EMAIL')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.key} · {t.name}
                        </option>
                      ))}
                  </select>
                  <input
                    placeholder="To ({{payload.email}})"
                    value={String(selectedNode.config?.to ?? '{{payload.email}}')}
                    onChange={(e) => updateSelectedConfig({ to: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  />
                  <input
                    placeholder="Subject"
                    value={String(selectedNode.config?.subject ?? '')}
                    onChange={(e) => updateSelectedConfig({ subject: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                  />
                  <textarea
                    rows={2}
                    placeholder="Email Body"
                    value={String(selectedNode.config?.body ?? '')}
                    onChange={(e) => updateSelectedConfig({ body: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  />
                </>
              )}

              {selectedNode.actionType === 'SEND_WHATSAPP_TEMPLATE' && (
                <>
                  <select
                    value={String(selectedNode.config?.templateId ?? '')}
                    onChange={(e) => updateSelectedConfig({ templateId: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                  >
                    <option value="">Select Approved WhatsApp Template...</option>
                    {templates
                      .filter((t) => t.channel === 'WHATSAPP')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.key} ({t.whatsappApprovalStatus})
                        </option>
                      ))}
                  </select>
                  <input
                    placeholder="Recipient phone ({{payload.phone}})"
                    value={String(selectedNode.config?.to ?? '{{payload.phone}}')}
                    onChange={(e) => updateSelectedConfig({ to: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                  />
                </>
              )}

              {selectedNode.actionType === 'CALL_WEBHOOK' && (
                <select
                  value={String(selectedNode.config?.webhookEndpointId ?? '')}
                  onChange={(e) => updateSelectedConfig({ webhookEndpointId: e.target.value })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="">Select Registered Webhook...</option>
                  {webhooks.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.key} · {w.url}
                    </option>
                  ))}
                </select>
              )}

              {selectedNode.actionType === 'ASSIGN_LEAD_OWNER' && (
                <select
                  value={String(selectedNode.config?.ownerUserId ?? '')}
                  onChange={(e) => updateSelectedConfig({ ownerUserId: e.target.value })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="">Select Target Lead Owner...</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.user.displayName} ({m.user.email})
                    </option>
                  ))}
                </select>
              )}

              {(selectedNode.actionType === 'SEND_NOTIFICATION' ||
                selectedNode.actionType === 'CREATE_CRM_TASK') && (
                <>
                  <input
                    placeholder="Title ({{payload.fullName}})"
                    value={String(selectedNode.config?.title ?? '')}
                    onChange={(e) => updateSelectedConfig({ title: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                  />
                  <input
                    placeholder="Message / Description"
                    value={String(selectedNode.config?.message ?? '')}
                    onChange={(e) => updateSelectedConfig({ message: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                  />
                </>
              )}

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <input
                  placeholder="Required perm"
                  value={selectedNode.requiredPermission ?? ''}
                  onChange={(e) => updateSelectedNode({ requiredPermission: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                />
                <input
                  type="number"
                  min="0"
                  max="10"
                  placeholder="Max retries"
                  value={selectedNode.maxRetries ?? 3}
                  onChange={(e) => updateSelectedNode({ maxRetries: Number(e.target.value) })}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-800">
                <input
                  type="checkbox"
                  checked={
                    selectedNode.requireApproval ??
                    (selectedNode.actionType === 'ASSIGN_LEAD_OWNER' ||
                      selectedNode.actionType === 'CALL_WEBHOOK' ||
                      selectedNode.actionType === 'UPDATE_RECORD_STATUS')
                  }
                  onChange={(e) =>
                    updateSelectedNode({
                      isSensitive: e.target.checked,
                      requireApproval: e.target.checked,
                    })
                  }
                />
                <span>Enforce Sensitive Governance Approval</span>
              </label>
            </div>
          )}

          {/* Outgoing Edges Editor */}
          <div className="space-y-1.5 border-t border-slate-100 pt-2">
            <p className="flex items-center gap-1 font-semibold text-slate-800">
              <Link2 className="h-3.5 w-3.5" />
              <span>Outgoing Connections</span>
            </p>
            <div className="flex gap-1">
              <select
                value={newEdgeBranch}
                onChange={(e) =>
                  setNewEdgeBranch(e.target.value as (typeof WORKFLOW_EDGE_BRANCHES)[number])
                }
                className="rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
              >
                {WORKFLOW_EDGE_BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={newEdgeTarget}
                onChange={(e) => setNewEdgeTarget(e.target.value)}
                className="flex-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
              >
                <option value="">Connect to node...</option>
                {graph.nodes
                  .filter((n) => n.id !== selectedNode.id)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label} ({n.type})
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={addEdgeFromSelected}
                className="rounded bg-slate-900 px-2 py-1 text-[11px] font-medium text-white"
              >
                Link
              </button>
            </div>

            <div className="space-y-1">
              {graph.edges
                .filter((e) => e.sourceNodeId === selectedNode.id)
                .map((e) => {
                  const tgt = graph.nodes.find((n) => n.id === e.targetNodeId);
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 text-[11px]"
                    >
                      <span>
                        <span className="font-mono font-semibold">{e.branch}</span> →{' '}
                        {tgt?.label ?? e.targetNodeId}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGraph((prev) => ({
                            ...prev,
                            edges: prev.edges.filter((x) => x.id !== e.id),
                          }))
                        }
                        className="text-rose-600 hover:underline"
                      >
                        Unlink
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      </div>

      {/* Test Mode Runner */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FlaskConical className="h-4 w-4 text-amber-600" />
            <span>Test Mode Sandbox Runner</span>
          </h4>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRunTest(true)}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
            >
              Run Dry-Run Simulation
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRunTest(false)}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
            >
              Run Controlled Live Test
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <textarea
            rows={4}
            value={samplePayloadJson}
            onChange={(e) => setSamplePayloadJson(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px]"
          />
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            {!lastTestRun ? (
              <p className="text-slate-500">
                Save workflow &amp; execute Test Mode to inspect live step trace, condition branch outcomes, approval pauses, and rendered messages.
              </p>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-semibold">
                  <span>Run {lastTestRun.executionNumber}</span>
                  <span className="font-mono text-teal-800">{lastTestRun.status}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {lastTestRun.steps.map((s) => (
                    <span
                      key={s.id}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px]"
                    >
                      {s.nodeId} ({s.nodeType}): {s.status}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
