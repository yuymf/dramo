"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
          setStatus(doc.dirty ? "dirty" : "saved");
          setError(null);
        }
        return { updatedAt: doc.updatedAt };
      } catch (err) {
        if (doc.revision !== revision) return ignoreStale();
        doc.dirty = true;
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
        draft.current = { projectId, episodeId: eid, path, content, updatedAt: docRes.updatedAt || "", revision: 0, dirty: false, flushing: false };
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
      if (draft.current?.dirty) void putNow(true).catch(() => {});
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

    window.addEventListener(SCREENPLAY_FLUSH_EVENT, onFlush);
    window.addEventListener(SCREENPLAY_REVISED_EVENT, onRevised);
    return () => {
      window.removeEventListener(SCREENPLAY_FLUSH_EVENT, onFlush);
      window.removeEventListener(SCREENPLAY_REVISED_EVENT, onRevised);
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
