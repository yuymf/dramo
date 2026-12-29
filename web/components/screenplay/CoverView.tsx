"use client";

import { useParams } from "next/navigation";
import { CoverEditor } from "./CoverEditor";
import { ExportSlot } from "./ExportSlot";
import { formatLabel } from "./nodeMeta";
import { saveStatusLabel, useScreenplayDoc } from "./useScreenplayDoc";
import { Button } from "@/components/ui/button";
import "./screenplay.css";

export function CoverView() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id;
  const { format, cover, status, error, ready, retry, pendingLeave, cancelLeave, setCover, doc } = useScreenplayDoc(projectId);

  if (!ready && status === "loading") {
    return (
      <div className="sp-workspace">
        <div className="sp-loading">正在打开封面…</div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="sp-workspace">
        <div className="sp-error">{error ?? "无法加载封面"}</div>
      </div>
    );
  }

  return (
    <div className={`sp-workspace sp-format-${format}`}>
      <header className="sp-toolbar">
        <div className="sp-toolbar-title">
          <h1>封面</h1>
          <span className="sp-toolbar-meta">{formatLabel(format)}</span>
        </div>
        <div className="sp-toolbar-actions">
          <span className="sp-save-status" title={error ?? undefined} aria-live="polite">
            {saveStatusLabel(status)}{error ? ` · ${error}` : ""}
          </span>
          {pendingLeave && (
            <span className="sp-leave-status" role="status">
              {status === "error" ? "离开前保存失败：可重试或取消离开" : "正在保存后离开…"}
            </span>
          )}
          {status === "error" && (
            <Button type="button" size="sm" variant="outline" aria-label="重试保存" title="重试保存当前文档最新内容" onClick={() => retry()}>
              重试
            </Button>
          )}
          {pendingLeave && (
            <Button type="button" size="sm" variant="outline" aria-label="取消离开" title="留在页面继续编辑" onClick={() => cancelLeave()}>
              取消离开
            </Button>
          )}
          <ExportSlot doc={doc} />
        </div>
      </header>
      <div className="sp-body">
        <div className="sp-stage">
          <div className="sp-paper">
            <CoverEditor cover={cover} format={format} onChange={setCover} />
          </div>
        </div>
      </div>
    </div>
  );
}
