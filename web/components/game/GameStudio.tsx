"use client";

import { sceneExits } from "@/lib/game/scene";
import { NewGame } from "./NewGame";
import { WriteScene } from "./WriteScene";
import { StoryGraph } from "./StoryGraph";
import { WorldBook } from "./WorldBook";
import { StoryReview } from "./StoryReview";
import { entriesForLine } from "@/lib/game/world";
import { useEffect, useRef, useState } from "react";
import {
  Download,
  FilePlus2,
  FolderOpen,
  GitBranch,
  Play,
  Upload,
  PenLine,
  X,
  LibraryBig,
  Network,
  ScanSearch,
  ListTree,
  Map,
  Users,
  BookOpen,
  HardDrive,
  NotebookPen,
  GitFork,
  ArrowUpRight,
} from "lucide-react";
import { EditorView } from "@codemirror/view";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  activeKey,
  library,
  newKey,
  readFile,
  sample,
  sections,
  snippets,
  type Manuscript,
  type Section,
} from "@/lib/game/project";
import { InkEditor } from "./InkEditor";
import { Preview } from "./Preview";
import { usePlayer } from "./usePlayer";

type Draft = { key: string; doc: Manuscript; raw: string | null };

function download(filename: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: filename.endsWith(".ink") ? "text/plain" : "application/json" }),
  );
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function GameStudio({
  home = "/",
  initial = sample,
  initialNotice = "",
}: {
  home?: string;
  initial?: Manuscript;
  initialNotice?: string;
}) {
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const current = useRef<Draft | null>(null);
  const [unsaved, setUnsaved] = useState("");
  const [notice, setNotice] = useState(initialNotice);
  const [projects, setProjects] = useState<Draft[]>([]);
  const [unreadable, setUnreadable] = useState<{ key: string; raw: string }[]>([]);
  const file = useRef<HTMLInputElement>(null);

  function save(next: Draft) {
    try {
      if (localStorage.getItem(next.key) !== next.raw) {
        next = { key: newKey(), doc: { ...next.doc, title: next.doc.title + "（副本）" }, raw: null };
        setNotice("原稿在其他窗口发生变化，本次编辑已另存为副本。");
      }
      const raw = JSON.stringify(next.doc);
      localStorage.setItem(next.key, raw);
      next = { ...next, raw };
      localStorage.setItem(activeKey, next.key);
      setUnsaved("");
    } catch {
      setUnsaved("未能保存到此浏览器，请立即导出工程备份。");
    }
    current.current = next;
    setDraft(next);
  }

  useEffect(() => {
    if (current.current) return;
    try {
      const key = localStorage.getItem(activeKey);
      const raw = key && localStorage.getItem(key);
      if (key && raw) {
        current.current = { key, raw, doc: readFile(key, raw) };
        setDraft(current.current);
        return;
      }
    } catch {
      setNotice("无法读取上次的工程，已打开示例。");
    }
    save({ key: newKey(), doc: initial, raw: null });
  }, [initial]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  if (!draft) return <main className="game-loading">正在打开本机剧本…</main>;
  const { doc } = draft;
  function open(next: Draft) {
    if (unsaved && !window.confirm("当前修改未保存。确认已备份并离开？")) return;
    setNotice("");
    save(next);
  }
  const edit = (patch: Partial<Manuscript>) => {
    const prev = current.current!;
    save({ ...prev, doc: { ...prev.doc, ...patch } });
  };

  return (
    <main className="game">
      <header className="game-head">
        <a
          href={home}
          className="game-logo"
          onClick={(e) => {
            if (unsaved && !window.confirm("当前修改未保存，仍要离开？")) e.preventDefault();
          }}
        >
          <GitFork aria-hidden="true" /> DRAMO
        </a>
        <input
          aria-label="剧本标题"
          placeholder="未命名剧本"
          value={doc.title}
          onChange={(e) => edit({ title: e.target.value })}
        />
        <span className="game-status" title="仅在此浏览器保存，清理数据前请导出工程备份">
          <HardDrive />
          {unsaved ? "未保存" : "已存于此浏览器"}
        </span>
        <nav>
          <DropdownMenu
            onOpenChange={(visible) => {
              if (!visible) return;
              try {
                const { entries, damaged } = library();
                setProjects(entries);
                setUnreadable(damaged);
                if (damaged.length)
                  setNotice(`有 ${damaged.length} 份工程无法读取，可在工程菜单下载原始数据。`);
              } catch {
                setProjects([]);
                setUnreadable([]);
                setNotice("无法读取本机工程列表，请检查浏览器存储。");
              }
            }}
          >
            <DropdownMenuTrigger>
              <FolderOpen />
              工程
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-80 max-w-72 overflow-auto">
              {projects.map((p, i) => (
                <DropdownMenuItem key={p.key} onSelect={() => open(p)}>
                  {i + 1} · {p.doc.title || "未命名剧本"}
                  {draft.key === p.key ? " ✓" : ""}
                </DropdownMenuItem>
              ))}
              {unreadable.map(({ key, raw }, i) => (
                <DropdownMenuItem key={key} onSelect={() => download(key + ".json", raw)}>
                  无法读取的工程 {i + 1} · 下载原始数据
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => open({ key: newKey(), doc: sample, raw: null })}>
                创建示例副本
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button onClick={() => setCreating(true)}>
            <FilePlus2 />
            新建
          </button>
          <button onClick={() => file.current?.click()}>
            <Upload />
            导入
          </button>
          <input
            type="file"
            hidden
            ref={file}
            accept=".ink,.json"
            aria-label="导入工程或 Ink"
            onChange={async (e) => {
              const upload = e.target.files?.[0];
              e.target.value = "";
              if (!upload) return;
              try {
                const data = readFile(upload.name, await upload.text());
                open({ key: newKey(), doc: data, raw: null });
              } catch {
                setNotice("导入失败。请选择 .ink 源码或 .dramo.json 工程备份。");
              }
            }}
          />
        </nav>
      </header>
      {(unsaved || notice) && (
        <div className="game-alert" role="alert">
          {unsaved || notice}
          {!unsaved && <button onClick={() => setNotice("")}>知道了</button>}
        </div>
      )}
      {creating && (
        <NewGame
          onClose={() => setCreating(false)}
          onCreate={(doc) => {
            setCreating(false);
            open({ key: newKey(), doc, raw: null });
          }}
        />
      )}
      <Desk key={draft.key} doc={doc} edit={edit} />
    </main>
  );
}

const views = {
  source: ["剧本", PenLine],
  graph: ["剧情树", Network],
  book: ["设定库", LibraryBig],
  review: ["剧情审查", ScanSearch],
  outline: ["大纲", ListTree],
  world: ["世界观", Map],
  cast: ["角色", Users],
} as const;
type View = keyof typeof views;
const tools: View[] = ["source", "graph", "book", "review"];
const notes: Section[] = ["outline", "world", "cast"];

function Desk({ doc, edit }: { doc: Manuscript; edit: (patch: Partial<Manuscript>) => void }) {
  const [section, setSection] = useState<View>("source");
  const [entryId, setEntryId] = useState<string>();
  const [line, setLine] = useState(1);
  const [reviewOpened, setReviewOpened] = useState(false);
  const [target, setTarget] = useState("");
  const [writing, setWriting] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const editor = useRef<EditorView>(null);
  const player = usePlayer(doc.source);
  const filename = doc.title.trim().replace(/[\\/:*?"<>|]/g, "_") || "story";
  const lines = doc.source.split("\n");
  const knots = lines.flatMap((text, i) => {
    const match = text.match(/^\s*={2,}\s*([^=(/]+)/);
    return match ? [{ name: match[1].trim(), line: i + 1 }] : [];
  });
  const current = knots.filter((k) => k.line <= line).at(-1);
  const matches = entriesForLine(doc.entries, lines[line - 1] ?? "");
  const wide = section === "graph" || section === "book" || section === "review";
  function go(key: View, id?: string) {
    setPlaying(false);
    setSection(key);
    if (key === "book") setEntryId(id);
    if (key === "review") setReviewOpened(true);
  }
  function showPlayer() {
    go("source");
    if (window.matchMedia("(max-width: 790px)").matches) setPlaying(true);
  }
  function playFrom(name: string) {
    showPlayer();
    player.from(name);
  }
  function tab(key: View) {
    const [label, Icon] = views[key];
    return (
      <button key={key} aria-pressed={key === section && !playing} onClick={() => go(key)}>
        <Icon />
        {label}
        {key === "review" && player.error && <span className="game-error-dot" title="编译或试玩有误" />}
      </button>
    );
  }
  const exits = sceneExits(doc.source);
  const activeExits = exits.filter((e) => e.name === player.frame?.currentKnot);
  const incoming = player.jumps?.filter((jump) => jump.target === target);
  function locate(n: number, showLinks = false) {
    if (!showLinks) setTarget("");
    setSection("source");
    setPlaying(false);
    requestAnimationFrame(() => {
      const view = editor.current;
      if (!view) return;
      const anchor = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, n))).from;
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: "center" }),
      });
      view.focus();
    });
  }
  function insert(text: string) {
    const view = editor.current!;
    const { from, to } = view.state.selection.main;
    const block = (from > view.state.doc.lineAt(from).from ? "\n" : "") + text + "\n";
    view.dispatch({
      changes: { from, to, insert: block },
      selection: { anchor: from + block.length },
      scrollIntoView: true,
    });
    view.focus();
  }
  return (
    <>
      {writing !== undefined && (
        <WriteScene
          doc={doc}
          exits={exits}
          initialExit={writing}
          onClose={() => setWriting(undefined)}
          onInsert={(text, exit, entry) => {
            const view = editor.current!;
            const from = view.state.doc.length;
            const spacer = from ? "\n\n" : "";
            const changes = [];
            let anchor = from + spacer.length;
            if (exit) {
              const line = view.state.doc.line(exit);
              const insert = "-> " + entry;
              changes.push({ from: line.from, to: line.to, insert });
              anchor += insert.length - line.length;
            }
            changes.push({ from, insert: spacer + text + "\n" });
            go("source");
            view.dispatch({
              changes,
              selection: { anchor },
              effects: EditorView.scrollIntoView(anchor, { y: "start" }),
            });
            setWriting(undefined);
            requestAnimationFrame(() => view.focus());
          }}
        />
      )}
      <div className="game-actions">
        {playing && (
          <button className="game-toggle" onClick={() => go("source")}>
            <PenLine />
            写作
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger className="game-primary">
            <Download />
            导出
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => download(filename + ".dramo.json", JSON.stringify(doc, null, 2))}
            >
              工程备份 · 含笔记
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => download(filename + ".ink", doc.source)}>
              Ink 源码 · .ink
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!player.json || player.busy}
              onSelect={() => download(filename + ".json", player.json!)}
            >
              游戏运行包 · JSON
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div
        className="game-body"
        data-playing={playing}
        data-wide={wide}
        onKeyDownCapture={(e) => {
          if (
            !e.nativeEvent.isComposing &&
            editor.current?.hasFocus &&
            section === "source" &&
            e.key === "Enter" &&
            (e.metaKey || e.ctrlKey)
          ) {
            e.preventDefault();
            e.stopPropagation();
            if (current) playFrom(current.name);
            else {
              showPlayer();
              player.reset();
            }
          }
        }}
      >
        <aside className="game-sidebar">
          <nav className="game-tabs" aria-label="创作工具">
            {tools.map(tab)}
            <button
              className="game-mobile-play"
              aria-pressed={playing}
              onClick={() => {
                setSection("source");
                setPlaying(true);
              }}
            >
              <Play />
              试玩
            </button>
          </nav>
          <div className="game-notes">
            <h2>
              <NotebookPen />
              创作笔记
            </h2>
            {notes.map(tab)}
          </div>
          <div className="game-knots">
            <h2>
              <GitBranch />
              段落
            </h2>
            {knots.map((k) => (
              <button
                key={k.line}
                aria-pressed={target === k.name}
                onClick={() => {
                  setTarget(k.name);
                  locate(k.line, true);
                }}
              >
                <span>{k.name}</span>
                <small>{k.line}</small>
              </button>
            ))}
            {!knots.length && <p>用 === 段落名 === 标出跳转位置。</p>}
          </div>
          <a
            href="https://github.com/inkle/ink/blob/master/Documentation/WritingWithInk.md"
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen /> Ink 写作手册 <ArrowUpRight />
          </a>
        </aside>
        {section === "graph" && (
          <div className="game-tool">
            <StoryGraph
              source={doc.source}
              jumps={player.jumps}
              locate={locate}
              path={player.frame?.path ?? []}
              visited={player.frame?.visited}
              currentKnot={player.frame?.currentKnot}
              onPlay={playFrom}
            />
          </div>
        )}
        {section === "book" && (
          <div className="game-tool">
            <WorldBook
              entries={doc.entries}
              initialId={entryId}
              source={doc.source}
              onChange={(entries) => edit({ entries })}
              locate={locate}
            />
          </div>
        )}
        {reviewOpened && (
          <div className="game-tool" hidden={section !== "review"}>
            <StoryReview
              doc={doc}
              preview={player}
              locate={locate}
              replay={(route) => {
                showPlayer();
                player.replay(route);
              }}
            />
          </div>
        )}
        <section className="game-paper">
          <div className="game-source" hidden={section !== "source"}>
            <div className="game-bar">
              <button className="game-scene-button" onClick={() => setWriting(0)}>
                <GitBranch />
                写场景
              </button>
              {snippets.map(([name, text]) => (
                <button key={name} title={"在光标处插入" + name} onClick={() => insert(text)}>
                  + {name}
                </button>
              ))}
            </div>
            {target && incoming && knots.some((k) => k.name === target) && (
              <div className="game-incoming" aria-label="直接跳转来源">
                <strong>跳到「{target}」</strong>
                {incoming.length === 0 && <span>未发现直接跳转</span>}
                {incoming.map((jump, i) => (
                  <button key={i} onClick={() => locate(jump.line)}>
                    {jump.from} · 第 {jump.line} 行
                  </button>
                ))}
                <button aria-label="关闭引用" onClick={() => setTarget("")}>
                  <X />
                </button>
              </div>
            )}
            <InkEditor
              onCursor={setLine}
              initial={doc.source}
              editor={editor}
              onEdit={(source) => edit({ source })}
            />
            <footer>
              <span>第 {line} 行</span>
              <div className="game-related">
                {matches.map((entry) => (
                  <button key={entry.id} title={entry.description} onClick={() => go("book", entry.id)}>
                    <LibraryBig />
                    {entry.name}
                  </button>
                ))}
              </div>
              {current ? (
                <button
                  title="从当前段落试玩，变量使用初始值（⌘ / Ctrl + Enter）"
                  onClick={() => playFrom(current.name)}
                >
                  <Play />
                  从「{current.name}」试玩
                </button>
              ) : (
                <span>Ink · {doc.source.length} 字符</span>
              )}
            </footer>
          </div>
          {(section === "outline" || section === "world" || section === "cast") && (
            <>
              <div className="game-bar">
                <h2>{sections[section]}</h2>随工程备份，不进入运行包
              </div>
              <textarea
                aria-label={sections[section]}
                placeholder={"写下" + sections[section] + "设定…"}
                value={doc[section]}
                onChange={(e) => edit({ [section]: e.target.value })}
              />
            </>
          )}
        </section>
        <Preview
          player={player}
          locate={locate}
          extend={activeExits.length === 1 ? () => setWriting(activeExits[0].line) : undefined}
        />
      </div>
    </>
  );
}
