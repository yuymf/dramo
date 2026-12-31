import { Compiler, CompilerOptions, Story } from "inkjs/full";
import type { ControlCommand } from "inkjs/engine/ControlCommand";
import type { ParsedObject } from "inkjs/compiler/Parser/ParsedHierarchy/Object";
import type { Knot } from "inkjs/compiler/Parser/ParsedHierarchy/Knot";
import type { Choice } from "inkjs/compiler/Parser/ParsedHierarchy/Choice";
import type { VariableAssignment } from "inkjs/compiler/Parser/ParsedHierarchy/Variable/VariableAssignment";
import type { VariableReference } from "inkjs/compiler/Parser/ParsedHierarchy/Variable/VariableReference";
import type { IncDecExpression } from "inkjs/compiler/Parser/ParsedHierarchy/Expression/IncDecExpression";
import type { Divert } from "inkjs/compiler/Parser/ParsedHierarchy/Divert/Divert";
import { limits } from "./reviewRoutes";

export type Note = { line: number; title: string; detail: string; category: string };
type Step = { label: string; line: number };
export type Change = { name: string; before: string; after: string };
type Selection = Step & { index: number };
type Transcript = [number, string][] | null;
type Ending = {
  seed: number;
  opening: Change[];
  path: (Selection & { changes: Change[] })[];
  text: string;
  values: string[];
};
export type Audit = {
  notes: Note[];
  routes: Ending[];
  transcripts: Transcript[];
  choices: Step[];
  knots: Step[];
  variables: Step[];
  seen: number[];
  seeds: number[];
  states: number;
  partial: boolean;
  randomized: boolean;
  dynamic: boolean;
};

function knotOf(node: ParsedObject) {
  if (node.typeName === "Knot") return (node as Knot).name;
  return node.ancestry.find((ancestor): ancestor is Knot => ancestor.typeName === "Knot")?.name;
}

// Named paths are an over-approximation. Conditions can close a route, and a host
// can enter any knot explicitly. Never turn a missed sample into proof of a dead end.
function indexStory(compiler: Compiler, source: string, audit: Audit) {
  const lines = source.split("\n");
  const choices = new Map<string, Step>();
  const guards = new Map<number, string>();
  const edges = new Map<string, Set<string>>();
  const writes = new Set<string>();
  const refs = new Set<string>();
  const pending: ParsedObject[] = [compiler.parsedStory];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.content) for (let i = node.content.length - 1; i >= 0; i--) pending.push(node.content[i]);
    const line = node.debugMetadata?.startLineNumber;
    if (!line) continue;
    switch (node.typeName) {
      case "Knot": {
        const knot = node as Knot;
        if (!knot.isFunction && knot.name) audit.knots.push({ line, label: knot.name });
        break;
      }
      case "Divert": {
        const jump = node as Divert;
        if (jump.isDone || jump.isEnd || jump.isEmpty || jump.isFunctionCall) break;
        if (!jump.targetContent) {
          audit.dynamic = true;
          const name = jump.PathAsVariableName();
          if (name) refs.add(name);
          break;
        }
        const to = knotOf(jump.targetContent);
        if (!to) break;
        const from = knotOf(node) ?? "";
        if (!edges.has(from)) edges.set(from, new Set());
        edges.get(from)!.add(to);
        break;
      }
      case "Choice": {
        const choice = node as Choice;
        if (choice.isInvisibleDefault) break;
        const step = { label: lines[line - 1]?.trim() || "选项", line };
        choices.set(choice.runtimeChoice.path.toString(), step);
        audit.choices.push(step);
        if (choice.condition) guards.set(line, choice.condition.toString());
        break;
      }
      case "VAR": {
        audit.variables.push({ line, label: (node as VariableAssignment).variableName });
        break;
      }
      case "variable assignment":
        writes.add((node as VariableAssignment).variableName);
        break;
      case "IncDecExpression": {
        const name = (node as IncDecExpression).varIdentifier?.name;
        if (name) {
          refs.add(name);
          writes.add(name);
        }
        break;
      }
      case "ref":
        refs.add((node as VariableReference).name);
        break;
      case "FunctionCall":
        if ("name" in node && /^(RANDOM|LIST_RANDOM)$/.test(String(node.name))) audit.randomized = true;
        break;
    }
  }
  const linked = new Set([""]);
  for (const from of linked) for (const to of edges.get(from) ?? []) linked.add(to);
  return { choices, guards, linked, writes, refs };
}

// Ink emits tag contents as strings alongside dialogue. Use the same delimiters
// as StoryState.currentText without loading a second copy of the Ink runtime.
const beginTag: ControlCommand.CommandType.BeginTag = 24;
const endTag: ControlCommand.CommandType.EndTag = 25;

function displayedRows(story: Story, text: string): Transcript {
  const rows: [number, string][] = [];
  let inTag = false;
  let unlocated = false;
  for (const item of story.state.outputStream) {
    if ("commandType" in item) {
      if (item.commandType === beginTag) inTag = true;
      if (item.commandType === endTag) inTag = false;
      continue;
    }
    if (inTag || !("value" in item) || typeof item.value !== "string") continue;
    const previous = rows.at(-1);
    if (!item.value.trim()) {
      if (previous) previous[1] += item.value;
      continue;
    }
    const line = item.debugMetadata?.startLineNumber;
    if (!line) unlocated = true;
    else if (previous?.[0] === line) previous[1] += item.value;
    else rows.push([line, item.value]);
  }
  // Inline expressions lack metadata. A single source line can anchor the
  // rendered value, but a glued passage with several possible lines cannot.
  if (rows.length === 1) return [[rows[0][0], text]];
  if (unlocated || !rows.length) return null;
  return rows.map(([line, raw]) => [line, story.state.CleanOutputWhitespace(raw).trim()]);
}

export function auditStory(source: string): Audit {
  const audit: Audit = {
    notes: [],
    routes: [],
    transcripts: [],
    variables: [],
    choices: [],
    knots: [],
    seen: [],
    seeds: [],
    states: 0,
    partial: false,
    randomized: false,
    dynamic: false,
  };
  if (!source.trim()) return audit;
  const compiler = new Compiler(source, new CompilerOptions(null, [], true));
  let story = compiler.Compile();
  const index = indexStory(compiler, source, audit);
  const seen = new Set<number>();
  const reached = new Set<string>();
  audit.seeds = audit.randomized ? [1, 17, 42] : [1];
  type Branch = Pick<Ending, "seed" | "opening" | "path"> & {
    state: string;
    choice?: Selection;
    transcript: Transcript;
    chars: number;
  };
  const snapshot = () => audit.variables.map(({ label }) => String(story.variablesState.$(label)));
  const queue: Branch[] = [];
  const started = performance.now();
  const signatures = new Set<string>();
  for (const seed of audit.seeds) {
    story.ResetState();
    story.state.storySeed = seed;
    queue.push({ seed, opening: [], path: [], state: story.state.ToJson(), transcript: [], chars: 0 });
  }
  while (
    queue.length &&
    audit.states < limits.states &&
    performance.now() - started < limits.milliseconds
  ) {
    const branch = queue.shift()!;
    const { choice, seed } = branch;
    const line = choice?.line || 1;
    // Siblings share their prefix until visited. Discard incomplete records
    // instead of sending an apparently complete but misleading excerpt.
    let transcript = branch.transcript?.slice() ?? null;
    let chars = branch.chars;
    const record = (line: number, text: string) => {
      if (!transcript) return;
      chars += text.length;
      if (line < 1 || chars > 50_000 || transcript.length >= 4096) transcript = null;
      else transcript.push([line, text]);
    };
    audit.states++;
    try {
      story.state.LoadJson(branch.state);
      const before = snapshot();
      if (choice) {
        story.ChooseChoiceIndex(choice.index);
        record(choice.line, choice.label);
      }
      let last = "";
      let count = 0;
      while (story.canContinue) {
        if (++count > limits.linesPerStep || performance.now() - started > limits.milliseconds) {
          audit.partial = true;
          break;
        }
        // Never let a single branch with no output starve its siblings.
        story.ContinueAsync(limits.millisecondsPerContinue);
        if (!story.asyncContinueComplete) {
          throw new Error("长时间没有产生可读文本，请检查循环跳转或复杂计算。");
        }
        const text = story.currentText?.trim();
        if (text) {
          last = text;
          if (transcript) {
            const rows = displayedRows(story, text);
            if (!rows) transcript = null;
            else for (const [line, value] of rows) record(line, value);
          }
        }
      }
      if (story.canContinue) continue;
      const after = snapshot();
      const changes = audit.variables.flatMap(({ label }, i) =>
        before[i] === after[i] ? [] : [{ name: label, before: before[i], after: after[i] }],
      );
      const opening = choice ? branch.opening : changes;
      const path = choice ? [...branch.path, { ...choice, changes }] : branch.path;
      for (const knot of audit.knots) {
        if (story.state.VisitCountAtPathString(knot.label)) reached.add(knot.label);
      }
      if (!story.currentChoices.length) {
        const values = audit.variables.map(({ label }, i) => label + " " + after[i]);
        const route = { opening, path, text: last || "无结束文本", values };
        const signature = JSON.stringify(route);
        if (!signatures.has(signature)) {
          signatures.add(signature);
          audit.routes.push({ seed, ...route });
          audit.transcripts.push(transcript?.length ? transcript : null);
        }
        continue;
      }
      const state = story.state.ToJson();
      for (const choice of story.currentChoices) {
        const step = index.choices.get(choice.sourcePath);
        if (step) seen.add(step.line);
        if (path.length >= limits.choicesPerRoute || queue.length + audit.states >= limits.states) {
          audit.partial = true;
          continue;
        }
        queue.push({
          state,
          seed,
          opening,
          path,
          transcript,
          chars,
          choice: { label: choice.text, line: step?.line ?? 0, index: choice.index },
        });
      }
    } catch (error) {
      // Serializing the compiled story would erase source locations for siblings.
      story = new Story(story.mainContentContainer, story.listDefinitions?.lists ?? null);
      story.ResetState();
      const detail = error instanceof Error ? error.message : "请在试玩窗口复现此路线。";
      const labels = branch.path.map((s) => s.label);
      if (choice) labels.push(choice.label);
      if (!audit.notes.some((n) => n.line === line && n.category === "运行")) {
        audit.notes.push({
          line,
          title: "路线运行中断",
          category: "运行",
          detail: (labels.join(" → ") || "开场") + "。种子 " + seed + "。 " + detail,
        });
      }
      audit.partial = true;
    }
  }
  audit.partial ||= queue.length > 0;
  if (!audit.routes.length && audit.partial && !audit.notes.length) {
    audit.notes.push({
      line: audit.choices[0]?.line || 1,
      category: "结局",
      title: "本轮未走到任何结局",
      detail: "已达到探索上限。请检查重复选择是否有退出条件，或从靠后的段落单独试玩。",
    });
  }
  audit.seen = [...seen];
  const disconnected = new Set<number>();
  for (const { label, line } of audit.knots) {
    if (reached.has(label)) continue;
    if (!index.linked.has(label) && !audit.dynamic) {
      disconnected.add(line);
      audit.notes.push({
        line,
        title: "从开场找不到通往「" + label + "」的静态路径",
        category: "分支",
        detail: "检查是否漏写跳转或只在几个孤立段落之间循环。若游戏直接调用这段，可以保留。",
      });
    }
  }
  for (const { line, label } of audit.variables) {
    if (!index.refs.has(label)) {
      audit.notes.push({
        line,
        category: "变量",
        title: "正文没有读取「" + label + "」",
        detail: "检查任务条件是否引用了这个变量。如果它只负责向游戏传值，可以保留。",
      });
    }
  }
  for (const [line, guard] of index.guards) {
    if (seen.has(line)) continue;
    const knot = audit.knots.filter((k) => k.line < line).pop();
    if (knot && disconnected.has(knot.line)) continue;
    const flag = audit.variables.find(
      (v) => guard === "{" + v.label + "}" && !index.writes.has(v.label),
    );
    audit.notes.push({
      line,
      category: "条件",
      title: "试玩中未出现这个条件选项",
      detail: flag
        ? "「" +
          flag.label +
          "」在第 " +
          flag.line +
          " 行声明，未找到直接赋值。请核对解锁时机和游戏传值。"
        : "核对前置任务、随机事件和数值门槛。采样没有覆盖到的选择仍可能在游戏中出现。",
    });
  }
  return audit;
}
