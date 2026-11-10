// analyze_bpmn over real stdio, written black-box from docs/knowledge/spec/analyze_bpmn.md and
// analyze_common.md. Every expectation is derived by hand from the fixture text.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  callTool,
  closeAll,
  closeServer,
  collapse,
  edgeById,
  expectAbsent,
  expectCommonInvariants,
  expectEdgesExact,
  expectFailSafe,
  expectGroupsExact,
  expectNodesExact,
  expectOk,
  expectServerValidates,
  expectValidIr,
  haveSandboxExec,
  HOSTILE_RE,
  makeEnv,
  nodeById,
  parseErrorCodes,
  readIr,
  registerCommonTests,
  serverStderr,
  startServer,
  type EdgeTriple,
  type Env,
  type J,
} from '../helpers/m7a-gt-a.ts';

const NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

// =====================================================================================================
// Fixture 1: collab.bpmn (prefix `bpmn:`). Hand derivation. File scope = collab.bpmn.
//
// Participants: Pool_Sales -> process Proc_Sales, Pool_Ship -> Proc_Ship (groups), Pool_Bank has no process
//   (black box: participant node), Pool_Missing names a process that is not in the file (unresolved
//   participant node, undefined-process). Pool_Sales is also addressed by a message flow, so it gets a
//   participant node as well (besides its group).
// Lanes: Lane_Rep (name has &#10;) holds Start_1, Task_Quote and a nested Lane_Junior (Task_Quote): the
//   deepest lane wins. Lane_Mgr holds Gw_Approve. Lane_Ship holds Task_Pack, Task_Label.
// Sub-process Sub_Fulfil (group:sub) holds Sub_Start, Sub_Task, Sub_End.
// Flow nodes (23): startEvent 3 (Start_1, Sub_Start, Ship_Start), userTask 1, exclusiveGateway 1, serviceTask 1,
//   boundaryEvent 2, sendTask 1, subProcess 1, task 2 (Sub_Task, Task_Ship), endEvent 3 (Sub_End, End_1, Ship_End),
//   intermediateCatchEvent 1, callActivity 1, dataStoreReference 1, receiveTask 2 (Recv_Pay, Recv_Order),
//   parallelGateway 1, manualTask 1, scriptTask 1.
// Sequence flows (19): Sales 10 + 2 inside the sub-process, Ship 7. Message flows (5), attached edges (2).
// Unresolved: Ghost_Target (SF_Bad), NoSuch (MF_5), Gone_Task (Boundary_Bad) placeholders and edges, plus
//   the unresolved participant Pool_Missing: nodes 4, edges 3, byReason undefined-element 3, undefined-process 1 (a missing element counts once: its node, not also the edge to it).
// Entities: "&amp;" -> "&", "&#10;" -> newline (collapsed to a space in node labels), "&amp;lt;" -> "&lt;"
//   (single pass), "&#x41;&#66;" -> "AB".
// Never captured: the comment, documentation, the text annotation text, the script, the condition expression.
// Unsupported (process children): textAnnotation 1, association 1, group 1.
// =====================================================================================================
const COLLAB = `<?xml version="1.0" encoding="UTF-8"?>
<!-- COMMENTMARK_BPMN: a harmless comment -->
<bpmn:definitions xmlns:bpmn="${NS}" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Defs_1" targetNamespace="http://example.com/bpmn">
  <bpmn:collaboration id="Collab_1">
    <bpmn:participant id="Pool_Sales" name="Sales &amp; Marketing" processRef="Proc_Sales" />
    <bpmn:participant id="Pool_Ship" name="Shipping" processRef="Proc_Ship" />
    <bpmn:participant id="Pool_Bank" name="Bank (black box)" />
    <bpmn:participant id="Pool_Missing" name="Ghost pool" processRef="Proc_Nope" />
    <bpmn:messageFlow id="MF_1" name="order" sourceRef="Send_Order" targetRef="Recv_Order" />
    <bpmn:messageFlow id="MF_2" sourceRef="Task_Pay" targetRef="Pool_Bank" />
    <bpmn:messageFlow id="MF_3" sourceRef="Pool_Bank" targetRef="Recv_Pay" />
    <bpmn:messageFlow id="MF_4" sourceRef="Task_Ship" targetRef="Pool_Sales" />
    <bpmn:messageFlow id="MF_5" sourceRef="Task_Ship" targetRef="NoSuch" />
  </bpmn:collaboration>
  <bpmn:process id="Proc_Sales" name="Sales process" isExecutable="true">
    <bpmn:laneSet id="LS_1">
      <bpmn:lane id="Lane_Rep" name="Sales&#10;Rep">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Quote</bpmn:flowNodeRef>
        <bpmn:childLaneSet id="LS_child">
          <bpmn:lane id="Lane_Junior" name="Junior">
            <bpmn:flowNodeRef>Task_Quote</bpmn:flowNodeRef>
          </bpmn:lane>
        </bpmn:childLaneSet>
      </bpmn:lane>
      <bpmn:lane id="Lane_Mgr" name="Manager">
        <bpmn:flowNodeRef>Gw_Approve</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Order  received">
      <bpmn:outgoing>SF_1</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:userTask id="Task_Quote" name="Prepare &amp; send&#10;quote">
      <bpmn:documentation>DOCMARK_BPMN</bpmn:documentation>
      <bpmn:incoming>SF_1</bpmn:incoming>
    </bpmn:userTask>
    <bpmn:exclusiveGateway id="Gw_Approve" name="Approved?" default="SF_Reject" />
    <bpmn:serviceTask id="Task_Pay" name="Charge card">
      <bpmn:multiInstanceLoopCharacteristics />
    </bpmn:serviceTask>
    <bpmn:sendTask id="Send_Order" name="Send order" />
    <bpmn:receiveTask id="Recv_Pay" name="Payment confirmation" />
    <bpmn:boundaryEvent id="Boundary_Timer" attachedToRef="Task_Pay" cancelActivity="false">
      <bpmn:timerEventDefinition />
    </bpmn:boundaryEvent>
    <bpmn:boundaryEvent id="Boundary_Bad" attachedToRef="Gone_Task" cancelActivity="true">
      <bpmn:errorEventDefinition />
    </bpmn:boundaryEvent>
    <bpmn:subProcess id="Sub_Fulfil" name="Fulfil" triggeredByEvent="true">
      <bpmn:startEvent id="Sub_Start" />
      <bpmn:task id="Sub_Task" />
      <bpmn:endEvent id="Sub_End" />
      <bpmn:sequenceFlow id="SF_S1" sourceRef="Sub_Start" targetRef="Sub_Task" />
      <bpmn:sequenceFlow id="SF_S2" sourceRef="Sub_Task" targetRef="Sub_End" />
    </bpmn:subProcess>
    <bpmn:intermediateCatchEvent id="Catch_1" name="Wait &amp;lt;3 days">
      <bpmn:timerEventDefinition />
      <bpmn:messageEventDefinition />
    </bpmn:intermediateCatchEvent>
    <bpmn:callActivity id="Call_1" name="Call &#x41;&#66;" calledElement="Proc_Other" />
    <bpmn:endEvent id="End_1" name="Done">
      <bpmn:messageEventDefinition />
    </bpmn:endEvent>
    <bpmn:dataStoreReference id="DS_1" name="CRM" />
    <bpmn:textAnnotation id="TA_1">
      <bpmn:text>SECRETNOTE_BPMN</bpmn:text>
    </bpmn:textAnnotation>
    <bpmn:association id="As_1" sourceRef="Task_Quote" targetRef="TA_1" />
    <bpmn:group id="G_1" />
    <bpmn:sequenceFlow id="SF_1" sourceRef="Start_1" targetRef="Task_Quote" />
    <bpmn:sequenceFlow id="SF_2" name="quote ready" sourceRef="Task_Quote" targetRef="Gw_Approve" />
    <bpmn:sequenceFlow id="SF_Approve" name="yes" sourceRef="Gw_Approve" targetRef="Task_Pay">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression"><![CDATA[\${amount < 100 && EXPRMARK_BPMN}]]></bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="SF_Reject" name="no" sourceRef="Gw_Approve" targetRef="End_1" />
    <bpmn:sequenceFlow id="SF_3" sourceRef="Task_Pay" targetRef="Sub_Fulfil" />
    <bpmn:sequenceFlow id="SF_4" sourceRef="Sub_Fulfil" targetRef="Catch_1" />
    <bpmn:sequenceFlow id="SF_5" sourceRef="Catch_1" targetRef="Call_1" />
    <bpmn:sequenceFlow id="SF_6" sourceRef="Call_1" targetRef="End_1" />
    <bpmn:sequenceFlow id="SF_Timeout" sourceRef="Boundary_Timer" targetRef="Send_Order" />
    <bpmn:sequenceFlow id="SF_Bad" sourceRef="Task_Quote" targetRef="Ghost_Target" />
  </bpmn:process>
  <bpmn:process id="Proc_Ship" isExecutable="false">
    <bpmn:laneSet id="LS_2">
      <bpmn:lane id="Lane_Ship" name="Packers">
        <bpmn:flowNodeRef>Task_Pack</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Label</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Ship_Start" />
    <bpmn:receiveTask id="Recv_Order" name="Receive order" />
    <bpmn:parallelGateway id="Gw_Par" />
    <bpmn:manualTask id="Task_Pack" name="Pack" />
    <bpmn:scriptTask id="Task_Label" name="Print label">
      <bpmn:standardLoopCharacteristics />
      <bpmn:script>SECRETSCRIPT_BPMN</bpmn:script>
    </bpmn:scriptTask>
    <bpmn:task id="Task_Ship" name="Ship" />
    <bpmn:endEvent id="Ship_End" />
    <bpmn:sequenceFlow id="SF_P1" sourceRef="Ship_Start" targetRef="Recv_Order" />
    <bpmn:sequenceFlow id="SF_P2" sourceRef="Recv_Order" targetRef="Gw_Par" />
    <bpmn:sequenceFlow id="SF_P3" sourceRef="Gw_Par" targetRef="Task_Pack" />
    <bpmn:sequenceFlow id="SF_P4" sourceRef="Gw_Par" targetRef="Task_Label" />
    <bpmn:sequenceFlow id="SF_P5" sourceRef="Task_Pack" targetRef="Task_Ship" />
    <bpmn:sequenceFlow id="SF_P6" sourceRef="Task_Label" targetRef="Task_Ship" />
    <bpmn:sequenceFlow id="SF_P7" sourceRef="Task_Ship" targetRef="Ship_End" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collab_1">
      <bpmndi:BPMNShape id="S1_di" bpmnElement="Start_1"><dc:Bounds x="1" y="2" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="S2_di" bpmnElement="Task_Quote"><dc:Bounds x="50" y="2" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="S3_di" bpmnElement="Gw_Approve"><dc:Bounds x="200" y="2" width="50" height="50" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="E1_di" bpmnElement="SF_1"><di:waypoint x="37" y="20" /><di:waypoint x="50" y="20" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const F = 'collab.bpmn';
const id = (x: string) => `bpmn:${F}:${x}`;
const un = (x: string) => `unresolved:bpmn:${F}:${x}`;
const gp = (x: string) => `group:participant:${F}:${x}`;
const gl = (x: string) => `group:lane:${F}:${x}`;
const gs = (x: string) => `group:sub:${F}:${x}`;
const PS = gp('Pool_Sales');
const PSH = gp('Pool_Ship');

const COLLAB_NODES: Record<string, J> = {
  [id('Start_1')]: { kind: 'startEvent', label: 'Order received', group: gl('Lane_Rep') },
  [id('Task_Quote')]: { kind: 'userTask', label: 'Prepare & send quote', group: gl('Lane_Junior') },
  [id('Gw_Approve')]: { kind: 'exclusiveGateway', label: 'Approved?', group: gl('Lane_Mgr') },
  [id('Task_Pay')]: { kind: 'serviceTask', label: 'Charge card', group: PS },
  [id('Send_Order')]: { kind: 'sendTask', label: 'Send order', group: PS },
  [id('Recv_Pay')]: { kind: 'receiveTask', label: 'Payment confirmation', group: PS },
  [id('Boundary_Timer')]: { kind: 'boundaryEvent', label: 'Boundary_Timer', group: PS },
  [id('Boundary_Bad')]: { kind: 'boundaryEvent', label: 'Boundary_Bad', group: PS },
  [id('Sub_Fulfil')]: { kind: 'subProcess', label: 'Fulfil', group: PS },
  [id('Sub_Start')]: { kind: 'startEvent', label: 'Sub_Start', group: gs('Sub_Fulfil') },
  [id('Sub_Task')]: { kind: 'task', label: 'Sub_Task', group: gs('Sub_Fulfil') },
  [id('Sub_End')]: { kind: 'endEvent', label: 'Sub_End', group: gs('Sub_Fulfil') },
  [id('Catch_1')]: { kind: 'intermediateCatchEvent', label: 'Wait &lt;3 days', group: PS },
  [id('Call_1')]: { kind: 'callActivity', label: 'Call AB', group: PS },
  [id('End_1')]: { kind: 'endEvent', label: 'Done', group: PS },
  [id('DS_1')]: { kind: 'dataStoreReference', label: 'CRM', group: PS },
  [id('Ship_Start')]: { kind: 'startEvent', label: 'Ship_Start', group: PSH },
  [id('Recv_Order')]: { kind: 'receiveTask', label: 'Receive order', group: PSH },
  [id('Gw_Par')]: { kind: 'parallelGateway', label: 'Gw_Par', group: PSH },
  [id('Task_Pack')]: { kind: 'manualTask', label: 'Pack', group: gl('Lane_Ship') },
  [id('Task_Label')]: { kind: 'scriptTask', label: 'Print label', group: gl('Lane_Ship') },
  [id('Task_Ship')]: { kind: 'task', label: 'Ship', group: PSH },
  [id('Ship_End')]: { kind: 'endEvent', label: 'Ship_End', group: PSH },
  // participants (no `group` assertion: the spec does not say)
  [id('Pool_Sales')]: { kind: 'participant' },
  [id('Pool_Bank')]: { kind: 'participant' },
  [id('Pool_Missing')]: { kind: 'participant', unresolved: true, reason: 'undefined-process' },
  // placeholders
  [un('Ghost_Target')]: {
    kind: 'element',
    label: 'Ghost_Target',
    group: undefined,
    unresolved: true,
    reason: 'undefined-element',
  },
  [un('NoSuch')]: {
    kind: 'element',
    label: 'NoSuch',
    group: undefined,
    unresolved: true,
    reason: 'undefined-element',
  },
  [un('Gone_Task')]: {
    kind: 'element',
    label: 'Gone_Task',
    group: undefined,
    unresolved: true,
    reason: 'undefined-element',
  },
};

const COLLAB_EDGES: EdgeTriple[] = [
  // sales
  [id('Start_1'), id('Task_Quote'), 'sequence'],
  [id('Task_Quote'), id('Gw_Approve'), 'sequence'],
  [id('Gw_Approve'), id('Task_Pay'), 'sequence'],
  [id('Gw_Approve'), id('End_1'), 'sequence'],
  [id('Task_Pay'), id('Sub_Fulfil'), 'sequence'],
  [id('Sub_Fulfil'), id('Catch_1'), 'sequence'],
  [id('Catch_1'), id('Call_1'), 'sequence'],
  [id('Call_1'), id('End_1'), 'sequence'],
  [id('Boundary_Timer'), id('Send_Order'), 'sequence'],
  [id('Task_Quote'), un('Ghost_Target'), 'sequence'],
  [id('Sub_Start'), id('Sub_Task'), 'sequence'],
  [id('Sub_Task'), id('Sub_End'), 'sequence'],
  // shipping
  [id('Ship_Start'), id('Recv_Order'), 'sequence'],
  [id('Recv_Order'), id('Gw_Par'), 'sequence'],
  [id('Gw_Par'), id('Task_Pack'), 'sequence'],
  [id('Gw_Par'), id('Task_Label'), 'sequence'],
  [id('Task_Pack'), id('Task_Ship'), 'sequence'],
  [id('Task_Label'), id('Task_Ship'), 'sequence'],
  [id('Task_Ship'), id('Ship_End'), 'sequence'],
  // message flows
  [id('Send_Order'), id('Recv_Order'), 'message'],
  [id('Task_Pay'), id('Pool_Bank'), 'message'],
  [id('Pool_Bank'), id('Recv_Pay'), 'message'],
  [id('Task_Ship'), id('Pool_Sales'), 'message'],
  [id('Task_Ship'), un('NoSuch'), 'message'],
  // boundary events
  [id('Boundary_Timer'), id('Task_Pay'), 'attached'],
  [id('Boundary_Bad'), un('Gone_Task'), 'attached'],
];

const defs = (body: string, prefix = '') =>
  `<?xml version="1.0"?>\n<${prefix}definitions xmlns${prefix ? `:${prefix.slice(0, -1)}` : ''}="${NS}" id="D">${body}</${prefix}definitions>\n`;

describe('analyze_bpmn ground truth', () => {
  let env: Env;
  let client: Client;
  let n = 0;
  const dirWith = (files: Record<string, string | Buffer>) => env.mk(`b${n++}`, files);
  const analyze = (path: string, extra: Record<string, unknown> = {}, timeout?: number) =>
    callTool(client, 'analyze_bpmn', { path, ...extra }, timeout);
  const analyzeOk = async (files: Record<string, string | Buffer>, extra = {}) => {
    const dir = dirWith(files);
    const sc = expectOk(await analyze(dir, extra));
    const f = readIr(sc);
    expectValidIr(f.ir);
    expectCommonInvariants(sc, f.ir, { analyzedPath: dir, absPaths: [env.base] });
    return { sc, ...f, dir };
  };

  beforeAll(async () => {
    env = makeEnv('m7a-bpmn');
    client = await startServer({ outDir: env.newOutDir(), roots: [env.repoDir] });
  }, 60_000);
  afterAll(async () => {
    await closeAll();
    env?.cleanup();
  });

  describe('collaboration hand fixture', () => {
    let sc: J;
    let ir: J;
    let text: string;
    beforeAll(async () => {
      const r = await analyzeOk({ [F]: COLLAB });
      sc = r.sc;
      ir = r.ir;
      text = r.text;
    });

    it('has exactly the hand-derived nodes', () => {
      expectNodesExact(ir, COLLAB_NODES);
      expect(sc.counts).toEqual({ nodes: 29, edges: 26, groups: 7 });
    });

    it('has exactly the hand-derived groups (participants, nested lanes, sub-process)', () => {
      const collapsed = {
        ...ir,
        groups: ir.groups.map((g: J) => ({ ...g, label: collapse(g.label) })),
      };
      expectGroupsExact(collapsed, {
        [PS]: { label: 'Sales & Marketing', parent: undefined },
        [PSH]: { label: 'Shipping', parent: undefined },
        [gl('Lane_Rep')]: { label: 'Sales Rep', parent: PS },
        [gl('Lane_Junior')]: { label: 'Junior', parent: gl('Lane_Rep') },
        [gl('Lane_Mgr')]: { label: 'Manager', parent: PS },
        [gl('Lane_Ship')]: { label: 'Packers', parent: PSH },
        [gs('Sub_Fulfil')]: { label: 'Fulfil', parent: PS },
      });
    });

    it('has exactly the hand-derived edges (precision 1.0, recall 1.0)', () => {
      expectEdgesExact(ir, COLLAB_EDGES);
    });

    it('gives flow edges ids, labels and conditional/default attrs', () => {
      const e = (x: string) => edgeById(ir, `flow:${F}:${x}`);
      expect(e('SF_1')).toMatchObject({
        source: id('Start_1'),
        target: id('Task_Quote'),
        kind: 'sequence',
      });
      expect(e('SF_1').attrs).toEqual({ bpmnId: 'SF_1' });
      expect(e('SF_1').label).toBeUndefined();
      expect(e('SF_2').label).toBe('quote ready');
      expect(e('SF_Approve')).toMatchObject({ label: 'yes' });
      expect(e('SF_Approve').attrs).toEqual({ bpmnId: 'SF_Approve', conditional: true });
      expect(e('SF_Reject').label).toBe('no');
      expect(e('SF_Reject').attrs).toEqual({ bpmnId: 'SF_Reject', default: true });
      expect(e('MF_1')).toMatchObject({
        kind: 'message',
        label: 'order',
        source: id('Send_Order'),
        target: id('Recv_Order'),
      });
      expect(e('MF_1').attrs).toEqual({ bpmnId: 'MF_1' });
      expect(e('MF_2')).toMatchObject({ source: id('Task_Pay'), target: id('Pool_Bank') });
      expect(e('SF_Bad')).toMatchObject({
        unresolved: true,
        reason: 'undefined-element',
        target: un('Ghost_Target'),
      });
      expect(e('MF_5')).toMatchObject({
        unresolved: true,
        reason: 'undefined-element',
        target: un('NoSuch'),
      });
      const attached = ir.edges.filter((x: J) => x.kind === 'attached');
      expect(attached).toHaveLength(2);
      const bad = attached.find((x: J) => x.source === id('Boundary_Bad'));
      expect(bad).toMatchObject({
        unresolved: true,
        reason: 'undefined-element',
        target: un('Gone_Task'),
      });
      expect(attached.find((x: J) => x.source === id('Boundary_Timer')).unresolved).toBeFalsy();
      for (const x of ir.edges.filter((y: J) => y.kind !== 'attached')) {
        expect(x.id).toMatch(new RegExp(`^flow:${F}:`));
        expect(x.attrs.bpmnId).toBe(String(x.id).slice(`flow:${F}:`.length));
      }
    });

    it('reports node attrs: bpmnId, file, event definitions, loops, defaults, attachment', () => {
      const a = (x: string) => nodeById(ir, id(x)).attrs;
      expect(a('Start_1')).toEqual({ bpmnId: 'Start_1', file: F });
      expect(a('Gw_Approve')).toEqual({ bpmnId: 'Gw_Approve', file: F, default: 'SF_Reject' });
      expect(a('Task_Pay')).toEqual({ bpmnId: 'Task_Pay', file: F, loop: 'multiInstance' });
      expect(a('Task_Label')).toEqual({ bpmnId: 'Task_Label', file: F, loop: 'standard' });
      expect(a('Boundary_Timer')).toEqual({
        bpmnId: 'Boundary_Timer',
        file: F,
        eventDefinition: 'timer',
        attachedTo: 'Task_Pay',
        cancelActivity: false,
      });
      expect(a('Boundary_Bad')).toEqual({
        bpmnId: 'Boundary_Bad',
        file: F,
        eventDefinition: 'error',
        attachedTo: 'Gone_Task',
      });
      expect(a('Catch_1').eventDefinition).toBe('message,timer'); // sorted, comma-joined
      expect(a('End_1')).toEqual({ bpmnId: 'End_1', file: F, eventDefinition: 'message' });
      expect(a('Call_1')).toEqual({ bpmnId: 'Call_1', file: F, calledElement: 'Proc_Other' });
      expect(a('Sub_Fulfil')).toEqual({ bpmnId: 'Sub_Fulfil', file: F, triggeredByEvent: true });
      expect(a('DS_1')).toEqual({ bpmnId: 'DS_1', file: F });
    });

    it('reports the specified summary fields', () => {
      expect(sc.processes).toBe(2);
      expect(sc.participants).toBe(4);
      expect(sc.lanes).toBe(4);
      expect(sc.sequenceFlows).toBe(19);
      expect(sc.messageFlows).toBe(5);
      expect(sc.elements).toEqual({
        boundaryEvent: 2,
        callActivity: 1,
        dataStoreReference: 1,
        endEvent: 3,
        exclusiveGateway: 1,
        intermediateCatchEvent: 1,
        manualTask: 1,
        parallelGateway: 1,
        receiveTask: 2,
        scriptTask: 1,
        sendTask: 1,
        serviceTask: 1,
        startEvent: 3,
        subProcess: 1,
        task: 2,
        userTask: 1,
      });
      expect(Object.keys(sc.elements)).toEqual(Object.keys(sc.elements).sort());
      // 3 BPMNShape + 1 BPMNEdge: the spec only says "diagramShapes" (shapes; whether edges count is not stated)
      expect(sc.diagramShapes).toBeGreaterThanOrEqual(3);
      expect(sc.diagramShapes).toBeLessThanOrEqual(4);
      expect(sc.unsupported).toEqual({ textAnnotation: 1, association: 1, group: 1 });
      expect(sc.unresolved).toEqual({
        nodes: 4,
        edges: 3,
        byReason: { 'undefined-element': 3, 'undefined-process': 1 },
      });
      expect(sc.parseErrors).toEqual({ count: 0, items: [] });
      expect(sc.truncated).toEqual([]);
      expect(sc.files.analyzed).toBe(1);
    });

    it('never captures comments, documentation, annotation text, scripts or condition expressions', () => {
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, [
        'COMMENTMARK_BPMN',
        'DOCMARK_BPMN',
        'SECRETNOTE_BPMN',
        'SECRETSCRIPT_BPMN',
        'EXPRMARK_BPMN',
        'amount',
      ]);
    });

    it('produces an IR the server itself validates', async () => {
      await expectServerValidates(client, ir);
    });
  });

  it('ignores namespace prefixes (none, bpmn2:, semantic:, bpmn:) and picks .bpmn, .bpmn2 and .xml files', async () => {
    const proc = (p: string, name: string, pre: string) =>
      `<${pre}process id="${p}"${name ? ` name="${name}"` : ''}><${pre}startEvent id="s"/><${pre}task id="t" name="T"/><${pre}endEvent id="e"/><${pre}sequenceFlow id="f1" sourceRef="s" targetRef="t"/><${pre}sequenceFlow id="f2" sourceRef="t" targetRef="e"/></${pre}process>`;
    const files = {
      'a/noprefix.bpmn': defs(proc('P1', 'Plain', '')),
      'a/bpmn2.bpmn': defs(proc('P2', '', 'bpmn2:'), 'bpmn2:'),
      'semantic.xml': defs(proc('P3', 'Sem', 'semantic:'), 'semantic:'),
      'x.bpmn2': defs(proc('P4', 'Ext', 'bpmn:'), 'bpmn:'),
      'other.xml': '<?xml version="1.0"?><note><to>x</to></note>\n',
      'plain.bpmn': '<?xml version="1.0"?><foo/>\n',
    };
    const { sc, ir } = await analyzeOk(files);
    const nodes: Record<string, J> = {};
    const edges: EdgeTriple[] = [];
    const groups: Record<string, { label: string }> = {};
    const labelsOf: Record<string, string> = {
      'a/noprefix.bpmn': 'Plain',
      'a/bpmn2.bpmn': 'P2',
      'semantic.xml': 'Sem',
      'x.bpmn2': 'Ext',
    };
    const procOf: Record<string, string> = {
      'a/noprefix.bpmn': 'P1',
      'a/bpmn2.bpmn': 'P2',
      'semantic.xml': 'P3',
      'x.bpmn2': 'P4',
    };
    for (const f of Object.keys(labelsOf)) {
      const g = `group:process:${f}:${procOf[f]}`;
      groups[g] = { label: labelsOf[f]! };
      nodes[`bpmn:${f}:s`] = { kind: 'startEvent', label: 's', group: g };
      nodes[`bpmn:${f}:t`] = { kind: 'task', label: 'T', group: g };
      nodes[`bpmn:${f}:e`] = { kind: 'endEvent', label: 'e', group: g };
      edges.push(
        [`bpmn:${f}:s`, `bpmn:${f}:t`, 'sequence'],
        [`bpmn:${f}:t`, `bpmn:${f}:e`, 'sequence'],
      );
    }
    expectNodesExact(ir, nodes);
    expectGroupsExact(ir, groups);
    expectEdgesExact(ir, edges);
    expect(edgeById(ir, 'flow:a/noprefix.bpmn:f1')).toMatchObject({
      source: 'bpmn:a/noprefix.bpmn:s',
      target: 'bpmn:a/noprefix.bpmn:t',
    });
    expect(sc.files.skipped.unclassified).toBe(2); // other.xml (no definitions) and plain.bpmn (root without definitions)
    expect(sc.files.analyzed).toBe(4);
    expect(sc.processes).toBe(4);
    expect(sc.participants).toBe(0);
    expect(sc.lanes).toBe(0);
    expect(sc.sequenceFlows).toBe(8);
    expect(sc.messageFlows).toBe(0);
    expect(sc.elements).toEqual({ endEvent: 4, startEvent: 4, task: 4 });
    expect(sc.diagramShapes).toBe(0);
    expect(sc.unsupported).toEqual({});
    expect(sc.parseErrors.count).toBe(0);
  });

  it('counts BPMNShape elements of the diagram interchange in diagramShapes (and ignores them otherwise)', async () => {
    const di = `<bpmndi:BPMNDiagram id="Dg"><bpmndi:BPMNPlane id="Pl" bpmnElement="P"><bpmndi:BPMNShape id="a_di" bpmnElement="t"><dc:Bounds x="1" y="2" width="3" height="4"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="b_di" bpmnElement="u"><dc:Bounds x="5" y="6" width="7" height="8"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`;
    const xml = `<?xml version="1.0"?><definitions xmlns="${NS}" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="D"><process id="P"><task id="t"/><task id="u"/></process>${di}</definitions>`;
    const { sc, ir } = await analyzeOk({ 'di.bpmn': xml });
    expect(sc.diagramShapes).toBe(2);
    expect(ir.nodes.map((nd: J) => nd.id).sort()).toEqual(['bpmn:di.bpmn:t', 'bpmn:di.bpmn:u']);
    expect(sc.unsupported).toEqual({});
  });

  it('nests sub-process groups (subProcess, adHocSubProcess, transaction)', async () => {
    const body = `<process id="P" name="Proc"><subProcess id="S1" name="One"><adHocSubProcess id="S2"><transaction id="S3" name="Tx"><task id="T"/></transaction></adHocSubProcess></subProcess><transaction id="S4"/></process>`;
    const { sc, ir } = await analyzeOk({ 'subs.bpmn': defs(body) });
    const f = 'subs.bpmn';
    const P = `group:process:${f}:P`;
    const S = (x: string) => `group:sub:${f}:${x}`;
    expectNodesExact(ir, {
      [`bpmn:${f}:S1`]: { kind: 'subProcess', label: 'One', group: P },
      [`bpmn:${f}:S2`]: { kind: 'adHocSubProcess', label: 'S2', group: S('S1') },
      [`bpmn:${f}:S3`]: { kind: 'transaction', label: 'Tx', group: S('S2') },
      [`bpmn:${f}:T`]: { kind: 'task', label: 'T', group: S('S3') },
      [`bpmn:${f}:S4`]: { kind: 'transaction', label: 'S4', group: P },
    });
    expectGroupsExact(ir, {
      [P]: { label: 'Proc' },
      [S('S1')]: { label: 'One', parent: P },
      [S('S2')]: { label: 'S2', parent: S('S1') },
      [S('S3')]: { label: 'Tx', parent: S('S2') },
      [S('S4')]: { label: 'S4', parent: P },
    });
    expect(ir.edges).toEqual([]);
    expect(sc.elements).toEqual({ adHocSubProcess: 1, subProcess: 1, task: 1, transaction: 2 });
  });

  it('counts elements without id, flows without endpoints and processes without id as unsupported', async () => {
    const body = `<collaboration id="C"><participant id="pa" processRef="P"/><messageFlow id="mf" sourceRef="s"/></collaboration><process id="P"><startEvent id="s"/><task id="t"/><task name="NoId"/><sequenceFlow id="ok" sourceRef="s" targetRef="t"/><sequenceFlow id="NoEnd" sourceRef="s"/><sequenceFlow id="NoStart" targetRef="t"/></process><process name="noid"><task id="x"/></process>`;
    const { sc, ir } = await analyzeOk({ 'partial.bpmn': defs(body) });
    expect(sc.unsupported['element without id']).toBe(1);
    expect(sc.unsupported['sequenceFlow without endpoints']).toBe(2);
    expect(sc.unsupported['messageFlow without endpoints']).toBe(1);
    expect(sc.unsupported['process without id']).toBe(1);
    expectEdgesExact({ edges: ir.edges.filter((e: J) => e.kind === 'sequence') }, [
      ['bpmn:partial.bpmn:s', 'bpmn:partial.bpmn:t', 'sequence'],
    ]);
    expect(ir.edges.some((e: J) => e.kind === 'message')).toBe(false);
    const auto = ir.nodes.find((nd: J) => /^bpmn:partial\.bpmn:#auto\d+$/.test(nd.id));
    expect(auto, 'synthetic #auto<n> id for the element without id').toBeDefined();
    expect(auto).toMatchObject({ kind: 'task', label: 'NoId' });
    expect(auto.attrs.bpmnId).toBeUndefined();
    expect(sc.unresolved.nodes).toBe(0);
  });

  it('decodes UTF-16 files with a BOM', async () => {
    const xml = defs('<process id="P"><task id="t" name="Wide"/></process>').replace(
      'encoding="UTF-8"',
      '',
    );
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]);
    const { sc, ir } = await analyzeOk({ 'wide.bpmn': buf });
    expect(sc.files.skipped.binary).toBe(0);
    expect(nodeById(ir, 'bpmn:wide.bpmn:t')).toMatchObject({ kind: 'task', label: 'Wide' });
  });

  // ---- hostile inputs ----------------------------------------------------------------------------------
  describe('hostile inputs fail safe', () => {
    const alive = async () => {
      expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    };
    const def = (inner: string) =>
      `<bpmn:definitions xmlns:bpmn="${NS}" id="D">${inner}</bpmn:definitions>`;
    const passwdLines = (): string[] => {
      try {
        return readFileSync('/etc/passwd', 'utf8')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.length >= 8 && !l.startsWith('#'))
          .slice(0, 5);
      } catch {
        return [];
      }
    };

    it('billion-laughs DOCTYPE: DTD_NOT_ALLOWED, no expansion, quickly', async () => {
      const ents = ['<!ENTITY lol0 "lol">'];
      for (let i = 1; i <= 9; i++) ents.push(`<!ENTITY lol${i} "${`&lol${i - 1};`.repeat(10)}">`);
      const xml = `<?xml version="1.0"?>\n<!DOCTYPE lolz [\n${ents.join('\n')}\n]>\n${def('<bpmn:process id="p" name="&lol9;"><bpmn:task id="t" name="&lol9;"/></bpmn:process>')}`;
      const dir = dirWith({ 'laughs.bpmn': xml });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(10_000);
      const sc = expectOk(r);
      expect(sc.parseErrors.count).toBe(1);
      expect(parseErrorCodes(sc)).toEqual(['DTD_NOT_ALLOWED']);
      expect(sc.parseErrors.items[0].file).toBe('laughs.bpmn');
      expect(sc.counts.nodes).toBe(0);
      const ir = readIr(sc);
      expectAbsent({ ir: ir.text, result: JSON.stringify(sc) }, ['lollol']);
      const single = await analyze(`${dir}/laughs.bpmn`);
      expect(single.ms).toBeLessThan(10_000);
      expectFailSafe(single, ['DTD_NOT_ALLOWED'], ['INVALID_INPUT']);
      await alive();
    });

    it('XXE: SYSTEM entities (file:// and http://) are refused, never read or fetched', async () => {
      const lines = passwdLines();
      const hits: string[] = [];
      const srv: Server = createServer((req, res) => {
        hits.push(`${req.method} ${req.url}`);
        res.end('<!ENTITY x "from-network-NETMARK">');
      });
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
      const port = (srv.address() as AddressInfo).port;
      try {
        const variants: Record<string, string> = {
          'xxe-general.bpmn': `<?xml version="1.0"?>\n<!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>\n${def('<bpmn:process id="p" name="&x;"><bpmn:task id="t" name="a &x; b">&x;</bpmn:task></bpmn:process>')}`,
          'xxe-param.bpmn': `<?xml version="1.0"?>\n<!DOCTYPE d [<!ENTITY % p SYSTEM "file:///etc/passwd"> %p;]>\n${def('<bpmn:process id="p"/>')}`,
          'xxe-extdtd.bpmn': `<?xml version="1.0"?>\n<!DOCTYPE d SYSTEM "http://127.0.0.1:${port}/evil.dtd">\n${def('<bpmn:process id="p" name="&x;"/>')}`,
          'xxe-public.bpmn': `<?xml version="1.0"?>\n<!DOCTYPE d PUBLIC "-//X//EN" "http://127.0.0.1:${port}/evil2.dtd">\n${def('<bpmn:process id="p"/>')}`,
          'xxe-element.bpmn': `<?xml version="1.0"?>\n${def('<!ELEMENT a ANY><bpmn:process id="p"/>')}`,
        };
        const dir = dirWith(variants);
        const r = await analyze(dir);
        expect(r.ms).toBeLessThan(10_000);
        const sc = expectOk(r);
        expect(sc.parseErrors.count).toBe(5);
        expect(parseErrorCodes(sc)).toEqual(Array(5).fill('DTD_NOT_ALLOWED'));
        expect(sc.counts.nodes).toBe(0);
        await new Promise((res) => setTimeout(res, 300));
        expect(hits, 'the analyzer must not fetch external DTDs/entities').toEqual([]);
        const ir = readIr(sc);
        const outputs = { ir: ir.text, result: JSON.stringify(sc), stderr: serverStderr(client) };
        expectAbsent(outputs, ['NETMARK']);
        if (lines.length) expectAbsent(outputs, lines);
        for (const name of Object.keys(variants)) {
          const single = await analyze(`${dir}/${name}`);
          expectFailSafe(single, ['DTD_NOT_ALLOWED'], ['INVALID_INPUT']);
          if (lines.length)
            expectAbsent({ single: JSON.stringify(single.sc ?? single.thrown) }, lines);
        }
        await alive();
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    });

    it('100,000 nested elements: XML_TOO_DEEP; the limit is more than 64 open elements', async () => {
      const deep = 100_000;
      const nest = (k: number) =>
        def(`<bpmn:process id="p">${'<x>'.repeat(k)}${'</x>'.repeat(k)}</bpmn:process>`);
      const dir = dirWith({ 'deep.bpmn': nest(deep) });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(15_000);
      const sc = expectOk(r);
      expect(parseErrorCodes(sc)).toEqual(['XML_TOO_DEEP']);
      expect(sc.counts.nodes).toBe(0);
      // definitions + process + k nested = 2 + k open elements
      const edge = dirWith({ 'at64.bpmn': nest(62), 'at65.bpmn': nest(63) });
      const sc2 = expectOk(await analyze(edge));
      expect(sc2.parseErrors.items.map((i: J) => `${i.file}:${i.code}`)).toEqual([
        'at65.bpmn:XML_TOO_DEEP',
      ]);
      await alive();
    });

    it('more than 100,000 elements: XML_TOO_MANY_ELEMENTS; exactly 100,000 is accepted', async () => {
      const many = (k: number) => def(`<bpmn:process id="p">${'<x/>'.repeat(k)}</bpmn:process>`);
      // definitions + process + k elements
      const over = dirWith({ 'over.bpmn': many(99_999) });
      const r = await analyze(over);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      expect(sc.parseErrors.count).toBe(1);
      expect(parseErrorCodes(sc)).toEqual(['XML_TOO_MANY_ELEMENTS']);
      const exact = dirWith({ 'exact.bpmn': many(99_998) });
      const r2 = await analyze(exact);
      expect(r2.ms).toBeLessThan(20_000);
      const sc2 = expectOk(r2);
      expect(sc2.parseErrors.count).toBe(0);
      await alive();
    }, 60_000);

    it('malformed XML: XML_MALFORMED (or XML_PARSE_FAILED), other files still analyzed', async () => {
      const dir = dirWith({
        'mismatch.bpmn': def('<bpmn:process id="p"></bpmn:oops>'),
        'unclosed.bpmn': `<bpmn:definitions xmlns:bpmn="${NS}"><bpmn:process id="p">`,
        'attr.bpmn': `<bpmn:definitions xmlns:bpmn="${NS}"><bpmn:process id="p></bpmn:process></bpmn:definitions>`,
        'lt.bpmn': `<bpmn:definitions xmlns:bpmn="${NS}"><<bpmn:process id="p"/></bpmn:definitions>`,
        'stray.bpmn': `<bpmn:definitions xmlns:bpmn="${NS}"/></bpmn:definitions>`,
        'empty.bpmn': '',
        'text.bpmn': 'this is not xml at all',
        'ok.bpmn': defs('<process id="P"><task id="t"/></process>'),
      });
      const sc = expectOk(await analyze(dir));
      const byFile = Object.fromEntries(sc.parseErrors.items.map((i: J) => [i.file, i.code]));
      expect(byFile['mismatch.bpmn']).toBe('XML_MALFORMED');
      for (const f of ['unclosed.bpmn', 'attr.bpmn', 'lt.bpmn', 'stray.bpmn', 'text.bpmn'])
        expect(['XML_MALFORMED', 'XML_PARSE_FAILED'], f).toContain(byFile[f]);
      expect(sc.parseErrors.count).toBeGreaterThanOrEqual(6);
      expect(readIr(sc).ir.nodes.map((nd: J) => nd.id)).toEqual(['bpmn:ok.bpmn:t']);
      await alive();
    });

    it('a huge attribute count (100,000 attributes on one element) fails safe quickly', async () => {
      const attrs = Array.from({ length: 100_000 }, (_, i) => `a${i}="1"`).join(' ');
      const dir = dirWith({
        'attrs.bpmn': `<definitions xmlns="${NS}"><process id="p"><task id="t" ${attrs}/></process></definitions>`,
      });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      expect(r.thrown).toBeUndefined();
      if (r.isError)
        expect(['LIMIT_EXCEEDED', 'TIMEOUT', 'INVALID_INPUT']).toContain(r.error?.code);
      else expectValidIr(readIr(r.sc).ir);
      await alive();
    }, 60_000);

    it('huge names and ids are capped: labels 200 code points, ids bounded and hash-suffixed, attrs 500', async () => {
      const big = 'A'.repeat(500_000);
      const xml = defs(
        `<process id="p"><task id="T${big}"/><task id="n" name="${big}" /><callActivity id="c" calledElement="${big}"/></process>`,
      );
      const dir = dirWith({ 'huge.bpmn': xml });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      const ir = readIr(sc).ir;
      expectValidIr(ir);
      for (const nd of ir.nodes) {
        expect(nd.id.length).toBeLessThanOrEqual(512);
        expect([...nd.label].length).toBeLessThanOrEqual(200);
        for (const v of Object.values(nd.attrs ?? {}))
          if (typeof v === 'string') expect([...v].length).toBeLessThanOrEqual(500);
      }
      const longId = ir.nodes.find((nd: J) => nd.id.startsWith('bpmn:huge.bpmn:TAAAA'));
      expect(longId, 'the node with the 1,000,000 character id').toBeDefined();
      expect(longId.id).toMatch(/~[0-9a-f]{8}$/);
      expect(nodeById(ir, 'bpmn:huge.bpmn:n').label.startsWith('A'.repeat(150))).toBe(true);
    }, 60_000);

    it('hostile characters in ids are written as \\u{hex}; an id like a:b stays a distinct node', async () => {
      const xml = defs(
        '<process id="p"><task id="a&#10;b"/><task id="x&#x202E;y"/><task id="z&#x200B;w"/><task id="a:b"/><task id="a"/><task id="b"/>' +
          '<sequenceFlow id="f1" sourceRef="a:b" targetRef="a"/><sequenceFlow id="f2" sourceRef="a&#10;b" targetRef="b"/></process>',
      );
      const { ir } = await analyzeOk({ 'h.bpmn': xml });
      const ids: string[] = ir.nodes.map((nd: J) => nd.id);
      expect(ids.filter((i) => /^bpmn:h\.bpmn:a\\u\{0*a\}b$/i.test(i))).toHaveLength(1);
      expect(ids.filter((i) => /^bpmn:h\.bpmn:x\\u\{0*202e\}y$/i.test(i))).toHaveLength(1);
      expect(ids.filter((i) => /^bpmn:h\.bpmn:z\\u\{0*200b\}w$/i.test(i))).toHaveLength(1);
      for (const i of ids) expect(HOSTILE_RE.test(i), JSON.stringify(i)).toBe(false);
      for (const e of ir.edges) {
        expect(HOSTILE_RE.test(e.source)).toBe(false);
        expect(HOSTILE_RE.test(e.target)).toBe(false);
        expect(e.unresolved).toBeFalsy();
      }
      expect(ids).toContain('bpmn:h.bpmn:a:b');
      expect(ids).toContain('bpmn:h.bpmn:a');
      expect(new Set(ids).size).toBe(6);
      const f1 = edgeById(ir, 'flow:h.bpmn:f1');
      expect(f1.source).toBe('bpmn:h.bpmn:a:b');
      expect(f1.target).toBe('bpmn:h.bpmn:a');
      expect(edgeById(ir, 'flow:h.bpmn:f2').target).toBe('bpmn:h.bpmn:b');
      expect(edgeById(ir, 'flow:h.bpmn:f2').source).toMatch(/^bpmn:h\.bpmn:a\\u\{0*a\}b$/i);
    });

    it('no raw hostile characters appear anywhere in the IR or the result (spec: every hostile character in a name)', async () => {
      const xml = defs('<process id="p"><task id="a&#10;b" name="n&#x202E;m&#x200B;"/></process>');
      const { sc, ir, text } = await analyzeOk({ 'h2.bpmn': xml });
      const strings: string[] = [];
      const walk = (v: unknown) => {
        if (typeof v === 'string') strings.push(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object')
          Object.entries(v).forEach(([k, x]) => (strings.push(k), walk(x)));
      };
      walk(ir);
      walk(sc);
      for (const s of strings) expect(HOSTILE_RE.test(s), JSON.stringify(s)).toBe(false);
      expect(HOSTILE_RE.test(text)).toBe(false);
    });
  });

  // ---- sandbox-exec ----------------------------------------------------------------------------------------------
  it.skipIf(!haveSandboxExec)(
    'works under macOS sandbox-exec with ALL network denied (render svg)',
    async () => {
      const e2 = makeEnv('m7a-bpmn-sbx');
      try {
        const dir = e2.mk('proj', { [F]: COLLAB });
        const out = e2.newOutDir();
        const c = await startServer({ outDir: out, roots: [e2.repoDir], sandbox: true });
        const sc = expectOk(
          await callTool(c, 'analyze_bpmn', { path: dir, render: 'svg' }, 90_000),
        );
        expectEdgesExact(readIr(sc).ir, COLLAB_EDGES);
        expect(sc.render.error).toBeUndefined();
        const svg = sc.render.files.find((f: J) => f.kind === 'svg');
        expect(svg).toBeDefined();
        expect(svg.bytes).toBeGreaterThan(0);
        expect(readFileSync(svg.path, 'utf8')).toContain('<svg');
        await closeServer(c);
      } finally {
        e2.cleanup();
      }
    },
    120_000,
  );
});

registerCommonTests({
  tool: 'analyze_bpmn',
  stem: 'bpmn',
  fixture: { [F]: COLLAB },
  primary: F,
  leak: {
    name: 'leak.bpmn',
    content: `<definitions xmlns="${NS}"><process id="Leaked_Proc"><task id="Leaked_Task_zz"/></process></definitions>`,
    marker: 'Leaked_Task_zz',
  },
  binaryName: 'bin.bpmn',
  big: {
    name: 'big.bpmn',
    make: (bytes) => `<definitions><!-- ${'x'.repeat(bytes - 36)} --></definitions>`,
  },
});
