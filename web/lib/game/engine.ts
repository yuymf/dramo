import { Compiler, CompilerOptions, Story } from "inkjs/full";
import type { Divert } from "inkjs/compiler/Parser/ParsedHierarchy/Divert/Divert";
import type { Knot } from "inkjs/compiler/Parser/ParsedHierarchy/Knot";

export type Replay = { seed: number; path: { index: number; label: string }[] };
export type Start = { source: string; knot?: string; replay?: Replay };
export type Request = Start | { choice: number } | { undo: true; to?: number };
export type Frame = {
  text: string;
  choices: string[];
  variables: [string, string][];
  path: string[];
  visited: number[];
  currentKnot?: string;
  changes: [string, string][];
};
export type Jump = { target: string; from: string; line: number };
export type Preview = {
  frame?: Frame;
  json?: string;
  warnings?: string[];
  jumps?: Jump[];
  error?: string;
};

// Only resolved, direct jumps to knots. Dynamic targets and function calls are not references here.
function directJumps(compiler: Compiler): Jump[] {
  const jumps: Jump[] = [];
  const pending = [...compiler.parsedStory.content];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.content) pending.push(...node.content);
    if (node.typeName !== "Divert") continue;
    const divert = node as Divert;
    const target = divert.targetContent;
    const line = divert.debugMetadata?.startLineNumber;
    if (!line || divert.isFunctionCall || target?.typeName !== "Knot") continue;
    const name = (target as Knot).name;
    const parent = node.ancestry.find((p): p is Knot => p.typeName === "Knot");
    if (name) jumps.push({ target: name, from: parent?.name ?? "开场", line });
  }
  return jumps.sort((a, b) => a.line - b.line);
}

// Each worker owns one compiled draft. Restoring Ink state also restores random outcomes.
export class Playthrough {
  private story: Story;
  private variables: string[];
  private knots: [string, number][];
  private history: { choice: string; state: string; text: string; values: Map<string, string> }[] = [];
  private text = "";
  readonly jumps: Jump[];
  readonly json: string;
  readonly warnings: string[];

  constructor(source: string) {
    const compiler = new Compiler(source, new CompilerOptions(null, [], true));
    try {
      const compiled = compiler.Compile();
      this.knots = Array.from(
        compiler.parsedStory.subFlowsByName,
        ([name, knot]) => [name, knot.debugMetadata?.startLineNumber ?? 0] as [string, number],
      );
      this.jumps = directJumps(compiler);
      this.json = String(compiled.ToJson());
      this.warnings = compiler.warnings;
      this.story = new Story(this.json);
    } catch (error) {
      if (compiler.errors.length) throw new Error(compiler.errors.join("\n"));
      throw error;
    }
    this.variables = Array.from(source.matchAll(/^\s*(?:VAR|LIST)\s+([^\s=]+)/gm), (m) => m[1]);
  }

  play(request: Request): Frame {
    const story = this.story;
    if ("source" in request && request.replay) {
      story.state.storySeed = request.replay.seed;
      let frame = this.play({ source: request.source });
      for (const { index, label } of request.replay.path) {
        if (frame.choices[index] !== label) throw new Error("选项已变化，请重新审查剧情。");
        frame = this.play({ choice: index });
      }
      return frame;
    }
    const values = () =>
      new Map(this.variables.map((name) => [name, String(story.variablesState.$(name))]));
    let lastPath: string | null = null;
    if ("source" in request && request.knot) {
      if (!this.knots.some(([name]) => name === request.knot))
        throw new Error("找不到该段落，请从开场试玩。");
      story.ChoosePathString(request.knot);
    }
    if ("choice" in request) {
      const choice = story.currentChoices[request.choice];
      if (!choice) throw new Error("选项已失效，请重新试玩。");
      this.history.push({
        values: values(),
        choice: choice.text,
        text: this.text,
        state: story.state.ToJson(),
      });
      story.ChooseChoiceIndex(request.choice);
    }
    if ("undo" in request) {
      const previous = this.history.splice(request.to ?? this.history.length - 1)[0];
      if (previous) {
        story.state.LoadJson(previous.state);
        this.text = previous.text;
      }
    } else {
      this.text = "";
      while (story.canContinue) {
        lastPath = story.state.currentPathString;
        this.text += story.Continue() ?? "";
        if (this.text.length > 200000) throw new Error("连续输出过长，请检查循环跳转或添加玩家选项。");
      }
    }
    const before = this.history.at(-1)?.values;
    const variables = [...values()];
    return {
      currentKnot: (
        story.currentChoices[0]?.sourcePath ??
        story.state.previousPathString ??
        // END clears Ink's pointers. A divert and its one-line ending can
        // share one Continue(), so lastPath may still be the previous knot.
        story.state.outputStream
          .findLast((item) => item.parent && item.toString().trim())
          ?.path.toString() ??
        lastPath
      )?.split(".")[0],
      visited: this.knots
        .filter(([name]) => story.state.VisitCountAtPathString(name))
        .map(([, line]) => line),
      changes: before
        ? variables
            .filter(([name, value]) => before.get(name) !== value)
            .map(([name]) => [name, before.get(name)!])
        : [],
      text: this.text.trim(),
      choices: story.currentChoices.map((c) => c.text),
      path: this.history.map((h) => h.choice),
      variables,
    };
  }
}
