"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Download,
  ListChecks,
  LockKeyhole,
  Play,
  Route,
  Send,
  Sparkles,
} from "lucide-react";
import type { Manuscript } from "@/lib/game/project";
import type { Preview, Replay } from "@/lib/game/engine";
import type { Audit, Change, Note } from "@/lib/game/review";
import { limits, routeReport } from "@/lib/game/reviewRoutes";
import { buildRequest, requestReview } from "@/lib/game/reviewAI";
import "./review.css";

type PlayRoute = (route: Replay) => void;
type Locate = (line: number) => void;

function useAudit(source: string, ready: boolean) {
  const [audit, setAudit] = useState<Audit | null>();
  useEffect(() => {
    setAudit(undefined);
    if (!source.trim() || !ready) return;
    const job = new Worker(new URL("../../lib/game/review.worker.ts", import.meta.url));
    const timer = window.setTimeout(() => finish(null), 6000);
    function finish(result: Audit | null) {
      window.clearTimeout(timer);
      job.terminate();
      setAudit(result);
    }
    job.onmessage = ({ data }: MessageEvent<Audit | null>) => finish(data);
    job.onerror = () => finish(null);
    job.postMessage(source);
    return () => {
      window.clearTimeout(timer);
      job.terminate();
    };
  }, [ready, source]);
  return audit;
}

function Findings({ notes, locate, source }: { notes: Note[]; locate: Locate; source: string }) {
  const lines = source.split("\n");
  return (
    <ol className="rv-findings">
      {notes.map(({ line, title, detail, category }, i) => (
        <li key={i}>
          <span className="rv-category">{category}</span>
          <div>
            <h3>{title}</h3>
            <p>{detail}</p>
            {line > 0 && lines[line - 1] !== undefined && (
              <button onClick={() => locate(line)}>
                <b>第 {line} 行</b>
                <code>{lines[line - 1]}</code>
                <ArrowUpRight />
              </button>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Changes({ changes }: { changes: Change[] }) {
  return (
    <small className="rv-changes">
      {changes.length === 0 && "变量无变化"}
      {changes.map(({ name, before, after }) => (
        <code key={name}>
          {name} {before || '""'} → {after || '""'}
        </code>
      ))}
    </small>
  );
}

function downloadRoutes(audit: Audit, routes: Audit["routes"], filename: string) {
  const text = JSON.stringify(routeReport(audit, routes), null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = filename + ".routes.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Routes({ audit, locate, replay }: { audit: Audit; locate: Locate; replay: PlayRoute }) {
  const [filter, setFilter] = useState("");
  const outcomes = [...new Set(audit.routes.map((r) => r.text))];
  const selected = outcomes.includes(filter) ? filter : "";
  const routes = audit.routes.filter((route) => !selected || route.text === selected);
  const seen = new Set(audit.seen);
  return (
    <div className="rv-routes">
      <div className="rv-inline">
        <h3>路线记录</h3>
        {outcomes.length > 1 && (
          <select
            value={selected}
            aria-label="按结束文本筛选"
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">全部结束文本</option>
            {outcomes.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
        )}
        {routes.length > 0 && (
          <button onClick={() => downloadRoutes(audit, routes, "dramo")}>
            <Download />
            导出{selected ? "筛选结果" : "全部路线"} · {routes.length}
          </button>
        )}
      </div>
      <p>
        种子 {audit.seeds.join("、")}。最多 {limits.states} 个状态，每条路线最多 {limits.choicesPerRoute}{" "}
        次选择， 仅显示两次停顿间的全局变量净变化。相同记录保留首个种子，未模拟游戏传值。 导出的 JSON
        包含选项、行号、变量和结束文本，复现时需使用同一份剧本。
      </p>
      {!audit.routes.length && <p>本次探索没有走到终点。请检查循环、退出条件和运行提示。</p>}
      {routes.map((route, i) => (
        <article key={i}>
          <div className="rv-path">
            {route.opening.length > 0 && (
              <div>
                <b>开场</b>
                <Changes changes={route.opening} />
              </div>
            )}
            {route.path.length ? (
              route.path.map(({ label, line, changes }, j) => (
                <div key={j}>
                  <button onClick={() => locate(line)} disabled={!line}>
                    <span>{j + 1}</span>
                    {label}
                    {line > 0 && <b>第 {line} 行</b>}
                  </button>
                  {audit.variables.length > 0 && <Changes changes={changes} />}
                </div>
              ))
            ) : (
              <small>从开场直接结束</small>
            )}
          </div>
          <div className="rv-ending">
            <small>种子 {route.seed}</small>
            <strong>{route.text}</strong>
            {route.values.length > 0 && <small>{route.values.join("　")}</small>}
            <div className="rv-route-actions">
              <button onClick={() => replay(route)}>
                <Play />
                回放此路线
              </button>
              <button
                onClick={() => downloadRoutes(audit, [route], "dramo-" + route.seed + "-" + (i + 1))}
              >
                <Download />
                导出此路线
              </button>
            </div>
          </div>
        </article>
      ))}
      {audit.choices.length > 0 && (
        <details>
          <summary>逐项检查玩家选项</summary>
          {audit.choices.map((c) => (
            <button key={c.line} onClick={() => locate(c.line)}>
              <b>{seen.has(c.line) ? "已出现" : "未观察到"}</b>第 {c.line} 行　{c.label}
            </button>
          ))}
        </details>
      )}
    </div>
  );
}

function RemoteReview({ doc, locate }: { doc: Manuscript; locate: Locate }) {
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [includeNotes, setIncludeNotes] = useState(false);
  const [approved, setApproved] = useState(false);
  const [results, setResults] = useState<Note[]>();
  const [problem, setProblem] = useState("");
  const [running, setRunning] = useState(false);
  const job = useRef<AbortController | null>(null);
  const payload = useMemo(() => buildRequest(doc, model, includeNotes), [doc, model, includeNotes]);

  useEffect(() => {
    setResults(undefined);
    setProblem("");
    setApproved(false);
    setRunning(false);
    return () => {
      job.current?.abort();
      job.current = null;
    };
  }, [payload, url]);

  async function send() {
    if (!approved || running || !doc.source.trim()) return;
    const request = new AbortController();
    job.current = request;
    setRunning(true);
    setApproved(false);
    setResults(undefined);
    setProblem("");
    const timer = window.setTimeout(() => request.abort("timeout"), 60000);
    try {
      const notes = await requestReview(url, key, payload, doc.source, request.signal);
      if (!request.signal.aborted) setResults(notes);
    } catch (error) {
      if (request.signal.aborted) {
        if (request.signal.reason === "timeout") setProblem("等待回复超过 60 秒，已停止等待。");
      } else setProblem(error instanceof Error ? error.message : "审查请求失败。");
    } finally {
      window.clearTimeout(timer);
      if (job.current === request) {
        job.current = null;
        setRunning(false);
      }
    }
  }

  return (
    <div className="rv-remote">
      <div>
        <h3>核对人物与剧情逻辑</h3>
        <p>
          检查角色动机、时间顺序、任务奖励和互斥结局。每条模型建议都要匹配原文行号，判断仍需作者核实。
        </p>
        <fieldset disabled={running}>
          <label>
            接口地址
            <input
              type="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://…/v1/chat/completions"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setKey("");
              }}
            />
          </label>
          <label>
            模型名称
            <input
              autoComplete="off"
              placeholder="填写服务支持的模型 ID"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </label>
          <label>
            API 密钥
            <input
              type="password"
              autoComplete="off"
              placeholder="仅存于本页内存，可留空"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setApproved(false);
              }}
            />
          </label>
          <label className="rv-check">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
            />
            附带大纲、角色和世界设定
          </label>
        </fieldset>
      </div>
      <div>
        <h3>
          <LockKeyhole />
          发送前确认
        </h3>
        <p>
          浏览器会直接把{includeNotes ? "全文和全部笔记、条目" : "剧本全文（含注释）"}
          发送给你填写的服务。接口需允许跨域请求，可能产生费用。建议使用本机服务或限额临时密钥。
        </p>
        <details>
          <summary>预览请求正文 · {doc.source.length} 字符的剧本</summary>
          <pre>{JSON.stringify(payload, null, 2)}</pre>
        </details>
        <label className="rv-check">
          <input
            type="checkbox"
            checked={approved}
            disabled={running}
            onChange={(e) => setApproved(e.target.checked)}
          />
          我已核对发送内容和接口地址
        </label>
        {running ? (
          <button onClick={() => job.current?.abort()}>停止等待</button>
        ) : (
          <button
            className="rv-send"
            disabled={!approved || !url.trim() || !model.trim() || !doc.source.trim()}
            onClick={send}
          >
            <Send />
            发送审查
          </button>
        )}
        <div role="status">
          {running && "正在等待模型回复…"}
          {problem && <p className="rv-error">{problem}</p>}
          {results && (results.length ? "收到 " + results.length + " 条建议" : "模型未报告问题。")}
        </div>
      </div>
      {!!results?.length && <Findings notes={results} source={doc.source} locate={locate} />}
    </div>
  );
}

export function StoryReview({
  doc,
  locate,
  preview,
  replay,
}: {
  doc: Manuscript;
  locate: Locate;
  preview: Preview;
  replay: PlayRoute;
}) {
  const [tab, setTab] = useState("本地检查");
  const audit = useAudit(doc.source, !!preview.json && !preview.error);
  const messages = preview.error ? preview.error.split("\n") : (preview.warnings ?? []);
  const notes: Note[] = messages.map((message) => ({
    category: preview.error ? "错误" : "提示",
    title: preview.error ? "请先修复试玩错误" : "Ink 编译提示",
    detail: message,
    line: Number(message.match(/line (\d+)/i)?.[1] ?? 0),
  }));
  if (audit) notes.push(...audit.notes);
  return (
    <section className="rv" aria-label="剧情审查">
      <header>
        <h2>剧情审查</h2>
        <div className="rv-tabs">
          {(
            [
              ["本地检查", ListChecks],
              ["路线记录", Route],
              ["AI 审查", Sparkles],
            ] as const
          ).map(([name, Icon]) => (
            <button key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>
              <Icon />
              {name}
            </button>
          ))}
        </div>
      </header>
      <div className="rv-content" hidden={tab === "AI 审查"}>
        {!doc.source.trim() ? (
          <p>先在剧本里写下第一段对白或插入一个分支。</p>
        ) : preview.error ? (
          <Findings notes={notes} source={doc.source} locate={locate} />
        ) : !audit ? (
          <p role="status">
            {audit === null ? "探索中断，请检查死循环或过长的连续输出。" : "正在本机逐条试玩…"}
          </p>
        ) : (
          <>
            <div className="rv-summary">
              <div>
                <h3>
                  {notes.length || audit.partial ? <CircleAlert /> : <CheckCircle2 />}
                  {notes.length
                    ? notes.length + " 处需要核对"
                    : audit.partial
                      ? "部分路线尚未检查"
                      : "本轮未发现明显问题"}
                </h3>
                <p>
                  本机试玩了 {audit.states} 个状态{audit.randomized && "，使用 3 个固定随机种子"}。
                  {audit.partial ? "部分路线因运行限制未完成。" : "仅覆盖本次出现的选项。"}
                  {audit.dynamic && "检测到动态跳转，已跳过静态可达性判定。"}
                </p>
              </div>
              <dl>
                <div>
                  <dt>出现的选项</dt>
                  <dd>
                    {audit.seen.length}
                    <small> / {audit.choices.length}</small>
                  </dd>
                </div>
                <div>
                  <dt>结束记录</dt>
                  <dd>{audit.routes.length}</dd>
                </div>
              </dl>
            </div>
            {tab === "路线记录" ? (
              <Routes audit={audit} locate={locate} replay={replay} />
            ) : (
              <>
                {!!notes.length && <Findings notes={notes} source={doc.source} locate={locate} />}
                <div className="rv-index">
                  <h3>选项与条件</h3>
                  {audit.choices.length ? (
                    audit.choices.map(({ line, label }) => (
                      <button key={line} onClick={() => locate(line)}>
                        <small>第 {line} 行</small>
                        <code>{label}</code>
                        <span>{audit.seen.includes(line) ? "已出现" : "未观察到"}</span>
                        <ArrowUpRight />
                      </button>
                    ))
                  ) : (
                    <p>没有找到玩家选项。</p>
                  )}
                </div>
                <div className="rv-inline">
                  <h3>全局变量</h3>
                  {audit.variables.length ? (
                    audit.variables.map(({ line, label }) => (
                      <button key={line} onClick={() => locate(line)}>
                        {label}
                        <ArrowUpRight />
                      </button>
                    ))
                  ) : (
                    <p>未声明 VAR 变量。</p>
                  )}
                </div>
                <small>
                  本地分析不发送稿件。按开场探索，最多 {limits.states} 个状态、每条路线{" "}
                  {limits.choicesPerRoute}
                  次选择。宿主传值、随机和动态跳转会影响实际结果。
                </small>
              </>
            )}
          </>
        )}
      </div>
      <div className="rv-content" hidden={tab !== "AI 审查"}>
        <RemoteReview doc={doc} locate={locate} />
      </div>
    </section>
  );
}
