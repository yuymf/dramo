"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { Point } from "@dagrejs/dagre";
import {
  ArrowUpRight,
  CircleAlert,
  Compass,
  Flag,
  GitBranch,
  LocateFixed,
  Maximize,
  Minus,
  Play,
  Plus,
  Search,
  Split,
  MoveHorizontal,
  MoveVertical,
  X,
} from "lucide-react";
import type { Jump } from "@/lib/game/engine";
import {
  arrangeStoryGraph,
  buildStoryGraph,
  needsFocus,
  nodeHeight,
  nodeWidth,
  playedRoute,
  searchPassages,
  type Passage,
} from "@/lib/game/graph";
import "./graph.css";

// Round the routed bends without cutting across the next passage.
function curve(points: Point[]) {
  const start = points[0];
  const last = points[points.length - 1];
  let d = "M" + start.x + " " + start.y;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i],
      q = points[i + 1];
    d += " Q" + p.x + " " + p.y + " " + (p.x + q.x) / 2 + " " + (p.y + q.y) / 2;
  }
  return d + " L" + last.x + " " + last.y;
}

function PassageList({ items, children }: {
  items: Passage[];
  children: (node: Passage) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const count = Math.ceil(items.length / 20);
  const current = Math.min(page, count - 1);
  if (!count) return null;
  return (
    <>
      {count > 1 && (
        <div className="sm-pages">
          <button disabled={!current} onClick={() => setPage(current - 1)}>上一页</button>
          {current + 1} / {count}
          <button disabled={current + 1 === count} onClick={() => setPage(current + 1)}>下一页</button>
        </div>
      )}
      {items.slice(current * 20, (current + 1) * 20).map(children)}
    </>
  );
}

type Props = {
  source: string;
  jumps?: Jump[];
  path: string[];
  visited?: number[];
  currentKnot?: string;
  onPlay?: (knot: string) => void;
  locate: (line: number) => void;
};

export function StoryGraph({ source, jumps, path, visited, currentKnot, locate, onPlay }: Props) {
  const uid = useId().replace(/:/g, "");
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [horizontal, setHorizontal] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState("");
  const [page, setPage] = useState(0);
  const [showIssues, setShowIssues] = useState(false);
  const map = useMemo(() => buildStoryGraph(source, jumps), [source, jumps]);
  const active = useMemo(
    () => playedRoute(map, path, visited, currentKnot),
    [map, path, visited, currentKnot],
  );
  const byId = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const current = byId.get(active.current)!;
  const selected = byId.get(selection);
  const focus = needsFocus(map) ? (selected ?? current) : byId.get(map.entry)!;
  const diagram = useMemo(
    () => arrangeStoryGraph(map, horizontal, focus.id, page),
    [map, horizontal, focus.id, page],
  );
  const fit = Math.min(1.16, size.width / diagram.width, size.height / diagram.height);
  const scale = zoom ?? Math.max(0.36, fit);
  const width = diagram.width * scale,
    height = diagram.height * scale;
  const issues = useMemo(() => map.nodes.filter((n) => n.detached || n.missing), [map]);
  const matches = useMemo(() => source.trim() ? searchPassages(map, query) : [], [map, query, source]);
  const hits = useMemo(() => new Set(matches.map((n) => n.id)), [matches]);
  const related = selected
    ? diagram.edges.filter((e) => e.from === selection || e.to === selection)
    : [];
  const displayName = (id: string) => byId.get(id)?.name;

  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height)
        setSize({ width: contentRect.width, height: contentRect.height });
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  function center(node: Passage, nextPage = 0) {
    const targetScale = Math.max(scale, 0.88);
    setPage(nextPage);
    setSelection(node.id);
    setZoom(targetScale);
    setShowIssues(false);
    requestAnimationFrame(() => {
      const view = canvas.current;
      // A full-text hit may be outside the previous neighborhood. Read its
      // position only after React has mounted the newly arranged passages.
      const card = view?.querySelector<HTMLElement>(`[data-passage="${node.id}"]`);
      if (view && card)
        view.scrollTo(
          card.offsetLeft * targetScale - view.clientWidth / 2,
          card.offsetTop * targetScale - view.clientHeight / 2,
        );
    });
  }
  function changeZoom(delta: number) {
    const view = canvas.current!;
    const x = (view.scrollLeft + Math.min(view.clientWidth, width) / 2) / scale;
    const y = (view.scrollTop + Math.min(view.clientHeight, height) / 2) / scale;
    const next = Math.min(2, Math.max(Math.min(scale, 0.15), scale * delta));
    setZoom(next);
    requestAnimationFrame(() =>
      view.scrollTo(x * next - view.clientWidth / 2, y * next - view.clientHeight / 2),
    );
  }

  return (
    <section className="story-map" aria-label="剧情树">
      <div className="sm-tools">
        <label>
          <Search aria-hidden />
          <input
            type="search"
            value={query}
            placeholder="搜索段落或对白"
            aria-label="搜索剧情树"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && !e.nativeEvent.isComposing && matches.length)
                center(matches[(matches.findIndex((n) => n.id === selection) + 1) % matches.length]);
            }}
          />
          {query && <span>{matches.length}</span>}
        </label>
        <button title="定位当前试玩段落" aria-label="定位试玩" disabled={!source.trim()} onClick={() => center(current)}>
          <LocateFixed />
          <span>定位试玩</span>
        </button>
        <button
          aria-label={horizontal ? "纵向排列" : "横向排列"}
          title={horizontal ? "纵向排列" : "横向排列"}
          onClick={() => {
            setHorizontal(!horizontal);
            setZoom(null);
          }}
        >
          {horizontal ? <MoveVertical /> : <MoveHorizontal />}
        </button>
        <div className="sm-scale">
          <button aria-label="缩小" onClick={() => changeZoom(0.8)} disabled={scale <= 0.15}>
            <Minus />
          </button>
          <button title="恢复实际大小" aria-label="恢复实际大小" onClick={() => changeZoom(1 / scale)}>
            {Math.round(scale * 100)}%
          </button>
          <button aria-label="放大" onClick={() => changeZoom(1.25)} disabled={scale >= 2}>
            <Plus />
          </button>
          <button title="适应画布" aria-label="适应画布" onClick={() => setZoom(fit || 1)}>
            <Maximize />
          </button>
        </div>
      </div>
      {diagram.focused && (
        <div className="sm-focus">
          <span>相邻路线</span>
          <strong title={focus.name}>{focus.name}</strong>
          <span>共 {diagram.total} 条</span>
          {diagram.pages > 1 && (
            <>
              <button disabled={!diagram.index} onClick={() => center(focus, diagram.index - 1)}>上一页</button>
              <span>{diagram.index + 1} / {diagram.pages}</span>
              <button disabled={diagram.index + 1 === diagram.pages} onClick={() => center(focus, diagram.index + 1)}>下一页</button>
            </>
          )}
        </div>
      )}
      <div className="sm-stage">
        <div
          className="sm-canvas"
          ref={canvas}
          tabIndex={0}
          aria-label="剧情路线画布，可滚动或拖动"
          onPointerDown={(e) => {
            if (e.button !== 0 || e.pointerType === "touch" || (e.target as Element).closest("button"))
              return;
            const view = e.currentTarget;
            drag.current = { x: view.scrollLeft + e.clientX, y: view.scrollTop + e.clientY };
            view.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current)
              e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          {source.trim() ? (
            <div className="sm-frame" style={{ width, height }}>
              <div
                className="sm-plane"
                style={{
                  width: diagram.width,
                  height: diagram.height,
                  transform: "scale(" + scale + ")",
                }}
              >
                <svg aria-hidden className="sm-lines" viewBox={`0 0 ${diagram.width} ${diagram.height}`}>
                  <defs>
                    {["plain", "played", "near", "broken"].map((tone) => (
                      <marker
                        key={tone}
                        id={uid + tone}
                        className={"sm-" + tone}
                        viewBox="0 0 10 10"
                        refX="10"
                        refY="5"
                        markerWidth="7"
                        markerHeight="7"
                        orient="auto-start-reverse"
                      >
                        <path d="M0 0 L10 5 L0 10 L2 5 Z" fill="currentColor" />
                      </marker>
                    ))}
                  </defs>
                  {diagram.edges.map((e) => {
                    const tone = e.to.startsWith("missing")
                      ? "broken"
                      : active.edges.has(e.id)
                        ? "played"
                        : related.includes(e)
                          ? "near"
                          : "plain";
                    return (
                      <path
                        key={e.id}
                        className={"sm-" + tone}
                        d={curve(e.points)}
                        markerEnd={`url(#${uid + tone})`}
                      />
                    );
                  })}
                </svg>
                {diagram.edges.map((e) =>
                  e.width ? (
                    <button
                      key={e.id}
                      className="sm-route"
                      data-played={active.edges.has(e.id)}
                      style={{ left: e.x, top: e.y, width: e.width }}
                      title={[e.choice, e.condition, "查看第 " + e.line + " 行"]
                        .filter(Boolean)
                        .join(" · ")}
                      onClick={() => locate(e.line)}
                    >
                      {e.choice && <span>{e.choice}</span>}
                      {e.condition && <small>若 {e.condition}</small>}
                    </button>
                  ) : null,
                )}
                {diagram.nodes.map((n) => {
                  const isEntry = n.id === map.entry;
                  const count = map.outgoing.get(n.id)?.length ?? 0;
                  const kind = n.missing
                    ? "目标缺失"
                    : n.detached
                      ? "未连通"
                      : n.ending
                        ? "结局"
                        : isEntry
                          ? "开场"
                          : count > 1
                            ? "分支"
                            : "段落";
                  const Icon =
                    n.missing || n.detached
                      ? CircleAlert
                      : n.ending
                        ? Flag
                        : isEntry
                          ? Compass
                          : count > 1
                            ? Split
                            : GitBranch;
                  return (
                    <div
                      key={n.id}
                      className="sm-passage"
                      data-issue={n.missing || n.detached}
                      data-end={n.ending}
                      data-passage={n.id}
                      data-hit={hits.has(n.id)}
                      data-selected={n.id === selection}
                      data-played={active.nodes.has(n.id)}
                      data-current={n.id === current.id}
                      style={{ left: n.x, top: n.y, width: nodeWidth, height: nodeHeight }}
                    >
                      <button
                        className="sm-scene"
                        onClick={() => {
                          setShowIssues(false);
                          if (diagram.focused) center(n, n.id === focus.id ? diagram.index : 0);
                          else setSelection(n.id === selection ? "" : n.id);
                        }}
                        aria-pressed={selection === n.id}
                        aria-label={n.name + "，" + kind}
                        title={n.name + " · " + n.excerpt}
                      >
                        <small>
                          <Icon /> {kind} {n.id === current.id && jumps && " · 试玩中"}
                        </small>
                        <strong>{n.name}</strong>
                        <span>
                          {n.excerpt ||
                            (n.missing ? "点击行号检查跳转" : count ? count + " 条路线" : "暂无对白")}
                        </span>
                      </button>
                      <button
                        className="sm-line"
                        aria-label={`打开${n.name}第 ${n.line} 行`}
                        title="在剧本中打开"
                        onClick={() => locate(n.line)}
                      >
                        {n.line}
                        <ArrowUpRight />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <button className="sm-empty" onClick={() => locate(1)}>
              <GitBranch />
              先写下第一段剧情
              <ArrowUpRight />
            </button>
          )}
        </div>
        {query && (
          <div className="sm-results">
            {!matches.length && <span>没有匹配的段落</span>}
            <PassageList items={matches} key={query}>
              {(n) => (
                <button
                  key={n.id}
                  onClick={() => {
                    center(n);
                    setQuery("");
                  }}
                >
                  {n.name}
                  <small>第 {n.line} 行</small>
                </button>
              )}
            </PassageList>
          </div>
        )}
      </div>
      {selected && !showIssues && (
        <div className="sm-detail">
          <div className="sm-row">
            <strong>{selected.name}</strong>
            {onPlay &&
              jumps &&
              selected.id.startsWith("p") &&
              selected.id !== "p0" &&
              !source.split("\n")[selected.line - 1]?.includes("(") && (
                <button
                  className="sm-run"
                  title="从此段重开，变量使用初始值"
                  onClick={() => onPlay(selected.name)}
                >
                  <Play />
                  从此处试玩
                </button>
              )}
            <button onClick={() => locate(selected.line)}>
              查看第 {selected.line} 行 <ArrowUpRight />
            </button>
            <button aria-label="关闭段落详情" onClick={() => {
              setSelection("");
              setPage(0);
            }}>
              <X />
            </button>
          </div>
          {selected.excerpt && <p>{selected.excerpt}</p>}
          {related.map((e) => (
            <button key={e.id} onClick={() => locate(e.line)}>
              {displayName(e.from)} → {displayName(e.to)} {e.choice && " · " + e.choice}{" "}
              {e.condition && " （" + e.condition + "）"} <small>第 {e.line} 行</small>
            </button>
          ))}
        </div>
      )}
      {showIssues && (
        <div className="sm-detail">
          <p>
            {jumps
              ? "未连通只表示没有查到从开场出发的直接路线。条件和动态跳转请结合试玩核对。"
              : "当前依据正文预览，请先检查编译提示。"}
          </p>
          {map.dynamic && <p>稿件含有动态或段内跳转，图中只显示可识别的段落连线。</p>}
          <PassageList items={issues}>
            {(n) => (
              <button key={n.id} onClick={() => center(n)}>
                <CircleAlert /> {n.name} · {n.missing ? "找不到目标段落" : "未发现直接路线"}{" "}
                <small>第 {n.line} 行</small>
              </button>
            )}
          </PassageList>
        </div>
      )}
      <div className="sm-footer">
        <span>{source.trim() ? map.nodes.filter((n) => !n.missing).length : 0} 个节点</span>
        <span>
          <Flag />
          {map.nodes.filter((n) => n.ending).length} 个结局
        </span>
        <span className="sm-key">
          {jumps ? (active.partial ? "部分试玩路径" : "试玩路径") : "正文预览"}
        </span>
        <button
          aria-expanded={showIssues}
          data-alert={!!issues.length}
          onClick={() => setShowIssues(!showIssues)}
        >
          <CircleAlert />
          {issues.length ? issues.length + " 处待核对" : "路线说明"}
        </button>
      </div>
    </section>
  );
}
