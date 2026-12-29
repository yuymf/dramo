"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { pendingSave, trackSave } from "@/lib/api/pendingSaves";
import { api } from "@/lib/api/client";
import { derivedEntitiesChangedEvent } from "@/components/entities/scope";
import {
  EMPTY_COVER,
  type Cover,
  type ScreenplayDoc,
  type ScreenplayFormat,
  type ScreenplayNode,
} from "@/lib/types/screenplay";
import { createNode } from "./nodeMeta";
import {
  SCREENPLAY_FLUSH_EVENT,
  SCREENPLAY_REVISED_EVENT,
  type ScreenplayFlushDetail,
} from "./scope";

export type SaveStatus = "idle" | "loading" | "dirty" | "saving" | "saved" | "error";

export interface ProjectEpisode {
  id: string;
  name?: string;
  sortOrder?: number;
}

export interface ProjectDetail {
  id: string;
  name: string;
  format?: ScreenplayFormat;
  episodes?: ProjectEpisode[];
}

interface UseScreenplayDocResult {
  project: ProjectDetail | null;
  episodeId: string | null;
  format: ScreenplayFormat;
  title: string;
  cover: Cover;
  nodes: ScreenplayNode[];
  doc: ScreenplayDoc;
  status: SaveStatus;
  error: string | null;
  ready: boolean;
  retry: () => void;
  pendingLeave: string | null;
  cancelLeave: () => void;
  setCover: (cover: Cover) => void;
  setNodes: (nodes: ScreenplayNode[]) => void;
  setTitle: (title: string) => void;
}

const DEBOUNCE_MS = 800;

function unwrap<T extends object>(res: T | { data: T }): T {
  if (res && typeof res === "object" && "data" in res) {
    const inner = (res as { data: T }).data;
    if (inner && typeof inner === "object") return inner;
  }
  return res as T;
}

function pickEpisodeId(project: ProjectDetail): string | null {
  const episodes = [...(project.episodes ?? [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
  );
  return episodes[0]?.id ?? null;
}

function normalizeCover(cover: Cover | null | undefined): Cover {
  return {
    title: cover?.title ?? "",
    author: cover?.author ?? "",
    contact: cover?.contact ?? "",
    draftDate: cover?.draftDate ?? "",
  };
}

function normalizeNodes(nodes: ScreenplayNode[] | null | undefined): ScreenplayNode[] {
  if (nodes && nodes.length > 0) return nodes;
  return [createNode("action")];
}

type Content = Pick<ScreenplayDoc, "title" | "cover" | "nodes">;

export function useScreenplayDoc(projectId: string | undefined): UseScreenplayDocResult {
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [format, setFormat] = useState<ScreenplayFormat>("hollywood");
  const [title, setTitleState] = useState("");
  const [cover, setCoverState] = useState<Cover>(EMPTY_COVER);
  const [nodes, setNodesState] = useState<ScreenplayNode[]>([createNode("action")]);
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  // In-memory only: the target of an editor-controllable link click whose
  // unconfirmed draft must be saved through the normal path before leaving.
  const [pendingLeave, setPendingLeave] = useState<string | null>(null);
  const leaveRef = useRef<{ href: string } | null>(null);
  const router = useRouter();

  const draft = useRef<{
    projectId: string;
    episodeId: string;
    path: string;
    updatedAt: string;
    revision: number;
    content: Content;
    flushing: boolean;
    timer?: ReturnType<typeof setTimeout>;
    dirty: boolean;
    // In-memory only: true until this document's current edit is confirmed
    // saved. Drives the native beforeunload prompt; never persisted anywhere.
    unsaved: boolean;
    pageHideSent?: boolean;
    pageHideSaved?: boolean;
    pageHideFailed?: boolean;
    pageHidePending?: Promise<void>;
    pending?: Promise<{ updatedAt: string }>;
  } | null>(null);

  const putNow = useCallback(async (flush = false) => {
    const doc = draft.current;
    if (!doc) throw new Error("剧本尚未加载");
    if (!doc.pending && !doc.dirty) return { updatedAt: doc.updatedAt };
    clearTimeout(doc.timer);
    doc.timer = undefined;
    doc.flushing ||= flush;
    if (doc.pending) return doc.pending;

    const save = async () => {
      // A revision event bumps the sequence; a response from an earlier
      // sequence must not write its old version back into the local doc.
      const revision = doc.revision;
      const ignoreStale = () => {
        if (doc.dirty && doc.timer === undefined && draft.current === doc) {
          doc.timer = setTimeout(() => { void putNow().catch(() => {}); }, DEBOUNCE_MS);
        }
        return { updatedAt: doc.updatedAt };
      };
      try {
        while (doc.dirty && doc.timer === undefined) {
          doc.dirty = false;
          if (draft.current === doc) setStatus("saving");
          const saved = await api<ScreenplayDoc>(doc.path, {
            method: "PUT",
            body: { ...doc.content, baseUpdatedAt: doc.updatedAt },
            noCache: true,
          });
          if (doc.revision !== revision) return ignoreStale();
          if (!saved.updatedAt) throw new Error("保存未返回版本，请重新加载");
          doc.updatedAt = saved.updatedAt;
          if (draft.current === doc) {
            setUpdatedAt(doc.updatedAt);
            window.dispatchEvent(new CustomEvent(derivedEntitiesChangedEvent, { detail: { projectId: doc.projectId } }));
          }
        }
        if (draft.current === doc) {
          // Only a 2xx with a version for this draft's latest content clears
          // the prompt. A stale revision, a newer edit or another document
          // cannot clear it.
          if (!doc.dirty && doc.revision === revision) doc.unsaved = false;
          setStatus(doc.dirty ? "dirty" : "saved");
          setError(null);
        }
        return { updatedAt: doc.updatedAt };
      } catch (err) {
        if (doc.revision !== revision) return ignoreStale();
        doc.dirty = true;
        doc.unsaved = true;
        if (draft.current === doc) {
          setStatus("error");
          setError(err instanceof Error ? err.message : "保存失败");
        }
        throw err;
      } finally {
        doc.pending = undefined;
        doc.flushing = false;
      }
    };
    doc.pending = trackSave(doc.path, save());
    return doc.pending;
  }, []);

  const scheduleSave = useCallback((patch: Partial<Content>) => {
    const doc = draft.current;
    if (!doc) return;
    doc.content = { ...doc.content, ...patch };
    doc.dirty = true;
    doc.unsaved = true;
    setStatus("dirty");
    clearTimeout(doc.timer);
    if (!doc.flushing) {
      doc.timer = setTimeout(() => {
        void putNow().catch(() => {});
      }, DEBOUNCE_MS);
    }
  }, [putNow]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);

    async function load() {
      if (!projectId) {
        setStatus("error");
        setError("缺少项目");
        return;
      }
      setStatus("loading");
      setError(null);
      try {
        const projectRes = unwrap(
          await api<ProjectDetail | { data: ProjectDetail }>(`/api/projects/${projectId}`, {
            noCache: true,
          })
        );
        const eid = pickEpisodeId(projectRes);
        if (!eid) {
          throw new Error("项目还没有集数");
        }
        const path = `/api/projects/${projectId}/episodes/${eid}/screenplay`;
        await pendingSave(path)?.catch(() => {});
        if (cancelled) return;
        const docRes = unwrap(
          await api<ScreenplayDoc | { data: ScreenplayDoc }>(
            path,
            { noCache: true }
          )
        );
        if (cancelled) return;
        setProject(projectRes);
        setEpisodeId(eid);
        setFormat(projectRes.format ?? docRes.format ?? "hollywood");
        const content = {
          title: docRes.title || projectRes.name || "",
          cover: normalizeCover(docRes.cover),
          nodes: normalizeNodes(docRes.nodes),
        };
        draft.current = { projectId, episodeId: eid, path, content, updatedAt: docRes.updatedAt || "", revision: 0, dirty: false, unsaved: false, flushing: false };
        setTitleState(content.title);
        setCoverState(content.cover);
        setNodesState(content.nodes);
        setUpdatedAt(draft.current.updatedAt);
        setStatus("idle");
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "加载失败");
        setStatus("error");
      }
    }

    void load();
    return () => {
      cancelled = true;
      const closing = draft.current;
      // A full unload already sent the best-effort keepalive copy; do not
      // start a second write from the same draft.
      if (closing?.dirty && !closing.pageHideSent) void putNow(true).catch(() => {});
      draft.current = null;
    };
  }, [projectId, putNow]);

  useEffect(() => {
    const onFlush = (event: Event) => {
      const detail = (event as CustomEvent<ScreenplayFlushDetail>).detail;
      const origin = draft.current;
      void putNow(true).then(
        info => draft.current === origin ? detail?.done?.(info) : detail?.fail?.(new Error("已切换剧本")),
        error => detail?.fail?.(error)
      );
    };

    const onRevised = (event: Event) => {
      const doc = (event as CustomEvent<ScreenplayDoc>).detail;
      if (!doc || typeof doc !== "object") return;
      const current = draft.current;
      if (!current) return;
      if (doc.episodeId && current.episodeId && doc.episodeId !== current.episodeId) {
        return;
      }
      clearTimeout(current.timer);
      current.timer = undefined;
      current.dirty = false;
      current.unsaved = false;
      current.pageHideFailed = false;
      current.pageHideSaved = false;
      current.revision += 1;
      current.flushing = false;
      current.content = {
        title: doc.title || current.content.title,
        cover: normalizeCover(doc.cover),
        nodes: normalizeNodes(doc.nodes),
      };
      current.updatedAt = doc.updatedAt || current.updatedAt;
      setTitleState(current.content.title);
      setCoverState(current.content.cover);
      setNodesState(current.content.nodes);
      if (doc.format) setFormat(doc.format);
      if (doc.updatedAt) setUpdatedAt(doc.updatedAt);
      setStatus("saved");
      setError(null);
      window.dispatchEvent(new CustomEvent(derivedEntitiesChangedEvent, { detail: { projectId: current.projectId } }));
    };

    // React cleanup does not run on a full reload/navigation. The native
    // prompt is the user's chance to stay and retry; the flag lives on this
    // draft only, so an old response, a 409 or another document cannot clear it.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = draft.current;
      if (!current?.unsaved) return;
      event.preventDefault();
      event.returnValue = '';
    };

    // Best-effort unload send on the existing save route (same body shape,
    // same conditional write). Never clear dirty before a 2xx with a version;
    // a failure stays visible and retryable after a bfcache restore.
    const onPageHide = (event: PageTransitionEvent) => {
      const current = draft.current;
      if (!current || (!current.dirty && !current.pending)) return;
      clearTimeout(current.timer);
      current.timer = undefined;
      current.flushing = false;
      if (event.persisted || current.pageHideSent) return;
      current.pageHideSent = true;
      current.pageHidePending = fetch(current.path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...current.content, baseUpdatedAt: current.updatedAt }),
        cache: 'no-store',
        credentials: 'include',
        keepalive: true,
      }).then(async (res) => {
        if (!res.ok) {
          current.pageHideFailed = true;
          console.warn('[dramo] 离页保存失败', res.status);
          return;
        }
        const saved = await res.json().catch(() => null);
        if (!saved?.updatedAt) {
          current.pageHideFailed = true;
          console.warn('[dramo] 离页保存未返回版本');
          return;
        }
        current.updatedAt = saved.updatedAt;
        current.pageHideSaved = true;
      }, (err) => {
        current.pageHideFailed = true;
        console.warn('[dramo] 离页保存失败，返回页面后可手动重试', err);
      });
    };

    const applyRestore = (current: NonNullable<typeof draft.current>) => {
      if (!current.unsaved && !current.dirty) return;
      if (current.pageHideSaved) {
        current.dirty = false;
        current.unsaved = false;
        setStatus('saved');
        setError(null);
        return;
      }
      current.dirty = true;
      current.unsaved = true;
      if (current.pageHideFailed) {
        setStatus('error');
        setError('离页保存失败，请手动重试');
      } else {
        setStatus('dirty');
        setError(null);
      }
      if (!current.pending && current.timer === undefined) {
        current.timer = setTimeout(() => { void putNow().catch(() => {}); }, DEBOUNCE_MS);
      }
    };

    // bfcache restore: the in-memory draft came back. Keep the prompt armed
    // and retry through the normal save path (not limited by keepalive quota).
    // A best-effort send may still be in flight: decide after it settles.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const current = draft.current;
      if (!current) return;
      current.pageHideSent = false;
      if (current.pageHidePending) {
        void current.pageHidePending.then(() => { current.pageHidePending = undefined; if (draft.current === current) applyRestore(current); });
        return;
      }
      applyRestore(current);
    };

    window.addEventListener(SCREENPLAY_FLUSH_EVENT, onFlush);
    window.addEventListener(SCREENPLAY_REVISED_EVENT, onRevised);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener(SCREENPLAY_FLUSH_EVENT, onFlush);
      window.removeEventListener(SCREENPLAY_REVISED_EVENT, onRevised);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [putNow]);

  const setCover = useCallback(
    (next: Cover) => {
      setCoverState(next);
      if (next.title && next.title !== title) {
        setTitleState(next.title);
      }
      scheduleSave({ cover: next, ...(next.title ? { title: next.title } : {}) });
    },
    [scheduleSave, title]
  );

  const setNodes = useCallback(
    (next: ScreenplayNode[]) => {
      const nodes = next.length > 0 ? next : [createNode("action")];
      setNodesState(nodes);
      scheduleSave({ nodes });
    },
    [scheduleSave]
  );

  const setTitle = useCallback(
    (next: string) => {
      setTitleState(next);
      const nextCover = { ...(draft.current?.content.cover ?? EMPTY_COVER), title: next };
      setCoverState(nextCover);
      scheduleSave({ title: next, cover: nextCover });
    },
    [scheduleSave]
  );

  // Manual retry always goes through putNow/api(), so it sends the current
  // draft's latest content and is not limited by the keepalive quota.
  // After a normal-path save is confirmed for this draft, go to the original
  // target exactly once. A cancel, a newer edit, a stale document or a failed
  // save (status/error already set by putNow) leaves the page untouched.
  const settleLeave = useCallback((doc: NonNullable<typeof draft.current>, entry: { href: string }, save: Promise<{ updatedAt: string }>) => {
    void save.then(() => {
      const current = draft.current;
      if (leaveRef.current !== entry || current !== doc || current.unsaved || current.dirty || current.pending) return;
      leaveRef.current = null;
      setPendingLeave(null);
      router.push(entry.href);
    }, () => { /* failure stays on the page with the visible retry/cancel UI */ });
  }, [router]);

  const requestLeave = useCallback((href: string) => {
    const doc = draft.current;
    if (!doc?.unsaved || leaveRef.current) return;
    const entry = { href };
    leaveRef.current = entry;
    setPendingLeave(href);
    settleLeave(doc, entry, putNow(true));
  }, [putNow, settleLeave]);

  const cancelLeave = useCallback(() => {
    leaveRef.current = null;
    setPendingLeave(null);
  }, []);

  // Only editor-controllable, same-origin link clicks are taken over. Browser
  // refresh/close/address-bar/crash stay on the native beforeunload prompt.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const raw = anchor.getAttribute("href");
      if (!raw || raw.startsWith("#") || /^(mailto:|tel:|javascript:|data:|blob:)/i.test(raw)) return;
      let url: URL;
      try { url = new URL(anchor.href, window.location.href); } catch { return; }
      if (url.origin !== window.location.origin || (url.protocol !== "http:" && url.protocol !== "https:")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      const doc = draft.current;
      if (!doc?.unsaved) return;
      event.preventDefault();
      event.stopPropagation();
      if (leaveRef.current) return; // already being handled: never navigate twice
      requestLeave(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [requestLeave]);

  const retry = useCallback(() => {
    const doc = draft.current;
    if (!doc) return;
    doc.pageHideSent = false;
    doc.pageHideSaved = false;
    doc.pageHideFailed = false;
    doc.pageHidePending = undefined;
    clearTimeout(doc.timer);
    doc.timer = undefined;
    // While a write is in flight, putNow returns that same promise. Do not
    // re-mark dirty: repeated clicks must not queue a second identical write.
    if (!doc.pending) {
      doc.dirty = true;
      doc.unsaved = true;
      doc.flushing = false;
    }
    const save = putNow(true);
    const entry = leaveRef.current;
    if (entry) settleLeave(doc, entry, save);
    else void save.catch(() => {});
  }, [putNow, settleLeave]);

  return {
    project,
    episodeId,
    format,
    title,
    cover,
    nodes,
    doc: {
      id: episodeId ?? "",
      episodeId: episodeId ?? "",
      title,
      format,
      cover,
      nodes,
      updatedAt,
    },
    status,
    error,
    ready,
    retry,
    pendingLeave,
    cancelLeave,
    setCover,
    setNodes,
    setTitle,
  };
}

export function saveStatusLabel(status: SaveStatus): string {
  switch (status) {
    case "loading":
      return "加载中…";
    case "dirty":
      return "未保存";
    case "saving":
      return "保存中…";
    case "saved":
      return "已保存";
    case "error":
      return "保存失败";
    default:
      return "";
  }
}
