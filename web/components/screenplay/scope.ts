import type { ScreenplayDoc } from "@/lib/types/screenplay";

export const SCREENPLAY_SCOPE_EVENT = "screenplay-scope";
export const SCREENPLAY_SCOPE_REQUEST_EVENT = "screenplay-scope-request";
export const SCREENPLAY_REVISED_EVENT = "screenplay-revised";
export const SCREENPLAY_FLUSH_EVENT = "screenplay-flush";

export type ScreenplayScopeType = "selection" | "scene";

export interface ScreenplayScopeDetail {
  type: ScreenplayScopeType;
  nodeIds: string[];
}

export interface ScreenplayFlushDetail {
  fail?: (error: unknown) => void;
  done?: (info?: { updatedAt?: string }) => void;
}

export function dispatchScreenplayScope(
  nodeIds: string[],
  type: ScreenplayScopeType = "selection"
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ScreenplayScopeDetail>(SCREENPLAY_SCOPE_EVENT, {
      detail: { type, nodeIds },
    })
  );
}

export function requestScreenplayScope(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SCREENPLAY_SCOPE_REQUEST_EVENT));
}

export function dispatchScreenplayRevised(doc: ScreenplayDoc): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ScreenplayDoc>(SCREENPLAY_REVISED_EVENT, {
      detail: doc,
    })
  );
}

export function requestScreenplayFlush(
  timeoutMs = 4000
): Promise<{ updatedAt?: string }> {
  if (typeof window === "undefined") return Promise.resolve({});
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("保存剧本超时，请稍后重试")), timeoutMs);
    window.dispatchEvent(
      new CustomEvent<ScreenplayFlushDetail>(SCREENPLAY_FLUSH_EVENT, {
        detail: {
          done: info => { window.clearTimeout(timer); resolve(info ?? {}); },
          fail: error => { window.clearTimeout(timer); reject(error); },
        },
      })
    );
  });
}
