import { describe, expect, test } from "bun:test";

// A model of one run that calls a workflow which pauses. Every step below is one database statement or
// one stretch of code without an await in worker.ts, execute-run.ts, waits.ts and queue.ts, so walking
// through every order of the steps covers every way they can interleave, with a crash at any point.
// Keep it in step with those files. Each guard can be left out to show that the model notices.
// It checks the design and runs none of the real code, which recovery.test.ts does.

type Status = "queued" | "running" | "waiting" | "success" | "canceled" | "error";
type Deliver = "parent" | "child" | "resume" | null;

type State = {
  caller: Status;
  checkpoint: boolean;
  called: "waiting" | "queued" | "running" | "finished";
  claimed: 0 | 1 | 2;
  active: 0 | 1 | 2;
  stopping: boolean;
  aborted: { 1: boolean; 2: boolean };
  first: "idle" | "work" | "deliver" | "cleanup" | "stop" | "done";
  second: "idle" | "work" | "succeed" | "cancel" | "cleanup" | "done";
  calledRun: "idle" | "deliver" | "done";
  delivering: { first: Deliver; called: Deliver; recovery: Deliver };
  stop: "unused" | "update" | "read" | "done";
  innerStop: "unused" | "update" | "read" | "done";
  recovery: "unused" | "interrupt" | "deliver" | "done";
  mustBeCanceled: boolean;
};

type Guards = {
  ownsController: boolean;
  leavesStop: boolean;
  inheritsStop: boolean;
  wakesOnRestart: boolean;
};
type Step = [name: string, next: State];

const guarded: Guards = {
  ownsController: true,
  leavesStop: true,
  inheritsStop: true,
  wakesOnRestart: true,
};

const start: State = {
  caller: "queued",
  checkpoint: false,
  called: "waiting",
  claimed: 0,
  active: 0,
  stopping: false,
  aborted: { 1: false, 2: false },
  first: "idle",
  second: "idle",
  calledRun: "idle",
  delivering: { first: null, called: null, recovery: null },
  stop: "unused",
  innerStop: "unused",
  recovery: "unused",
  mustBeCanceled: false,
};

function isOver(status: Status) {
  return status === "success" || status === "canceled" || status === "error";
}

function isDecided(state: State) {
  return isOver(state.caller) || state.second === "succeed" || state.second === "cancel";
}

function stepsOf(state: State, guards: Guards): Step[] {
  const steps: Step[] = [];
  const add = (name: string, change: (next: State) => void) => {
    const next = structuredClone(state);
    change(next);
    steps.push([name, next]);
  };

  const deliverSteps = (who: keyof State["delivering"], finished: (next: State) => void) => {
    const at = state.delivering[who];
    const giveUpUnless = (isMet: boolean, following: Deliver) => (next: State) => {
      next.delivering[who] = isMet ? following : null;
      if (!isMet) finished(next);
    };
    if (at === "parent") {
      add(`${who} reads the caller`, giveUpUnless(state.caller === "waiting", "child"));
    }
    if (at === "child") {
      add(`${who} reads the called run`, giveUpUnless(state.called === "finished", "resume"));
    }
    if (at === "resume") {
      add(`${who} resumes the caller`, (next) => {
        if (next.caller === "waiting") next.caller = "queued";
        next.delivering[who] = null;
        finished(next);
      });
    }
  };

  const stopSteps = (who: "stop" | "innerStop") => {
    const finish = (next: State) => {
      next[who] = "done";
      if (who === "innerStop") next.first = "done";
      else if (!isDecided(next)) next.mustBeCanceled = true;
    };
    if (who === "stop" && state.stop === "unused" && !isOver(state.caller)) {
      add("stop looks for a controller", (next) => {
        if (next.active !== 0) {
          next.aborted[next.active] = true;
          finish(next);
          return;
        }
        next.stopping = guards.leavesStop;
        next.stop = "update";
      });
    }
    if (state[who] === "update") {
      add(`${who} cancels in the database`, (next) => {
        if (next.caller !== "queued" && next.caller !== "waiting") {
          next[who] = "read";
          return;
        }
        next.caller = "canceled";
        next.checkpoint = false;
        next.stopping = false;
        finish(next);
      });
    }
    if (state[who] === "read") {
      add(`${who} reads the status`, (next) => {
        if (next.caller !== "running") next.stopping = false;
        finish(next);
      });
    }
  };

  const isServing = state.recovery === "unused" || state.recovery === "done";

  if (isServing && state.caller === "queued" && state.claimed === 0) {
    add("the worker claims the caller", (next) => {
      next.caller = "running";
      next.claimed = next.checkpoint ? 2 : 1;
    });
  }
  if (state.claimed !== 0) {
    add("the caller starts", (next) => {
      const part = state.claimed as 1 | 2;
      const wasStopped = state.active !== 0 && state.aborted[state.active];
      next.claimed = 0;
      next.active = part;
      next[part === 1 ? "first" : "second"] = "work";
      if (next.stopping || (guards.inheritsStop && wasStopped)) next.aborted[part] = true;
      next.stopping = false;
    });
  }

  if (state.first === "work") {
    add("the first part ends", (next) => {
      if (next.aborted[1]) {
        next.caller = "canceled";
        next.first = "cleanup";
        next.aborted[1] = false;
        return;
      }
      next.caller = "waiting";
      next.checkpoint = true;
      next.first = "deliver";
      next.delivering.first = "parent";
    });
  }
  deliverSteps("first", (next) => (next.first = "cleanup"));
  if (state.first === "cleanup") {
    add("the first part cleans up", (next) => {
      if (!guards.ownsController || next.active === 1) next.active = 0;
      next.first = "done";
      if (!next.aborted[1]) return;
      if (next.active !== 0) next.aborted[next.active] = true;
      else {
        next.first = "stop";
        next.innerStop = "update";
        next.stopping = guards.leavesStop;
      }
    });
  }

  if (state.second === "work") {
    add("the second part decides", (next) => {
      next.second = next.aborted[2] ? "cancel" : "succeed";
    });
  }
  if (state.second === "succeed" || state.second === "cancel") {
    add("the second part finishes", (next) => {
      next.caller = state.second === "cancel" ? "canceled" : "success";
      next.checkpoint = false;
      next.second = "cleanup";
    });
  }
  if (state.second === "cleanup") {
    add("the second part cleans up", (next) => {
      if (!guards.ownsController || next.active === 2) next.active = 0;
      next.second = "done";
    });
  }

  const hasCalled = state.first !== "idle" || state.checkpoint || state.recovery !== "unused";
  if (isServing && hasCalled && state.called === "waiting") {
    add("the called run is resumed", (next) => (next.called = "queued"));
  }
  if (isServing && state.called === "queued") {
    add("the called run is claimed", (next) => (next.called = "running"));
  }
  if (isServing && state.called === "running" && state.calledRun === "idle") {
    add("the called run finishes", (next) => {
      next.called = "finished";
      next.calledRun = "deliver";
      next.delivering.called = "parent";
    });
  }
  deliverSteps("called", (next) => (next.calledRun = "done"));

  stopSteps("stop");
  stopSteps("innerStop");

  if (state.recovery === "unused") {
    steps.push([
      "the server crashes",
      {
        ...start,
        caller: state.caller,
        checkpoint: state.checkpoint,
        called: state.called,
        first: "done",
        stop: "done",
        innerStop: "done",
        recovery: "interrupt",
      },
    ]);
  }
  if (state.recovery === "interrupt") {
    add("recovery ends interrupted runs", (next) => {
      const wasCalledRunning = next.called === "running";
      if (next.caller === "running") {
        next.caller = "error";
        next.checkpoint = false;
      }
      if (wasCalledRunning) next.called = "finished";
      if (guards.wakesOnRestart || wasCalledRunning) {
        next.recovery = "deliver";
        next.delivering.recovery = "parent";
      } else next.recovery = "done";
    });
  }
  deliverSteps("recovery", (next) => (next.recovery = "done"));

  return steps;
}

function violationOf(state: State, isStuck: boolean) {
  if (state.caller === "waiting" && !state.checkpoint) return "a paused run has no checkpoint";
  if (isOver(state.caller) && state.claimed !== 0) return "a run that is over was started";
  if (!isStuck) return null;
  if (!isOver(state.caller)) return "the caller never ends";
  if (state.mustBeCanceled && state.caller !== "canceled") return "a stop was lost";
  if (state.active !== 0) return "a controller was left behind";
  if (state.stopping) return "a stop was left behind";
  return null;
}

function explore(guards: Guards) {
  const cameFrom = new Map<string, { key: string; name: string } | null>();
  const queue = [start];
  cameFrom.set(JSON.stringify(start), null);
  for (let index = 0; index < queue.length; index++) {
    const state = queue[index]!;
    const key = JSON.stringify(state);
    const steps = stepsOf(state, guards);
    let violation = violationOf(
      state,
      steps.every(([name]) => name === "the server crashes"),
    );
    for (const [, next] of steps) {
      if (isOver(state.caller) && next.caller !== state.caller) violation = "a run ended twice";
    }
    if (violation) {
      const path: string[] = [];
      for (let at = cameFrom.get(key); at; at = cameFrom.get(at.key)) path.unshift(at.name);
      return { states: queue.length, violation, path };
    }
    for (const [name, next] of steps) {
      const nextKey = JSON.stringify(next);
      if (cameFrom.has(nextKey)) continue;
      cameFrom.set(nextKey, { key, name });
      queue.push(next);
    }
  }
  return { states: queue.length, violation: null, path: [] };
}

describe("a run that calls a workflow which pauses", () => {
  test("always ends once, keeps its checkpoint while paused and never loses a stop", () => {
    const result = explore(guarded);
    expect(result.path).toEqual([]);
    expect(result.violation).toBeNull();
    expect(result.states).toBeGreaterThan(500);
  });

  test.each([
    ["ownsController", "a stop was left behind"],
    ["leavesStop", "a stop was lost"],
    ["inheritsStop", "a stop was lost"],
    ["wakesOnRestart", "the caller never ends"],
  ] as const)("needs the %s guard", (guard, violation) => {
    expect(explore({ ...guarded, [guard]: false }).violation).toBe(violation);
  });
});
