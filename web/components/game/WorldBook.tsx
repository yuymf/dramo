"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nanoid } from "nanoid";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  Check,
  ChevronRight,
  CircleUserRound,
  Flag,
  MapPin,
  Network,
  Pencil,
  Plus,
  ScrollText,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  entryReferences,
  parseEntries,
  removeEntry,
  unlistedSpeakers,
  worldKinds,
  type WorldEntry,
  type WorldKind,
} from "@/lib/game/world";
import "./world.css";

const icons = { 角色: CircleUserRound, 阵营: Flag, 地点: MapPin, 道具: Box, 任务: ScrollText };
const suggestions = {
  角色: "写下人物的动机、秘密、说话习惯和不能违背的原则。",
  阵营: "写下组织的立场、盟友和对手。",
  地点: "写下这里的环境、进入条件和会触发的事件。",
  道具: "写下获得方式、用途和消耗规则。",
  任务: "写下触发条件、完成目标、失败分支和奖励。",
};

type WorldProps = {
  entries: WorldEntry[];
  source: string;
  onChange: (entries: WorldEntry[]) => void;
  locate: (line: number) => void;
  initialId?: string;
};

export function WorldBook({ entries, source, onChange, locate, initialId }: WorldProps) {
  const [active, setActive] = useState(initialId);
  const [kind, setKind] = useState<WorldKind | "全部">("全部");
  const [search, setSearch] = useState("");
  const [details, setDetails] = useState(Boolean(initialId));
  const [draft, setDraft] = useState<WorldEntry>();
  const needle = search.trim().toLowerCase();
  const unlisted = useMemo(() => unlistedSpeakers(entries, source), [entries, source]);
  const speakers =
    kind === "全部" || kind === "角色"
      ? unlisted.filter((speaker) => speaker.name.toLowerCase().includes(needle))
      : [];
  const visible = entries.filter(
    (entry) =>
      (kind === "全部" || entry.kind === kind) &&
      [entry.name, ...entry.aliases, entry.description].some((field) =>
        field.toLowerCase().includes(needle),
      ),
  );
  const current = visible.find((entry) => entry.id === active) ?? visible[0];
  const countLinks = current
    ? entries.reduce(
        (count, entry) =>
          count +
          entry.links.filter((link) => link.targetId === current.id || entry.id === current.id).length,
        0,
      )
    : 0;

  function select(id: string) {
    if (!visible.some((entry) => entry.id === id)) {
      setSearch("");
      setKind("全部");
    }
    setActive(id);
    setDetails(true);
  }

  function add(name = "") {
    setDraft({
      id: nanoid(),
      kind: name !== "" || kind === "全部" ? "角色" : kind,
      name,
      description: "",
      aliases: [],
      links: [],
    });
  }

  function erase(entry: WorldEntry) {
    const impact = countLinks ? "同时移除 " + countLinks + " 条关系。" : "";
    if (!window.confirm("删除「" + entry.name + "」？" + impact + "剧本正文会保留。")) return;
    onChange(removeEntry(entries, entry.id));
    setActive(undefined);
    setDetails(false);
  }

  return (
    <section className="wb" aria-label="世界观数据库" data-details={details && !!current}>
      <div className="wb-index">
        <div className="wb-toolbar">
          <h2>
            设定库 <span>{entries.length}</span>
          </h2>
          <button className="wb-action" onClick={() => add()}>
            <Plus />
            新建条目
          </button>
        </div>
        <label className="wb-search">
          <Search />
          <input
            type="search"
            aria-label="搜索设定"
            placeholder="搜索名称、别名或设定"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="wb-filters" role="group" aria-label="按分类筛选">
          {(["全部", ...worldKinds] as const).map((k) => (
            <button key={k} aria-pressed={k === kind} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
        </div>
        <div className="wb-list">
          {!!speakers.length && (
            <details className="wb-speakers" open={!visible.length}>
              <summary>未建档的说话人（{speakers.length}）</summary>
              {speakers.map(({ name, line }) => (
                <button key={name} onClick={() => add(name)} title={"为「" + name + "」建立角色档案"}>
                  <Plus />
                  {name}
                  <small>第 {line} 行</small>
                </button>
              ))}
            </details>
          )}
          {visible.map((entry) => {
            const Icon = icons[entry.kind];
            return (
              <button
                className="wb-entry"
                key={entry.id}
                aria-pressed={entry.id === current?.id}
                onClick={() => select(entry.id)}
              >
                <Icon />
                <span>
                  <b>{entry.name}</b>
                  <small>
                    {entry.kind}
                    {entry.aliases.length ? " · " + entry.aliases.join("、") : ""}
                  </small>
                </span>
                <ChevronRight />
              </button>
            );
          })}
          {!visible.length && !speakers.length && (
            <div className="wb-empty">
              {entries.length ? (
                <>
                  没有找到符合条件的条目。
                  <button
                    onClick={() => {
                      setSearch("");
                      setKind("全部");
                    }}
                  >
                    查看全部
                  </button>
                </>
              ) : (
                <>还没有设定。先为故事里的第一位角色建档吧。</>
              )}
            </div>
          )}
        </div>
      </div>

      {current ? (
        <EntrySheet
          key={current.id}
          entries={entries}
          current={current}
          source={source}
          locate={locate}
          select={select}
          back={() => setDetails(false)}
          edit={() => setDraft(current)}
          erase={() => erase(current)}
        />
      ) : (
        <div className="wb-welcome">
          <BookOpen />
          <h3>
            {speakers.length
              ? "从对白建立角色档案"
              : entries.length
                ? "没有匹配的设定"
                : "为故事建立第一份档案"}
          </h3>
          <p>
            {speakers.length
              ? "选择左侧的说话人，补充人物设定。保存后，档案会列出正文中的引用。"
              : entries.length
                ? "试试其他名字或类别。"
                : "记下角色和地点，再用关系把它们串起来。剧本里出现的名字和别名会列在档案里。"}
          </p>
          {!entries.length && !speakers.length && (
            <button className="wb-action" onClick={() => add()}>
              <Plus />
              创建第一份档案
            </button>
          )}
        </div>
      )}

      {draft && (
        <EntryDialog
          initial={draft}
          source={source}
          entries={entries}
          close={() => setDraft(undefined)}
          save={(next) => {
            onChange(next);
            setKind("全部");
            setSearch("");
            select(draft.id);
            setDraft(undefined);
          }}
        />
      )}
    </section>
  );
}

function EntrySheet({
  current,
  entries,
  source,
  locate,
  select,
  edit,
  erase,
  back,
}: Omit<WorldProps, "onChange"> & {
  current: WorldEntry;
  select: (id: string) => void;
  edit: () => void;
  erase: () => void;
  back: () => void;
}) {
  const Icon = icons[current.kind];
  const refs = useMemo(() => entryReferences(current, source), [current, source]);
  const [all, setAll] = useState(false);
  const relations = entries.flatMap((entry) =>
    entry.links.flatMap((link) => {
      const outgoing = entry.id === current.id;
      if (!outgoing && link.targetId !== current.id) return [];
      const peer = outgoing ? entries.find((e) => e.id === link.targetId) : entry;
      return peer ? [{ peer, outgoing, label: link.label }] : [];
    }),
  );
  return (
    <article className="wb-sheet">
      <div className="wb-tools">
        <button className="wb-back" onClick={back}>
          <ArrowLeft />
          目录
        </button>
        <span className="wb-type">
          <Icon />
          {current.kind}
        </span>
        <button onClick={edit}>
          <Pencil />
          编辑条目
        </button>
        <button className="wb-remove" aria-label="删除条目" title="删除条目" onClick={erase}>
          <Trash2 />
        </button>
      </div>
      <h3>{current.name}</h3>
      {!!current.aliases.length && <p className="wb-aliases">又称　{current.aliases.join("、")}</p>}
      <p className="wb-description">{current.description || suggestions[current.kind]}</p>
      <section className="wb-relations" aria-label="关联关系">
        <h4>
          <Network />
          关联关系 <span>{relations.length}</span>
        </h4>
        {relations.map(({ peer, outgoing, label }, i) => (
          <button
            key={i}
            onClick={() => select(peer.id)}
            aria-label={"打开关联条目 " + peer.name + "，" + label}
          >
            <span data-peer={!outgoing}>{outgoing ? current.name : peer.name}</span>
            <span className="wb-connection">
              <span>{label}</span>
              <ArrowRight />
            </span>
            <span data-peer={outgoing}>{outgoing ? peer.name : current.name}</span>
            <ChevronRight />
          </button>
        ))}
        {!relations.length && <p>编辑条目，添加它与其他角色、地点或任务的关系。</p>}
      </section>
      <section className="wb-quotes" aria-label="正文引用">
        <h4>
          <BookOpen />
          正文引用 <span>{refs.length} 行</span>
        </h4>
        {(all ? refs : refs.slice(0, 8)).map((ref) => (
          <button key={ref.line} title={"定位到第 " + ref.line + " 行"} onClick={() => locate(ref.line)}>
            <span>
              {ref.scene} · 第 {ref.line} 行
            </span>
            <span>
              {ref.text.slice(0, ref.start)}
              <mark>{ref.text.slice(ref.start, ref.end)}</mark>
              {ref.text.slice(ref.end)}
            </span>
            <ArrowUpRight />
          </button>
        ))}
        {!refs.length && <p>正文里还没出现此名称或别名。</p>}
        {refs.length > 8 && (
          <button className="wb-expand" onClick={() => setAll(!all)}>
            {all ? "收起引用" : "查看全部 " + refs.length + " 行"}
          </button>
        )}
      </section>
    </article>
  );
}

function EntryDialog({
  initial,
  source,
  entries,
  save,
  close,
}: {
  initial: WorldEntry;
  source: string;
  entries: WorldEntry[];
  save: (next: WorldEntry[]) => void;
  close: () => void;
}) {
  const editing = entries.some((e) => e.id === initial.id);
  const available = entries.filter((e) => e.id !== initial.id);
  const [entry, setEntry] = useState(initial);
  const [aliases, setAliases] = useState(initial.aliases.join("、"));
  const originalRefs = useMemo(
    () => (editing ? entryReferences({ ...initial, aliases: [] }, source).length : 0),
    [initial, source, editing],
  );
  const names = aliases
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const renamed =
    originalRefs > 0 &&
    ![entry.name.trim(), ...names].some((name) => name.toLowerCase() === initial.name.toLowerCase());
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.focus();
    return () => el.close();
  }, []);
  const dirty = entry !== initial || aliases !== initial.aliases.join("、");
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function cancel() {
    if (!dirty || window.confirm("放弃尚未保存的条目修改？")) close();
  }
  function submit() {
    const updated = {
      ...entry,
      aliases: names,
    };
    const next = editing ? entries.map((e) => (e.id === entry.id ? updated : e)) : [...entries, updated];
    try {
      save(parseEntries(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "条目无法保存。");
    }
  }
  function patchLink(i: number, patch: Partial<WorldEntry["links"][number]>) {
    setEntry({
      ...entry,
      links: entry.links.map((link, n) => (i === n ? { ...link, ...patch } : link)),
    });
  }
  return (
    <dialog
      ref={dialog}
      className="wb-dialog"
      aria-labelledby="wb-form-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="wb-toolbar">
          <h2 id="wb-form-title">{editing ? "编辑条目" : "新建条目"}</h2>
          <button type="button" aria-label="关闭" onClick={cancel}>
            <X />
          </button>
        </div>
        <div className="wb-fields">
          <div className="wb-name">
            <label>
              分类
              <select
                value={entry.kind}
                onChange={(e) => setEntry({ ...entry, kind: e.target.value as WorldKind })}
              >
                {worldKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              名称
              <input
                ref={input}
                required
                value={entry.name}
                placeholder="填写名称"
                onChange={(e) => setEntry({ ...entry, name: e.target.value })}
              />
            </label>
          </div>
          <label>
            别名
            <input
              value={aliases}
              placeholder="多个称呼用顿号或逗号隔开"
              onChange={(e) => setAliases(e.target.value)}
            />
          </label>
          {renamed && (
            <div className="wb-rename" role="status">
              <span>
                正文有 {originalRefs} 行提到「{initial.name}」。改名不会修改正文。
              </span>
              <button type="button" onClick={() => setAliases([...names, initial.name].join("、"))}>
                保留原名为别名
              </button>
            </div>
          )}
          <label>
            设定
            <textarea
              rows={5}
              value={entry.description}
              placeholder={suggestions[entry.kind]}
              onChange={(e) => setEntry({ ...entry, description: e.target.value })}
            />
          </label>
          <fieldset>
            <legend>从此条目出发的关系</legend>
            {entry.links.map((link, i) => (
              <div className="wb-pair" key={i}>
                <input
                  required
                  aria-label={"关系 " + (i + 1)}
                  placeholder="如 隶属"
                  value={link.label}
                  onChange={(e) => patchLink(i, { label: e.target.value })}
                />
                <ArrowRight />
                <select
                  required
                  aria-label={"关联条目 " + (i + 1)}
                  value={link.targetId}
                  onChange={(e) => patchLink(i, { targetId: e.target.value })}
                >
                  <option disabled value="">
                    选择条目
                  </option>
                  {available.map((peer) => (
                    <option key={peer.id} value={peer.id}>
                      {peer.name} · {peer.kind}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={"移除关系 " + (i + 1)}
                  onClick={() => setEntry({ ...entry, links: entry.links.filter((_, n) => i !== n) })}
                >
                  <X />
                </button>
              </div>
            ))}
            {available.length ? (
              <button
                type="button"
                className="wb-addlink"
                onClick={() =>
                  setEntry({ ...entry, links: [...entry.links, { label: "", targetId: "" }] })
                }
              >
                <Plus />
                添加关系
              </button>
            ) : (
              <p>建好第二个条目后，就可以添加关系。</p>
            )}
          </fieldset>
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button type="submit" className="wb-action">
            <Check />
            保存条目
          </button>
        </footer>
      </form>
    </dialog>
  );
}
