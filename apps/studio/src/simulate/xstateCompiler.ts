/**
 * XState v6 local compiler & native inspect tracer (studio-web r148).
 * Strictly isolated inside apps/studio (never imported by packages/core).
 * Zero cloud relay — 100% deterministic local simulation with dynamic guard toggles.
 *
 * The IR is compiled into a plain JSON machine definition and revived with the
 * public `machineFromJSON`, so transition arrays and named guards keep the v5
 * priority semantics without hand-built config types. The trace reads the public
 * `@xstate.transition` inspection event instead of v5's private `_transitions`.
 */
import type { StudioMachineIR } from '@llman-sdd/core/studio';
import { createActor, machineFromJSON, type InspectionEvent } from 'xstate';

export interface SimulationStepRecord {
  index: number;
  event: string;
  fromUid: string;
  toUid: string;
  condition?: string;
}

export interface CompiledSimulationSession {
  currentStateUid: () => string;
  send: (eventType: string) => { transitioned: boolean; fromUid: string; toUid: string };
  availableTransitions: () => Array<{
    edgeUid: string;
    event: string;
    condition?: string;
    toUid: string;
    guardSatisfied: boolean;
  }>;
  setGuard: (guardName: string, value: boolean) => void;
  getGuards: () => Record<string, boolean>;
  getTrace: () => SimulationStepRecord[];
  stop: () => void;
}

// JSON machine definition shapes accepted by `machineFromJSON`.
interface CompiledEdge {
  target: string;
  guard?: { type: string };
}

interface CompiledState {
  on?: Record<string, CompiledEdge[]>;
}

/**
 * Compile a StudioMachineIR into a live XState v6 actor with native
 * `@xstate.transition` microstep capture.
 */
export function createMachineSimulationSession(
  machine: StudioMachineIR,
  initialGuards: Record<string, boolean> = {},
): CompiledSimulationSession {
  const initialUid =
    machine.initialStateUid ?? machine.transitions[0]?.fromUid ?? machine.states[0]?.uid ?? 's1';
  // `@xstate.` names are built-in guard types in the JSON vocabulary; a condition
  // with that prefix would be resolved as a built-in and silently ignore its toggle.
  const RESERVED_GUARD_PREFIX = '@xstate.';
  for (const t of machine.transitions) {
    const guardName = t.condition?.trim();
    if (guardName?.startsWith(RESERVED_GUARD_PREFIX)) {
      throw new Error(
        `Studio condition "${guardName}" must not start with "${RESERVED_GUARD_PREFIX}"; that prefix is reserved for built-in XState guards.`,
      );
    }
  }
  const guardMap: Record<string, boolean> = { ...initialGuards };
  for (const t of machine.transitions) {
    if (t.condition && t.condition.trim() !== '' && guardMap[t.condition.trim()] === undefined) {
      guardMap[t.condition.trim()] = false;
    }
  }

  const statesConfig: Record<string, CompiledState> = {};
  for (const s of machine.states) {
    statesConfig[s.uid] = { on: {} };
  }
  for (const t of machine.transitions) {
    const stateBucket = statesConfig[t.fromUid];
    if (!stateBucket) continue;
    const evList = stateBucket.on?.[t.event] ?? [];
    const guardName = t.condition?.trim();
    evList.push({
      target: t.toUid,
      ...(guardName ? { guard: { type: guardName } } : {}),
    });
    stateBucket.on = { ...stateBucket.on, [t.event]: evList };
  }

  // Named guards resolve against the mutable toggle map, so `setGuard` keeps
  // working without rebuilding the machine.
  const guardSources: Record<string, () => boolean> = {};
  for (const name of Object.keys(guardMap)) {
    guardSources[name] = () => guardMap[name] === true;
  }

  const compiled = machineFromJSON(
    { id: machine.machineKey, initial: initialUid, states: statesConfig },
    { guards: guardSources },
  );

  const trace: SimulationStepRecord[] = [];
  let lastStateUid = initialUid;
  let lastMicrostepCount = 0;

  const actor = createActor(compiled, {
    inspect: (inspectionEvent: InspectionEvent) => {
      if (inspectionEvent.type !== '@xstate.transition') return;
      const nextSnap = inspectionEvent.snapshot as { value?: unknown };
      const nextUid = typeof nextSnap.value === 'string' ? nextSnap.value : lastStateUid;
      const evType = inspectionEvent.eventType;
      if (evType !== 'xstate.init' && inspectionEvent.microsteps.length > 0) {
        const prevUid = lastStateUid;
        const matchedEdge = machine.transitions.find(
          (t) =>
            t.fromUid === prevUid &&
            t.event === evType &&
            t.toUid === nextUid &&
            (!t.condition || guardMap[t.condition.trim()] === true),
        );
        trace.push({
          index: trace.length + 1,
          event: evType,
          fromUid: prevUid,
          toUid: nextUid,
          ...(matchedEdge?.condition ? { condition: matchedEdge.condition } : {}),
        });
      }
      lastStateUid = nextUid;
    },
  });
  actor.start();

  return {
    currentStateUid: () => {
      const val = actor.getSnapshot().value;
      return typeof val === 'string' ? val : lastStateUid;
    },
    send: (eventType: string) => {
      const fromUid = String(actor.getSnapshot().value);
      lastMicrostepCount = trace.length;
      actor.send({ type: eventType });
      const toUid = String(actor.getSnapshot().value);
      const transitioned = trace.length > lastMicrostepCount;
      return { transitioned, fromUid, toUid };
    },
    availableTransitions: () => {
      const cur = String(actor.getSnapshot().value);
      return machine.transitions
        .filter((t) => t.fromUid === cur)
        .map((t) => {
          const g = t.condition?.trim();
          return {
            edgeUid: t.uid,
            event: t.event,
            ...(g ? { condition: g } : {}),
            toUid: t.toUid,
            guardSatisfied: !g || guardMap[g] === true,
          };
        });
    },
    setGuard: (guardName: string, value: boolean) => {
      guardMap[guardName] = value;
    },
    getGuards: () => ({ ...guardMap }),
    getTrace: () => [...trace],
    stop: () => actor.stop(),
  };
}
