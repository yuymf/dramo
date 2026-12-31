import {
  Graph,
  layout,
  type GraphLabel,
  type EdgeLabel,
  type NodeLabel,
} from "@dagrejs/dagre";
import type { Jump } from "./engine";

export type Passage = {
  id: string;
  name: string;
  line: number;
  excerpt: string;
  body: string;
  ending: boolean;
  missing: boolean;
  detached: boolean;
};

export type Route = {
  id: string;
  from: string;
  to: string;
  line: number;
  choice: string;
  condition: string;
};

type Branch = Omit<Route, "id" | "to"> & { target: string };

function passage(name: string, line: number): Passage {
  return { id: "p" + line, name, line, excerpt: "", body: "", ending: false, missing: false, detached: false };
}

const divert = /->\s*([\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*)/gu;
const ending = new Set(["END", "DONE"]);

// A knot is a map location. Stitches and gathers are internal to their knot.
// For broken drafts the compiler cannot supply jumps; show textual targets as provisional.
export function buildStoryGraph(source: string, jumps?: Jump[]) {
  const nodes: Passage[] = [];
  const edges: Route[] = [];
  const branches: Branch[] = [];
  const named = new Map<string, Passage>();
  const locals = new Set<string>();
  const resolved = new Map<number, Jump[]>();
  for (const jump of jumps ?? []) {
    const line = resolved.get(jump.line) ?? [];
    line.push(jump);
    resolved.set(jump.line, line);
  }

  let current = { ...passage("开场", 1), id: "p0" };
  nodes.push(current);
  let choice = "";
  let condition = "";
  let inFunction = false;
  let dynamic = false;
  const lines = source.replace(/\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, " ")).split("\n");
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    const text = raw.split("//")[0].trim();
    if (!text) continue;
    const heading = text.match(/^={2,}\s*([^\s=(]+)/);
    if (heading) {
      inFunction = heading[1] === "function";
      if (inFunction) continue;
      current = passage(heading[1], line);
      named.set(current.name, current);
      nodes.push(current);
      choice = condition = "";
      continue;
    }
    if (inFunction) continue;
    current.body += text.toLowerCase() + "\n";
    const local = text.match(/^=\s*([^\s=(]+)/)?.[1];
    if (local) {
      locals.add(local);
      choice = condition = "";
      continue;
    }
    if (/^(VAR|CONST|LIST|EXTERNAL|INCLUDE)\s|^[~#]/.test(text)) continue;
    if (/^[-+*]\s*\(/.test(text)) {
      const label = text.match(/\(([^)]+)\)/)?.[1];
      if (label) locals.add(label);
    }
    if (/^-(?!>)/.test(text)) choice = condition = "";
    if (/^[*+]/.test(text)) {
      let label = text.replace(/^[*+\s]+(?:\([^)]*\)\s*)?/, "");
      condition = label.match(/^\{([^}]+)\}/)?.[1]?.trim() ?? "";
      label = label.replace(/^\{[^}]+\}\s*/, "").split(/->|#/)[0];
      choice = label.split("]")[0].replace("[", "").trim();
    }
    const guard = text.match(/^\{\s*([^:{}]+):\s*->/)?.[1];
    const terminal = Array.from(text.matchAll(divert), (m) => m[1]).filter((t) => ending.has(t));
    const targets = jumps
      ? [...(resolved.get(line) ?? []).map((j) => j.target), ...terminal]
      : Array.from(text.matchAll(divert), (m) => m[1]);
    if (jumps && !targets.length && /->\s*[\p{L}\p{N}_]/u.test(text)) dynamic = true;
    for (const target of targets) {
      branches.push({ from: current.id, line, target, choice, condition: guard?.trim() || condition });
    }
    if (targets.length) choice = condition = "";
    if (!/^[*+{}=-]/.test(text)) {
      const excerpt = text.split(/->|#/)[0].trim();
      if (!current.excerpt || /^结局\s*[·：:]/.test(excerpt)) current.excerpt = excerpt;
    }
  }

  const outputs = new Map<string, number>();
  for (const b of branches) outputs.set(b.from, (outputs.get(b.from) ?? 0) + 1);
  const lookup = new Map(nodes.map((n) => [n.id, n]));
  for (const b of branches) {
    const from = lookup.get(b.from)!;
    let to = named.get(b.target);
    if (ending.has(b.target)) {
      if (outputs.get(b.from) === 1 && !b.choice && !b.condition) {
        from.ending = true;
        continue;
      }
      to = passage(b.choice || "结束", b.line);
      to.id = "end" + edges.length;
      to.ending = true;
      nodes.push(to);
    } else if (!to) {
      if (locals.has(b.target) || b.target.includes(".")) {
        dynamic = true;
        continue;
      }
      to = passage(b.target, b.line);
      to.id = "missing" + edges.length;
      to.missing = true;
      named.set(b.target, to);
      nodes.push(to);
    }
    edges.push({
      id: "e" + edges.length,
      from: b.from,
      to: to.id,
      line: b.line,
      choice: b.choice,
      condition: b.condition,
    });
  }

  // Fold the opening directive into the first real scene when it contains no story text.
  const first = edges[0];
  let entry = nodes[0].id;
  if (
    first &&
    !nodes[0].excerpt &&
    first.from === entry &&
    outputs.get(entry) === 1 &&
    !first.choice &&
    !first.condition &&
    lookup.has(first.to)
  ) {
    entry = first.to;
    nodes.shift();
    edges.shift();
  }
  const outgoing = new Map<string, Route[]>();
  for (const edge of edges) {
    const group = outgoing.get(edge.from) ?? [];
    group.push(edge);
    outgoing.set(edge.from, group);
  }
  const seen = new Set([entry]);
  for (const id of seen) {
    for (const edge of outgoing.get(id) ?? []) seen.add(edge.to);
  }
  for (const node of nodes) node.detached = !node.missing && !seen.has(node.id);
  return { nodes, edges, entry, dynamic, outgoing };
}

export type StoryMap = ReturnType<typeof buildStoryGraph>;

// Match only unique choices. Never choose between equal labels on different branches.
export function traceRoute(graph: StoryMap, path: string[], start = graph.entry) {
  let current = start;
  const nodes = new Set([current]);
  const edges = new Set<string>();
  let step = 0;
  const automatic = new Set<string>();
  while (true) {
    const routes = graph.outgoing.get(current) ?? [];
    if (!routes.length) break;
    let next: Route;
    if (routes.length === 1 && !routes[0].choice && !routes[0].condition) {
      next = routes[0];
      if (automatic.has(next.id)) break;
      automatic.add(next.id);
    } else {
      if (step === path.length) break;
      const matches = routes.filter((route) => route.choice && route.choice === path[step]);
      if (matches.length !== 1) break;
      next = matches[0];
      step++;
      automatic.clear();
    }
    nodes.add(next.to);
    edges.add(next.id);
    current = next.to;
  }
  return { nodes, edges, current, partial: step < path.length };
}

// Ink returns visit counts by knot, not chronology. Never connect two visits
// merely because their headings happen to be adjacent in the manuscript.
export function playedRoute(graph: StoryMap, path: string[], visited?: number[], currentKnot?: string) {
  const here = graph.nodes.find((n) => n.name === currentKnot && !n.missing)?.id;
  if (!visited?.length) {
    const trace = traceRoute(graph, path);
    return { ...trace, current: here ?? trace.current };
  }
  const lines = new Set(visited);
  const nodes = new Set(
    graph.nodes.filter((n) => n.id.startsWith("p") && lines.has(n.line)).map((n) => n.id),
  );
  if (graph.entry === "p0" && !here) nodes.add(graph.entry);
  if (!nodes.size) return traceRoute(graph, path);

  // Starting the preview at a particular knot skips the ordinary opening.
  const fromChoice = graph.edges.filter((e) => e.choice === path[0] && nodes.has(e.from));
  const start = nodes.has(graph.entry)
    ? graph.entry
    : fromChoice.length === 1
      ? fromChoice[0].from
      : (here ?? [...nodes][0]);
  const inferred = traceRoute(graph, path, start);
  const edges = new Set<string>();
  for (const edge of graph.edges) {
    if (!inferred.edges.has(edge.id) || !nodes.has(edge.from)) continue;
    if (edge.to.startsWith("end")) nodes.add(edge.to);
    if (nodes.has(edge.to)) edges.add(edge.id);
  }
  const reachedEnd = inferred.current.startsWith("end") && nodes.has(inferred.current);
  const current = reachedEnd
    ? inferred.current
    : (here ?? (nodes.has(inferred.current) ? inferred.current : start));
  return { nodes, edges, current, partial: inferred.partial || inferred.edges.size !== edges.size };
}

export function searchPassages(map: StoryMap, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const exact: Passage[] = [];
  const titles: Passage[] = [];
  const body: Passage[] = [];
  for (const n of map.nodes) {
    const title = n.name.toLowerCase();
    if (title === term) exact.push(n);
    else if (title.includes(term)) titles.push(n);
    else if (n.body.includes(term)) body.push(n);
  }
  return exact.concat(titles, body);
}

export const nodeWidth = 206;
export const nodeHeight = 86;

// Dagre walks entire ranks recursively. Bound the input before layout, including
// dense drafts where thousands of choices can share just two passages.
export function needsFocus(map: StoryMap) {
  return map.nodes.length > 100 || map.edges.length > 120;
}

export function arrangeStoryGraph(
  story: StoryMap,
  horizontal: boolean,
  focus = story.entry,
  page = 0,
) {
  const focused = needsFocus(story);
  const pageSize = 8;
  const adjacent = focused
    ? story.edges.filter((e) => e.from === focus || e.to === focus)
    : story.edges;
  const pages = focused ? Math.max(1, Math.ceil(adjacent.length / pageSize)) : 1;
  const index = Math.min(page, pages - 1);
  const visible = focused ? adjacent.slice(index * pageSize, (index + 1) * pageSize) : adjacent;
  const ids = new Set([focus]);
  for (const e of visible) {
    ids.add(e.from);
    ids.add(e.to);
  }
  const nodesInView = focused ? story.nodes.filter((n) => ids.has(n.id)) : story.nodes;
  const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  g.setGraph({
    rankdir: horizontal ? "LR" : "TB",
    ranksep: 54,
    nodesep: 44,
    edgesep: 26,
    marginx: 26,
    marginy: 26,
    ranker: "tight-tree",
  });
  for (const n of nodesInView) g.setNode(n.id, { width: nodeWidth, height: nodeHeight });
  for (const edge of visible) {
    const content = Math.max(edge.choice.length, edge.condition.length);
    g.setEdge(
      edge.from,
      edge.to,
      {
        labelpos: "c",
        width: content ? Math.min(176, content * 14 + 32) : 0,
        height: !content ? 0 : edge.condition && edge.choice ? 46 : 30,
      },
      edge.id,
    );
  }
  layout(g);
  const nodes = nodesInView.map((n) => {
    const { x, y } = g.node(n.id);
    return { ...n, x: x!, y: y! };
  });
  const edges = visible.map((e) => {
    const { points, x, y, width } = g.edge(e.from, e.to, e.id);
    return { ...e, points: points!, x, y, width };
  });
  return {
    nodes, edges, width: g.graph().width!, height: g.graph().height!,
    focused, pages, index, total: adjacent.length,
  };
}
