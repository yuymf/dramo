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
import {
  buildRequest,
  requestReview,
  reviewSections,
  type ReviewScope,
  type verifiedNotes,
} from "@/lib/game/reviewAI";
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

function Routes({
  audit,
  locate,
  replay,
  review,
}: {
  audit: Audit;
  locate: Locate;
  replay: PlayRoute;
  review: (scope: ReviewScope) => void;
}) {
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
      {routes.map((route, i) => {
        const transcript = audit.transcripts[audit.routes.indexOf(route)];
        return (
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
                {transcript && (
                  <button onClick={() => review(transcript)}>
                    <Sparkles />
                    审查此路线
                  </button>
                )}
                <button
                  onClick={() => downloadRoutes(audit, [route], "dramo-" + route.seed + "-" + (i + 1))}
                >
                  <Download />
                  导出此路线
                </button>
              </div>
            </div>
          </article>
        );
      })}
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

function RemoteReview({
  doc,
  locate,
  audit,
  scope,
  onScope,
}: {
  doc: Manuscript;
  locate: Locate;
  audit?: Audit | null;
  scope?: ReviewScope;
  onScope: (scope?: ReviewScope) => void;
}) {
  const installed = !!document.querySelector('meta[name="dramo-local"][content="lmstudio"]');
  const [local, setLocal] = useState(installed);
  const [models, setModels] = useState<{ id: string; name: string; loaded: boolean }[]>([]);
  const [connection, setConnection] = useState("");
  const [refresh, reload] = useState(0);
  const [focus, setFocus] = useState("");
  const sections = useMemo(() => reviewSections(doc.source), [doc.source]);
  const isRoute = Array.isArray(scope);
  const options: ReviewScope[] = [...sections, ...(audit?.transcripts.filter((t) => t !== null) ?? [])];
  const selected = scope ? options.indexOf(scope) : -1;
  const expired = scope !== undefined && selected === -1;
  const routeIndex = isRoute && audit ? audit.transcripts.indexOf(scope) : -1;
  const route = audit?.routes[routeIndex];
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const [includeNotes, setIncludeNotes] = useState(false);
  const [approved, setApproved] = useState(false);
  const [results, setResults] = useState<ReturnType<typeof verifiedNotes>>();
  const [problem, setProblem] = useState("");
  const [running, setRunning] = useState(false);
  const job = useRef<AbortController | null>(null);
  const payload = useMemo(
    () => buildRequest(doc, model, includeNotes, scope, focus),
    [doc, model, includeNotes, scope, focus],
  );
  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    setConnection("正在连接 LM Studio…");
    setModel("");
    setModels([]);
    fetch("/local/models", { signal: controller.signal, credentials: "omit", redirect: "error" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const list: { id: string; name: string; loaded: boolean }[] = await res.json();
        if (controller.signal.aborted) return;
        setModels(list);
        setModel((list.find((m) => m.loaded) ?? list[0])?.id ?? "");
        setConnection(list.length ? "" : "LM Studio 里还没有对话模型，请先下载模型。");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setConnection("未连上 LM Studio，请确认本机 1234 端口的服务已启动。");
      });
    return () => controller.abort();
  }, [local, refresh]);

  useEffect(() => {
    setResults(undefined);
    setProblem("");
    setApproved(false);
    setRunning(false);
    return () => {
      job.current?.abort();
      job.current = null;
    };
  }, [payload, url, local]);

  async function send() {
    if (expired || (!local && !approved) || running || !doc.source.trim()) return;
    const request = new AbortController();
    job.current = request;
    setRunning(true);
    setApproved(false);
    setResults(undefined);
    setProblem("");
    const timer = window.setTimeout(() => request.abort("timeout"), local ? 180000 : 60000);
    try {
      const notes = await requestReview(local ? null : url, key, payload, doc.source, request.signal);
      if (!request.signal.aborted) setResults(notes);
    } catch (error) {
      if (request.signal.aborted) {
        if (request.signal.reason === "timeout") setProblem("等待回复超时，请缩小范围后重试。");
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
          检查人物动机、时间顺序和任务奖励。遇到互斥分支，建议选择一条试玩路线。请结合原文核实模型的判断。
        </p>
        <fieldset disabled={running}>
          {installed ? (
            <div className="rv-tabs">
              <button
                aria-pressed={local}
                onClick={() => {
                  if (!local) {
                    setLocal(true);
                    setKey("");
                    setModel("");
                  }
                }}
              >
                本机模型
              </button>
              <button
                aria-pressed={!local}
                onClick={() => {
                  if (local) {
                    setLocal(false);
                    setModel("");
                  }
                }}
              >
                自定义接口
              </button>
            </div>
          ) : (
            <a
              className="rv-local-link"
              href="https://github.com/yuymf/dramo/blob/main/docs/local-game.md"
              target="_blank"
              rel="noreferrer"
            >
              想让稿件留在电脑上？安装本机版 <ArrowUpRight />
            </a>
          )}
          {local ? (
            <div className="rv-device">
              <div className="rv-device-head">
                <strong>LM Studio</strong>
                <button onClick={() => reload((n) => n + 1)}>刷新模型</button>
              </div>
              {connection ? (
                <p role="status">{connection}</p>
              ) : (
                <select
                  aria-label="本机模型名称"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.loaded ? " · 已加载" : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <>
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
            </>
          )}
          <label>
            审查范围
            <select
              aria-label="审查范围"
              value={expired ? -2 : selected}
              onChange={(e) => onScope(options[Number(e.target.value)])}
            >
              {expired && (
                <option disabled value={-2}>
                  稿件已变化，请重新选择
                </option>
              )}
              <option value={-1}>剧本全文</option>
              {sections.length > 0 && (
                <optgroup label="单个段落">
                  {sections.map((s, i) => (
                    <option key={s.start} value={i}>
                      {s.name} · 第 {s.start}–{s.end} 行
                    </option>
                  ))}
                </optgroup>
              )}
              {audit && options.length > sections.length && (
                <optgroup label="试玩路线">
                  {audit.transcripts.map(
                    (t, i) =>
                      t && (
                        <option key={i} value={options.indexOf(t)}>
                          路线 {i + 1} ·{" "}
                          {audit.routes[i].path.map((s) => s.label).join(" → ") || audit.routes[i].text}
                        </option>
                      ),
                  )}
                </optgroup>
              )}
            </select>
            {route && (
              <small className="rv-trace">
                {route.path.map((s) => s.label).join(" → ") || route.text}
              </small>
            )}
          </label>
          <label>
            重点核对（可选）
            <input
              value={focus}
              maxLength={300}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="例如，交付任务后的报酬与承诺一致吗？"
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
          {local ? "本机审查" : "发送前确认"}
        </h3>
        {expired ? (
          <p role="status">之前的审查范围已失效，请重新选择段落或路线。</p>
        ) : (
          <>
            <p>
              将
              {isRoute
                ? "这条路线中玩家看过的台词、旁白和已选选项"
                : scope
                  ? "所选段落（含注释）"
                  : "剧本全文（含注释）"}
              {includeNotes ? "和全部笔记、设定条目" : ""}
              {local
                ? "交给这台电脑上的 LM Studio。首次加载模型可能需要一点时间。"
                : "直接发送给指定服务。接口需允许跨域请求，可能产生费用。建议使用限额临时密钥。"}
            </p>
            <details>
              <summary>
                预览请求正文 ·{" "}
                {isRoute
                  ? scope.length
                  : scope
                    ? scope.end - scope.start + 1
                    : doc.source.split("\n").length}{" "}
                行剧本
              </summary>
              <pre>{JSON.stringify(payload, null, 2)}</pre>
            </details>
            {!local && (
              <label className="rv-check">
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={running}
                  onChange={(e) => setApproved(e.target.checked)}
                />
                我已核对发送内容和接口地址
              </label>
            )}
            {running ? (
              <button onClick={() => job.current?.abort()}>停止等待</button>
            ) : (
              <button
                className="rv-send"
                disabled={(!local && (!approved || !url.trim())) || !model.trim() || !doc.source.trim()}
                onClick={send}
              >
                <Send />
                {local ? "开始本机审查" : "发送审查"}
              </button>
            )}
            <div role="status">
              {running && "正在等待模型回复…"}
              {problem && <p className="rv-error">{problem}</p>}
              {results &&
                (results.notes.length
                  ? "已核对 " + results.notes.length + " 条建议的引文。"
                  : "模型未报告问题，仍建议试玩确认。")}
              {!!results?.skipped && <p>另有 {results.skipped} 条建议无法核对，已略过。</p>}
            </div>
          </>
        )}
      </div>
      {!expired && !!results?.notes.length && (
        <Findings notes={results.notes} source={doc.source} locate={locate} />
      )}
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
  const [scope, setScope] = useState<ReviewScope>();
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
              <Routes
                audit={audit}
                locate={locate}
                replay={replay}
                review={(transcript) => {
                  setScope(transcript);
                  setTab("AI 审查");
                }}
              />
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
        <RemoteReview doc={doc} locate={locate} scope={scope} onScope={setScope} audit={audit} />
      </div>
    </section>
  );
}
