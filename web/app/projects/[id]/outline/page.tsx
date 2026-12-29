"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pendingSave, trackSave } from "@/lib/api/pendingSaves";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { firstEpisodeId, getOutline, putOutline } from "@/lib/api/planning";
import { useToast } from "@/components/ui/Toast";
import {
  OUTLINE_FLUSH_EVENT,
  OUTLINE_REVISED_EVENT,
  OUTLINE_SCOPE_REQUEST_EVENT,
  dispatchOutlineScope,
  paragraphIndexAtOffset,
  type FlushDetail,
  type OutlineRevisedDetail,
} from "@/components/planning/scope";

export default function OutlinePage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id ?? "";
  const { showToast } = useToast();
  // A new load owns a new object, even when navigating A → B → A.
  const draft = useRef<{
    episodeId: string;
    text: string;
    dirty: boolean;
    pending?: Promise<void>;
    queued: boolean;
    flushing: boolean;
  } | null>(null);
  const [markdown, setMarkdown] = useState("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setSaving(false);
      setDirty(false);
      setMarkdown("");
      try {
        const eid = await firstEpisodeId(projectId);
        await pendingSave(`${projectId}/${eid}/outline`)?.catch(() => {});
        if (cancelled) return;
        const doc = await getOutline(projectId, eid);
        if (cancelled) return;
        draft.current = { episodeId: eid, text: doc.markdown, dirty: false, queued: false, flushing: false };
        setMarkdown(doc.markdown);
        setDirty(false);
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : "加载大纲失败", "error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      draft.current = null;
    };
  }, [projectId, showToast]);

  const persist = useCallback(async (flush = false) => {
    const doc = draft.current;
    if (!doc) throw new Error("大纲尚未加载");
    if (!doc.dirty) return;
    doc.flushing ||= flush;
    if (doc.pending) {
      doc.queued = true;
      return doc.pending;
    }
    setSaving(true);
    const save = async () => {
      try {
        do {
          doc.queued = false;
          const sent = doc.text;
          await putOutline(projectId, doc.episodeId, sent);
          // The endpoint stores the exact markdown. Never echo it over later input.
          doc.dirty = doc.text !== sent;
          if (draft.current === doc) setDirty(doc.dirty);
        } while (doc.dirty && (doc.queued || doc.flushing));
      } catch (err) {
        if (draft.current === doc) showToast(err instanceof Error ? err.message : "保存大纲失败", "error");
        throw err;
      } finally {
        doc.pending = undefined;
        doc.flushing = false;
        if (draft.current === doc) setSaving(false);
      }
    };
    doc.pending = trackSave(`${projectId}/${doc.episodeId}/outline`, save());
    return doc.pending;
  }, [projectId, showToast]);

  const publishScope = useCallback(() => {
    const el = textareaRef.current;
    const value = el?.value ?? draft.current?.text ?? "";
    const offset = el?.selectionStart ?? 0;
    dispatchOutlineScope(paragraphIndexAtOffset(value, offset));
  }, []);

  useEffect(() => {
    const onRequest = () => publishScope();
    const onRevised = (event: Event) => {
      const detail = (event as CustomEvent<OutlineRevisedDetail>).detail;
      if (!detail || typeof detail.markdown !== "string") return;
      const doc = draft.current;
      if (!doc) return;
      doc.text = detail.markdown;
      doc.dirty = false;
      setMarkdown(detail.markdown);
      setDirty(false);
    };
    const onFlush = (event: Event) => {
      const detail = (event as CustomEvent<FlushDetail>).detail;
      const origin = draft.current;
      void persist(true).then(
        () => draft.current === origin ? detail?.done?.() : detail?.fail?.(new Error("已切换大纲")),
        (error) => detail?.fail?.(error)
      );
    };
    window.addEventListener(OUTLINE_SCOPE_REQUEST_EVENT, onRequest);
    window.addEventListener(OUTLINE_REVISED_EVENT, onRevised);
    window.addEventListener(OUTLINE_FLUSH_EVENT, onFlush);
    return () => {
      window.removeEventListener(OUTLINE_SCOPE_REQUEST_EVENT, onRequest);
      window.removeEventListener(OUTLINE_REVISED_EVENT, onRevised);
      window.removeEventListener(OUTLINE_FLUSH_EVENT, onFlush);
    };
  }, [persist, publishScope]);

  return (
    <div className="h-full flex flex-col bg-[var(--at-bg)] text-[var(--at-text)]">
      <header className="flex flex-wrap items-center justify-between gap-3 shrink-0 px-4 py-2 border-b border-[var(--at-border)] bg-[var(--at-surface)]">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="m-0 text-[length:var(--ws-title)] font-semibold tracking-wide">大纲</h1>
          <span className="text-[length:var(--ws-caption)] text-[var(--at-text-tertiary)]">按集保存的 Markdown</span>
        </div>
        <span className="text-[length:var(--ws-caption)] text-[var(--at-text-tertiary)]">
          {saving ? "保存中…" : dirty ? "离开输入框后保存" : "已保存"}
        </span>
      </header>
      <div className="flex-1 min-h-0 px-4 py-3">
        {loading ? (
          <div className="flex items-center justify-center h-32 gap-2 text-[length:var(--ws-body)] text-[var(--at-text-secondary)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            加载中…
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            disabled={!draft.current}
            aria-label="大纲正文"
            value={markdown}
            onChange={(e) => {
              if (!draft.current) return;
              draft.current.text = e.target.value;
              draft.current.dirty = true;
              setMarkdown(e.target.value);
              setDirty(true);
            }}
            onBlur={() => void persist().catch(() => {})}
            onFocus={publishScope}
            onClick={publishScope}
            onKeyUp={publishScope}
            onSelect={publishScope}
            placeholder="写下本集前提、因果和结局承诺…"
            className="block w-full h-full min-h-[320px] resize-none rounded-md border border-[var(--at-border)] bg-[var(--at-surface)] px-4 py-3 text-[length:var(--ws-body)] leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--at-accent)]"
          />
        )}
      </div>
    </div>
  );
}
