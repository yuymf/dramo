declare global {
  interface Window { __routerPush?: string | null }
}

// Run npm run test:save from the repository root, then open the loopback URL.
// Real React pages + API client, only navigation and HTTP are stubbed.
import { useScreenplayDoc } from "@/components/screenplay/useScreenplayDoc";
import { requestScreenplayFlush, dispatchScreenplayRevised } from "@/components/screenplay/scope";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ScreenplayEditor } from "@/components/screenplay/ScreenplayEditor";
import type { ScreenplayNode } from "@/lib/types/screenplay";
import Outline from "@/app/projects/[id]/outline/page";
import Storyboard from "@/app/projects/[id]/storyboard/page";
import { ToastProvider } from "@/components/ui/Toast";
import { requestOutlineFlush } from "@/components/planning/scope";
import type { ShotRecord } from "@/lib/api/preproduction";

const app = document.querySelector("main")!;
const root = createRoot(app);
const output = document.querySelector("pre")!;
const field = () => app.querySelector<HTMLInputElement | HTMLTextAreaElement>("textarea, input")!;
const buttons = () => [...app.querySelectorAll("button")];
const saveButton = () => buttons().find(b => b.textContent === "保存镜头");
const check = (ok: boolean, label: string) => { if (!ok) throw Error(label); };
const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
async function until(predicate: () => boolean) {
  const deadline = performance.now() + 3000;
  while (!predicate()) {
    check(performance.now() < deadline, "页面状态未就绪@" + (output.dataset.stage || "?"));
    await paint();
  }
}

function edit(value: string, el = field()) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!;
  flushSync(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

type Case = "late" | "retry" | "switch" | "flush" | "delete" | "queued" | "flush-error";
async function scenario(board: boolean, mode: Case) {
  const Page = board ? Storyboard : Outline;
  const save = () => flushSync(() => board ? saveButton()!.click() : field().dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  const row = (description: string) => ({ description, camera: "", design: "", sceneHeading: "车站" });
  const stored = new Map<string, string>();
  const writes: { complete: (failed?: boolean) => void; shots?: ShotRecord[] }[] = [];
  const nextId = () => "id-" + writes.length;
  window.fetch = async (input, init) => {
    const [, project, resource] = String(input).match(/^\/api\/projects\/(\w+)(?:\/episodes\/ep\/(\w+))?$/)!;
    const value = stored.get(project) ?? project;
    if (!resource) return Response.json({ episodes: [{ id: "ep" }] });
    if (resource === "scenes") return Response.json({ scenes: [{ id: "s", heading: "车站" }] });
    if (init?.method !== "PUT") {
      return Response.json(board ? { shots: mode === "delete" ? [] : [row(value)] } : { markdown: value });
    }
    const data = JSON.parse(String(init.body));
    const shots: ShotRecord[] | undefined = data.shots;
    return new Promise(resolve => writes.push({ shots, complete(failed) {
      if (failed) return resolve(Response.json({ message: "模拟写入失败" }, { status: 503 }));
      stored.set(project, board ? shots![0].description : data.markdown);
      resolve(Response.json(board ? { shots: shots!.map((shot, index) =>
        ({ ...shot, id: shot.id ?? nextId() + "-" + index, sortOrder: index })) } : data));
    }}));
  };
  function open(id: string) {
    location.hash = id;
    flushSync(() => root.render(<ToastProvider><Page /></ToastProvider>));
  }
  open("A");
  const add = () => flushSync(() => buttons().find(b => b.textContent?.includes("添加镜头"))!.click());
  if (mode === "delete") {
    await until(() => buttons().some(b => b.textContent?.includes("添加镜头") && !b.disabled));
    add();
    add();
  } else {
    await until(() => field()?.value === "A");
  }
  field().focus();
  edit("draft1");
  let flushed = false;
  let rejected = false;
  if (mode === "flush" || mode === "flush-error") {
    void requestOutlineFlush().then(() => { flushed = true; }, () => { rejected = true; });
  }
  else save();
  await until(() => writes.length === 1);
  if (mode === "switch") {
    open("B");
    await until(() => field()?.value === "B");
  }
  if (mode === "delete") {
    flushSync(() => app.querySelector<HTMLButtonElement>('[aria-label="删除镜头 1"]')!.click());
    add();
  }
  field().focus();
  for (let i = 2; i <= 20; i++) edit("draft" + i);
  check(field().value === "draft20", "编辑未生效");
  if (mode === "queued" || mode === "switch") save();
  if (mode === "switch") {
    await until(() => writes.length === 2);
    writes[1].complete();
    await paint();
  }
  if (mode === "flush") check(!flushed, "flush 提前结束");
  const failed = mode === "retry" || mode === "flush-error";
  writes[0].complete(failed);
  await paint();
  check(field().value === "draft20", "旧响应覆盖为 " + field().value);
  if (mode === "switch") {
    check(stored.get("A") === "draft1" && stored.get("B") === "draft20", "跨项目写错");
    return;
  }
  if (mode === "flush-error") check(rejected && !flushed, "失败的 flush 不应成功");
  check(stored.get("A") === (failed ? undefined : "draft1"), "首写的持久化内容错误");
  if (mode !== "queued" && mode !== "flush") save();
  await until(() => writes.length === 2);
  if (board && mode !== "retry") {
    const shots = writes[1].shots!;
    check(shots[0].id === (mode === "delete" ? "id-1-1" : "id-1-0"), "镜头 ID 未跟随原行");
    if (mode === "delete") check(!shots[1].id, "新镜头错误复用已删除镜头的 ID");
  }
  if (mode === "flush") check(!flushed, "末稿未确认就完成 flush");
  writes[1].complete();
  await paint();
  check(stored.get("A") === "draft20" && field().value === "draft20", "末稿未落库或页面错误");
  check(writes.length === 2 && (mode !== "flush" || flushed), "重复提交或 flush 未结束");
}

function checkLayout() {
  let nodes: ScreenplayNode[] = Array.from({ length: 100 }, (_, i) => ({
    id: String(i), type: "action", text: "车站",
  }));
  function render(format: "asian" | "hollywood") {
    flushSync(() => root.render(<ScreenplayEditor nodes={nodes} format={format} onChange={next => {
      nodes = next;
      render(format);
    }} />));
  }
  render("asian");
  const input = field();
  const first = input.clientHeight;
  const observer = new MutationObserver(() => {});
  observer.observe(app, { subtree: true, attributes: true, attributeFilter: ["style"] });
  edit("多行对白\n".repeat(10));
  const changed = new Set(observer.takeRecords().map(entry => entry.target)).size;
  observer.disconnect();
  check(input.clientHeight > first && input.scrollHeight <= input.clientHeight + 1, "多行输入被截断");
  edit("短句");
  check(input.clientHeight === first, "删减后未收缩");
  render("hollywood");
  check([...app.querySelectorAll("textarea")].every(el => el.clientHeight + 1 >= el.scrollHeight), "切格式未重排");
  check(changed === 1, "单行编辑重排了 " + changed + " 行");
}


function Body() {
  const doc = useScreenplayDoc(location.hash.slice(1));
  return doc.ready ? <>
    <textarea value={doc.nodes[0].text}
      onChange={e => doc.setNodes([{ ...doc.nodes[0], text: e.target.value }])} />
    <code>{doc.status}/{doc.doc.updatedAt}</code>
    <button type="button" onClick={() => doc.retry()}>重试保存</button>
    {doc.pendingLeave && <span className="leave-status">{doc.pendingLeave}</span>}
    {doc.pendingLeave && <button type="button" aria-label="取消离开" onClick={() => doc.cancelLeave()}>取消离开</button>}
  </> : null;
}

// Editor-controllable link clicks: intercept only when this draft has an
// unconfirmed edit, save through the normal path, then navigate once.
type LeaveMode = "save-then-go" | "cancel-late-response" | "failure-retry" | "cancel-after-failure" | "guards" | "no-duplicate" | "conflict" | "newer-edit" | "clean-state";

async function leaveCase(mode: LeaveMode) {
  const state: Record<string, string> = { P: "P0" };
  let version = 1;
  const versionOf = () => "P-" + version;
  const writes: { text: string; base: string; done: boolean; finish: (status?: number) => void }[] = [];
  window.fetch = async (url, init) => {
    const [, id, , resource] = String(url).match(/^\/api\/projects\/(\w+)(?:\/episodes\/(\w+)\/(\w+))?$/)!;
    if (!resource) return Response.json({ id, name: id, episodes: [{ id: "e" + id }] });
    if (init?.method !== "PUT") return Response.json({
      episodeId: "e" + id, title: "", format: "hollywood",
      cover: { title: "", author: "", contact: "", draftDate: "" },
      nodes: [{ id: "n", type: "action", text: state[id] }], updatedAt: versionOf(),
    });
    const data = JSON.parse(String(init.body));
    return new Promise(resolve => {
      const w = { text: data.nodes[0].text, base: data.baseUpdatedAt, done: false, finish(status = 200) {
        if (w.done) return;
        w.done = true;
        if (status !== 200 || data.baseUpdatedAt !== versionOf()) {
          return resolve(Response.json({ error: { message: status === 409 ? "剧本已变化，请重新加载" : "模拟失败" } }, { status }));
        }
        state[id] = w.text; version++;
        resolve(Response.json({ ...data, updatedAt: versionOf() }));
      } };
      writes.push(w);
    });
  };
  const cleanup = () => { flushSync(() => root.render(null)); for (const w of writes) if (!w.done) w.finish(); };
  const mount = () => { window.__routerPush = null; location.hash = "P"; flushSync(() => root.render(<Body key="L" />)); };
  const prompt = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  const push = () => window.__routerPush ?? null;
  const link = (href: string, opts: { target?: string; download?: boolean; meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean; button?: number; prevented?: boolean } = {}) => {
    const a = document.createElement("a");
    a.href = href; a.textContent = "离开";
    if (opts.target) a.target = opts.target;
    if (opts.download) a.setAttribute("download", "x");
    app.appendChild(a);
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, button: opts.button ?? 0,
      metaKey: !!opts.meta, ctrlKey: !!opts.ctrl, shiftKey: !!opts.shift, altKey: !!opts.alt });
    if (opts.prevented) ev.preventDefault();
    // Recorder runs after the app's capture listener (registered at mount):
    // it observes whether the app took over, and always cancels browser
    // navigation so the offline harness stays on this page in both trees.
    let captured = false;
    const preInitially = ev.defaultPrevented;
    const recorder = (e: Event) => { captured = e.defaultPrevented && !preInitially; e.preventDefault(); };
    document.addEventListener("click", recorder, true);
    a.dispatchEvent(ev);
    document.removeEventListener("click", recorder, true);
    a.remove();
    return captured;
  };
  const cancel = () => flushSync(() => app.querySelector<HTMLButtonElement>('[aria-label="取消离开"]')!.click());
  const retry = () => flushSync(() => app.querySelector<HTMLButtonElement>("button")!.click());
  const status = () => app.querySelector("code")?.textContent;
  try {
    mount();
    await until(() => field()?.value === "P0");
    if (mode === "guards") {
      edit("P1");
      check(!link("/projects", { target: "_blank" }), "误拦新标签");
      check(!link("/projects", { meta: true }), "误拦 meta 修饰键");
      check(!link("/projects", { ctrl: true }), "误拦 ctrl 修饰键");
      check(!link("/projects", { shift: true }), "误拦 shift 修饰键");
      check(!link("/projects", { alt: true }), "误拦 alt 修饰键");
      check(!link("/projects", { button: 1 }), "误拦非主键");
      check(!link("/projects", { download: true }), "误拦下载");
      check(!link("#anchor"), "误拦同页锚点");
      check(!link("https://example.com/x"), "误拦外站");
      check(!link("mailto:a@example.com"), "误拦 mailto");
      check(!link("/projects", { prevented: true }), "误拦已处理事件");
      check(push() === null && writes.length === 0, "守卫路径产生写入或导航");
      return;
    }
    if (mode === "clean-state") {
      check(!link("/projects"), "干净状态误拦");
      check(push() === null && writes.length === 0, "干净状态产生写入或导航");
      check(!prompt(), "干净状态误挂提醒");
      return;
    }
    edit("L1");
    const intercepted = link("/projects");
    check(intercepted, "有未确认编辑的链接未被接管");
    await paint();
    check(!!app.querySelector(".leave-status") && !!app.querySelector('[aria-label="取消离开"]'), "离开前提示或取消离开不可见");
    await until(() => writes.length === 1);
    if (mode === "save-then-go") {
      writes[0].finish();
      await paint();
      check(push() === "/projects" && !prompt(), "保存确认后未安全前往原目标一次");
      check(state.P === "L1" && status() === "saved/P-2", "未保存最新内容");
      return;
    }
    if (mode === "cancel-late-response") {
      cancel();
      writes[0].finish();
      await paint();
      check(push() === null, "取消后迟到响应仍跳走");
      check(!app.querySelector(".leave-status"), "取消后提示未清除");
      return;
    }
    if (mode === "failure-retry") {
      writes[0].finish(503);
      await paint();
      check(push() === null && status() === "error/P-1", "失败后误跳或状态错误");
      await until(() => !!app.querySelector("button"));
      check(!!app.querySelector("button") && !!app.querySelector('[aria-label="取消离开"]'), "重试或取消离开不可见");
      retry();
      await until(() => writes.length === 2);
      writes[1].finish();
      await paint();
      check(push() === "/projects" && writes.length === 2 && !prompt(), "重试未走正常路径或未导航一次");
      check(state.P === "L1", "重试内容错误");
      return;
    }
    if (mode === "cancel-after-failure") {
      writes[0].finish(503);
      await paint();
      cancel();
      retry();
      await until(() => writes.length === 2);
      writes[1].finish();
      await paint();
      check(push() === null, "取消离开后重试仍跳走");
      return;
    }
    if (mode === "no-duplicate") {
      link("/projects");
      link("/projects");
      check(writes.length === 1, "重复点击产生重叠写入");
      writes[0].finish();
      await paint();
      check(push() === "/projects", "重复点击未导航一次");
      return;
    }
    if (mode === "conflict") {
      writes[0].finish(409);
      await paint();
      check(push() === null && status() === "error/P-1" && state.P === "P0", "409 误清或强制覆盖");
      retry();
      await until(() => writes.length === 2);
      writes[1].finish(409);
      await paint();
      check(push() === null && prompt(), "409 后跳走或误清提醒");
      cancel();
      return;
    }
    if (mode === "newer-edit") {
      edit("L2");
      writes[0].finish();
      await until(() => writes.length === 2);
      check(writes[1].text === "L2", "在途再编辑未写最新内容");
      writes[1].finish();
      await paint();
      check(push() === "/projects" && state.P === "L2" && !prompt(), "旧响应误清新编辑或重复导航");
      return;
    }
  } finally {
    cleanup();
    await paint();
  }
}

// Native beforeunload / prompt + retry regressions. In-memory flags only:
// no draft storage, no queue, no new persistence.
type PromptMode = "armed" | "cancel-retry" | "stale" | "conflict" | "crossdoc" | "bfcache" | "repeat" | "latesuccess";

async function promptCase(mode: PromptMode) {
  const state: Record<string, string> = { P: "P0", Q: "Q0" };
  const versions: Record<string, number> = { P: 1, Q: 1 };
  const version = (id: string) => id + "-" + versions[id];
  const writes: { id: string; text: string; base: string; done: boolean; finish: (status?: number) => void }[] = [];
  window.fetch = async (url, init) => {
    const [, id, , resource] = String(url).match(/^\/api\/projects\/(\w+)(?:\/episodes\/(\w+)\/(\w+))?$/)!;
    if (!resource) return Response.json({ id, name: id, episodes: [{ id: "e" + id }] });
    if (init?.method !== "PUT") return Response.json({
      episodeId: "e" + id, title: "", format: "hollywood",
      cover: { title: "", author: "", contact: "", draftDate: "" },
      nodes: [{ id: "n", type: "action", text: state[id] }], updatedAt: version(id),
    });
    const data = JSON.parse(String(init.body));
    const text = data.nodes[0].text;
    return new Promise(resolve => {
      const w = { id, text, base: data.baseUpdatedAt, done: false, finish(status = 200) {
        if (w.done) return;
        w.done = true;
        if (status !== 200 || data.baseUpdatedAt !== version(id)) {
          return resolve(Response.json({ error: { message: status === 409 ? "剧本已变化，请重新加载" : "模拟失败" } }, { status }));
        }
        state[id] = text; versions[id]++;
        resolve(Response.json({ ...data, updatedAt: version(id) }));
      } };
      writes.push(w);
    });
  };
  // Every case leaves no in-flight write behind (pendingSave gates the next load).
  const cleanup = () => {
    flushSync(() => root.render(null));
    for (const w of writes) if (!w.done) w.finish();
  };
  const mount = (id = "P") => { location.hash = id; flushSync(() => root.render(<Body key={id} />)); };
  const prompt = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  const retry = () => flushSync(() => app.querySelector<HTMLButtonElement>("button")!.click());
  const status = () => app.querySelector("code")?.textContent;
  const stage = (s: string) => { output.dataset.stage = mode + ":" + s; };
  try {
    stage("mount");
    mount();
    await until(() => field()?.value === "P0");
    stage("loaded");
    check(!prompt(), "干净状态不应提示");
    edit("P1");
    check(prompt(), "防抖期未提示");
    if (mode === "bfcache") {
      stage("bfcache-start");
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await paint();
      check(writes.length === 0, "bfcache 页隐不该发 keepalive");
      check(prompt(), "bfcache 恢复未提示");
      retry();
      await until(() => writes.length === 1);
      stage("bfcache-retry");
      check(writes[0].text === "P1" && writes[0].base === "P-1", "重试未走正常保存路径");
      check(prompt(), "重试在途误清提醒");
      writes[0].finish();
      await paint();
      check(!prompt() && state.P === "P1" && status() === "saved/P-2", "bfcache 重试失败");
      return;
    }
    await until(() => writes.length === 1);
    stage("first-write");
    if (mode === "armed") {
      check(prompt(), "请求在途未提示");
      writes[0].finish();
      await paint();
      check(!prompt() && status() === "saved/P-2", "未确认成功却解除提醒");
      check(state.P === "P1" && field().value === "P1", "正文未落库");
      return;
    }
    if (mode === "latesuccess") {
      writes[0].finish();
      await paint();
      check(!prompt(), "成功后仍有提示");
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
      await paint();
      check(writes.length === 1 && !prompt(), "干净状态重复发送或提示");
      return;
    }
    if (mode === "crossdoc") {
      mount("Q");
      await until(() => field()?.value === "Q0");
      check(!prompt(), "跨文档误提示");
      writes[0].finish();
      await paint();
      check(state.P === "P1" && state.Q === "Q0", "跨文档写错");
      return;
    }
    if (mode === "stale") {
      edit("P2");
      writes[0].finish();
      await until(() => writes.length === 2);
      check(prompt(), "旧响应误清提醒");
      check(writes[1].text === "P2", "更新的编辑未发送");
      writes[1].finish();
      await paint();
      check(!prompt() && state.P === "P2" && status() === "saved/P-3", "旧响应覆盖或提醒未清");
      return;
    }
    const failStatus = mode === "conflict" ? 409 : 503;
    writes[0].finish(failStatus);
    await paint();
    check(prompt() && status() === "error/P-1", "失败未可见或未提示");
    check(state.P === "P0", "失败强制覆盖");
    if (mode === "cancel-retry") edit("P2");
    if (mode === "repeat") { retry(); retry(); retry(); }
    else retry();
    await until(() => writes.length === 2);
    stage("retry-write");
    check(writes.length === 2, "重复点击重复提交");
    check(prompt(), "重试在途误清提醒");
    check(writes[1].text === (mode === "cancel-retry" ? "P2" : "P1"), "重试未用最新内容");
    writes[1].finish();
    await paint();
    check(!prompt() && status() === "saved/P-2", "重试成功未立即解除提醒");
    check(state.P === (mode === "cancel-retry" ? "P2" : "P1"), "重试未落库");
  } finally {
    cleanup();
    await paint();
  }
}

async function noUUID() {
  const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  Object.defineProperty(crypto, "randomUUID", { configurable: true, value: undefined });
  try {
    let rows: ShotRecord[] = [{ id: "existing", sceneHeading: "站", description: "A", camera: "", design: "" }];
    const sent: ShotRecord[][] = [];
    window.fetch = async (url, init) => {
      if (init?.method === "PUT") {
        const shots: ShotRecord[] = JSON.parse(String(init.body)).shots;
        sent.push(shots);
        rows = shots.map((row, i) => ({ ...row, id: row.id ?? "created-" + i }));
      }
      if (String(url).endsWith("/shots")) return Response.json({ shots: rows });
      if (String(url).endsWith("/scenes")) return Response.json({ scenes: [{ id: "s", heading: "站" }] });
      return Response.json({ episodes: [{ id: "e" }] });
    };
    location.hash = "A";
    flushSync(() => root.render(<ToastProvider><Storyboard /></ToastProvider>));
    await until(() => field()?.value === "A");
    const add = buttons().find(b => b.textContent?.includes("添加镜头"))!;
    flushSync(() => { add.click(); add.click(); add.click(); });
    const inputs = [...app.querySelectorAll<HTMLInputElement>('input[aria-label$="描述"]')];
    check(inputs.length === 4, "无法同时新增三个镜头");
    inputs.slice(1).forEach((input, i) => edit("new-" + i, input));
    flushSync(() => saveButton()!.click());
    await until(() => !!saveButton());
    flushSync(() => saveButton()!.click());
    await until(() => sent.length === 2 && !!saveButton());
    check(sent.flat().every(row => !("key" in row)), "临时键进入请求");
    check(sent[1].map(row => row.description).join() === "A,new-0,new-1,new-2", "镜头互相覆盖");
    check(sent[1].map(row => row.id).join() === "existing,created-1,created-2,created-3", "重复或错位 ID");
    flushSync(() => root.render(null));
    await scenario(true, "delete");
  } finally {
    if (original) Object.defineProperty(crypto, "randomUUID", original);
    else Reflect.deleteProperty(crypto, "randomUUID");
  }
}

type Resource = "大纲" | "分镜" | "正文";
type Mode = "return" | "reply" | "fail-return" | "queue-leave" | "flush" | "retry" | "switch" | "timeout" | "auto";

async function roundTrip(kind: Resource, mode: Mode) {
  const Page = kind === "正文" ? Body : kind === "分镜" ? Storyboard : Outline;
  const stored: Record<string, string> = { A: "A", B: "B" };
  const versions: Record<string, number> = { A: 1, B: 1 };
  const episodeOf = (id: string) => "e" + id + mode.replace("-", "");
  const version = (id: string) => id + "-" + versions[id];
  const pending: { id: string; text: string; base?: string; finish: (fail?: boolean) => void }[] = [];
  window.fetch = async (url, init) => {
    const [, id, episode, resource] = String(url).match(/^\/api\/projects\/(\w+)(?:\/episodes\/(\w+)\/(\w+))?$/)!;
    if (!resource) return Response.json({ id, name: id, episodes: [{ id: episodeOf(id) }] });
    const value = stored[id];
    if (init?.method !== "PUT") return Response.json({
      markdown: value, scenes: [{ id: "s", heading: "车站" }],
      shots: [{ id: "a", sceneHeading: "车站", description: value, camera: "", design: "" }],
      nodes: [{ id: "n", type: "action", text: value }], updatedAt: version(id),
    });
    const data = JSON.parse(String(init.body));
    const text = data.markdown ?? data.shots?.[0].description ?? data.nodes[0].text;
    return new Promise(resolve => {
      const commit = () => { stored[id] = text; versions[id]++; };
      const committed = mode === "reply" && pending.length === 0;
      if (committed) commit();
      pending.push({ id, text, base: data.baseUpdatedAt, finish(fail) {
        if (fail || episode !== episodeOf(id) || (!committed && resource === "screenplay" && data.baseUpdatedAt !== version(id))) {
          return resolve(Response.json({ message: "模拟失败" }, { status: fail ? 503 : 409 }));
        }
        if (!committed) commit();
        resolve(Response.json({ ...data, updatedAt: version(id) }));
      } });
    });
  };
  const mount = (id: string) => {
    location.hash = id;
    flushSync(() => root.render(<ToastProvider><Page key={id} /></ToastProvider>));
  };
  const open = async (id: string) => {
    mount(id);
    await until(() => field()?.value === stored[id]);
  };
  const save = () => flushSync(() => kind === "分镜" ? saveButton()!.click() :
    field().dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  const status = () => app.querySelector("code")?.textContent;
  await open("A");
  edit("A1");
  if (kind !== "正文") save();
  await until(() => pending.length === 1);
  let last = "A2";
  if (mode === "fail-return") {
    await open("B");
    mount("A");
    await paint();
    pending[0].finish(true);
    await until(() => field()?.value === "A");
    edit("A2");
    if (kind === "正文") {
      const retried = requestScreenplayFlush();
      await until(() => pending.length === 2);
      pending[1].finish();
      await retried;
    } else {
      save();
      await until(() => pending.length === 2);
      pending[1].finish();
    }
    await paint();
    check(stored.A === "A2" && field().value === "A2", "失败后重试未落库");
    await open("B");
    await open("A");
    check(field().value === "A2", "失败重试后重载不一致");
    check(pending.filter(w => w.id === "A").length === 2, "重复写入");
    return;
  }
  if (mode === "return" || mode === "reply") {
    await open("B");
    mount("A");
    await paint();
    const early = !!field();
    if (early) {
      edit(last);
      if (kind !== "正文") save();
      await until(() => pending.length === 2);
      pending[1].finish();
      await paint();
    }
    pending[0].finish();
    if (!early) {
      await until(() => field()?.value === "A1");
      edit(last);
      if (kind !== "正文") save();
      await until(() => pending.length === 2);
      pending[1].finish();
    }
    await paint();
  } else if (mode === "queue-leave" || mode === "switch") {
    edit(last);
    if (kind !== "正文") save();
    await open("B");
    if (mode === "switch") {
      edit("B2");
      const b = requestScreenplayFlush();
      await until(() => pending.some(item => item.id === "B"));
      pending.find(item => item.id === "B")!.finish();
      check((await b).updatedAt === "B-2", "B 保存版本错误");
    }
    pending[0].finish();
    await paint();
    const queued = pending.find(item => item.text === last);
    check(!!queued && queued.id === "A", "离开后未提交 A2");
    queued!.finish();
    await paint();
    check(field().value === stored.B && (mode !== "switch" || status() === "saved/B-2"), "A 回包污染 B");
    await open("A");
  } else {
    last = "A20";
    let early = false;
    const first = mode === "auto" ? undefined : requestScreenplayFlush(mode === "timeout" ? 1 : 4000)
      .then(info => { early = true; return info.updatedAt; }, () => "failed");
    if (mode === "timeout") check(await first === "failed", "超时未拒绝");
    let resume: (() => void) | undefined;
    const timeout = window.setTimeout;
    if (mode === "auto") {
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
        if (ms !== 800 || typeof fn !== "function") return timeout(fn, ms, ...args);
        resume = () => fn();
        return 0;
      }) as typeof window.setTimeout;
    }
    try {
      for (let i = 2; i <= 20; i++) edit("A" + i);
    } finally {
      window.setTimeout = timeout;
    }
    const retry = mode === "retry";
    const second = mode === "flush" ? requestScreenplayFlush().catch(() => null) : null;
    await paint();
    const wasEarly = early || pending.length > 1;
    pending[0].finish(retry);
    await paint();
    if (mode === "auto") {
      check(!!resume && pending.length === 1, "第二次自动写没有等防抖结束");
      resume!();
    }
    check(status() !== "saved/A-2", "新稿尚未确认却显示已保存");
    if (retry) check(await first === "failed" && status() === "error/A-1", "失败未阻断");
    const retried = retry ? requestScreenplayFlush() : null;
    await until(() => pending.length === 2);
    check(!wasEarly && pending[1].base === (retry ? "A-1" : "A-2"), "过早完成或重复基准");
    check(stored.A === (retry ? "A" : "A1") && field().value === last, "中间状态错误");
    pending[1].finish();
    if (second) check((await second)?.updatedAt === "A-3" && await first === "A-3", "flush 返回旧版本");
    if (retried) check((await retried).updatedAt === "A-2", "重试版本错误");
    await paint();
    check(status() === "saved/" + version("A"), "末次确认状态错误");
  }
  const ui = field().value;
  const db = stored.A;
  await open("B");
  await open("A");
  check(ui === last && db === last && field().value === last, `界面=${ui} 存储=${db} 重载=${field().value}`);
  check(pending.filter(w => w.id === "A").length === 2, "重复写入");
}

async function revisedRace() {
  // AI revision arrives while an older save response is delayed.
  const P = "P6A";
  let stored = "A0";
  let serverVersion = 1;
  const writes: { text: string; base?: string; finish: () => void }[] = [];
  const doc = (text: string, updatedAt: string) => ({
    episodeId: "e" + P, title: "", format: "hollywood",
    cover: { title: "", author: "", contact: "", draftDate: "" },
    nodes: [{ id: "n1", type: "action", text }], updatedAt,
  });
  window.fetch = async (url, init) => {
    if (!String(url).endsWith("/screenplay")) {
      return Response.json({ id: P, name: P, episodes: [{ id: "e" + P }] });
    }
    if (init?.method !== "PUT") return Response.json(doc(stored, P + "-" + serverVersion));
    const data = JSON.parse(String(init.body));
    if (data.baseUpdatedAt !== P + "-" + serverVersion) {
      writes.push({ text: data.nodes[0].text, base: data.baseUpdatedAt, finish() {} });
      return Response.json({ message: "conflict" }, { status: 409 });
    }
    const version = ++serverVersion;
    stored = data.nodes[0].text;
    return new Promise(resolve => writes.push({
      text: data.nodes[0].text, base: data.baseUpdatedAt,
      finish() { resolve(Response.json({ ...data, updatedAt: P + "-" + version })); },
    }));
  };
  const mount = () => {
    location.hash = P;
    flushSync(() => root.render(<Body key={P} />));
  };
  mount();
  await until(() => field()?.value === "A0");
  edit("A1");
  const flush = requestScreenplayFlush().then(i => ({ ok: true, i }), e => ({ ok: false, e: String(e) }));
  await until(() => writes.length === 1);
  stored = "AI";
  serverVersion = 9;
  flushSync(() => dispatchScreenplayRevised(doc("AI", P + "-9") as never));
  check(field().value === "AI", "修订内容未应用");
  writes[0].finish();
  const r = await flush;
  await paint();
  check(field().value === "AI", "旧保存回包覆盖了修订内容");
  check(app.querySelector("code")?.textContent === "saved/P6A-9",
    "本地版本被写回旧基准: " + app.querySelector("code")?.textContent);
  check(r.ok && "i" in r && r.i.updatedAt === "P6A-9", "flush 返回了旧版本");
  edit("A4");
  const p2 = requestScreenplayFlush().then(i => ({ ok: true, i }), e => ({ ok: false, e: String(e) }));
  await until(() => writes.length === 2);
  check(writes[1].base === "P6A-9", "下一次保存带旧基准: " + writes[1].base);
  writes[1].finish();
  const r2 = await p2;
  await paint();
  check(r2.ok && stored === "A4" && serverVersion === 10, "修订后保存被冲突阻断");
  flushSync(() => root.render(null));
  mount();
  await until(() => field()?.value === "A4");
  check(app.querySelector("code")?.textContent?.endsWith("/P6A-10") ?? false, "重载版本错误");
}

async function run() {
  let failures = 0;
  for (const board of [false, true]) {
    const modes: Case[] = ["late", "retry", "switch", board ? "delete" : "flush"];
    if (!board) modes.push("queued", "flush-error");
    for (const mode of modes) {
      flushSync(() => root.render(null));
      const name = (board ? "分镜" : "大纲") + " / " + mode;
      try {
        await scenario(board, mode);
        output.textContent += "PASS  " + name + "   界面与模拟持久化一致\n";
      } catch (error) {
        failures++;
        output.textContent += "FAIL  " + name + "   " + String(error) + "\n";
      }
    }
  }
  try {
    checkLayout();
    output.textContent += "PASS  编辑器 / 多行、收缩、格式切换、单行重排";
  } catch (error) {
    failures++;
    output.textContent += "FAIL  编辑器 / " + String(error);
  }
  flushSync(() => root.render(null));
  const verify = async (label: string, test: () => Promise<void>) => {
    flushSync(() => root.render(null));
    try {
      await test();
      output.textContent += "\nPASS  " + label;
    } catch (error) {
      failures++;
      output.textContent += "\nFAIL  " + label + "   " + String(error);
    }
  };
  await verify("分镜 / 无 randomUUID 并发新增和保存", noUUID);
  await verify("正文 / 修订与在途保存竞态", revisedRace);
  for (const kind of ["大纲", "分镜", "正文"] as const) {
    const modes: Mode[] = ["return", "reply", "fail-return"];
    if (kind === "大纲") modes.push("queue-leave");
    if (kind === "正文") modes.push("flush", "retry", "timeout", "auto", "switch");
    for (const mode of modes) await verify(kind + " / " + mode, () => roundTrip(kind, mode));
  }
  const promptModes: PromptMode[] = ["armed", "cancel-retry", "stale", "conflict", "crossdoc", "bfcache", "repeat", "latesuccess"];
  for (const mode of promptModes) await verify("提示 / " + mode, () => promptCase(mode));
  const leaveModes: LeaveMode[] = ["save-then-go", "cancel-late-response", "failure-retry", "cancel-after-failure", "guards", "no-duplicate", "conflict", "newer-edit", "clean-state"];
  for (const mode of leaveModes) await verify("离页 / " + mode, () => leaveCase(mode));
  flushSync(() => root.render(null));
  output.dataset.failures = String(failures);
}
void run();
