"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, GitBranch, Plus, X } from "lucide-react";
import type { Manuscript } from "@/lib/game/project";
import { sceneName, writeScene, type Scene } from "@/lib/game/scene";
import "./write-scene.css";

export function WriteScene({
  doc,
  exits,
  initialExit,
  onInsert,
  onClose,
}: {
  doc: Manuscript;
  exits: { line: number; name: string }[];
  initialExit: number;
  onInsert: (text: string, exit: number, entry: string) => void;
  onClose: () => void;
}) {
  const [exit, setExit] = useState(initialExit);
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [scene, setScene] = useState<Scene>({
    name: "",
    speaker: "",
    opening: "",
    branches: [
      { label: "", result: "" },
      { label: "", result: "" },
    ],
  });
  const [error, setError] = useState("");
  const { name, speaker, opening, branches } = scene;
  const entry = useMemo(
    () => sceneName(doc.source, name, branches.length),
    [doc.source, name, branches.length],
  );
  const append = !!doc.source.trim();
  const dirty = !!(name || speaker || opening || branches.some((b) => b.label || b.result));

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    first.current?.focus();
    return () => el.close();
  }, []);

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
    if (!dirty || window.confirm("放弃这场还没写入剧本的戏？")) onClose();
  }
  function change(patch: Partial<Scene>) {
    setScene({ ...scene, ...patch });
    setError("");
  }
  function editBranch(index: number, field: "label" | "result", value: string) {
    change({ branches: branches.map((b, i) => (i === index ? { ...b, [field]: value } : b)) });
  }

  return (
    <dialog
      ref={dialog}
      className="write-scene"
      aria-labelledby="scene-title"
      aria-describedby="scene-help"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <form
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement))
            return;
          e.preventDefault();
          const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("input, textarea"));
          fields[fields.indexOf(e.target) + 1]?.focus();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          let text: string;
          try {
            text = writeScene(doc.source, scene);
          } catch (err) {
            setError(err instanceof Error ? err.message : "请检查场景内容。");
            return;
          }
          onInsert(text, exit, entry);
        }}
      >
        <header>
          <h2 id="scene-title">
            <GitBranch />
            写一场戏
          </h2>
          <button type="button" aria-label="关闭" onClick={cancel}>
            <X />
          </button>
        </header>
        <div className="scene-fields">
          <p id="scene-help">
            {exit ? (
              "新场景将接在所选结局后面，原有对白全部保留。写入后可用撤销恢复原结局。"
            ) : append ? (
              <>
                新场景会追加到剧本末尾，保留原文。请检查前一段的出口，在需要接入处写下{" "}
                <code>{"-> " + (entry || "场景名")}</code>。
              </>
            ) : (
              "写下开场和 2 至 4 个选择。每个选择通往一个结局，写入后即可试玩。"
            )}
          </p>
          {exits.length > 0 && (
            <label>
              接在哪个结局后？
              <select value={exit} onChange={(e) => setExit(Number(e.target.value))}>
                <option value={0}>独立场景，稍后手动连接</option>
                {exits.map((e) => (
                  <option key={e.line} value={e.line}>
                    {e.name} · 第 {e.line} 行
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="scene-names">
            <label>
              场景名
              <input
                ref={first}
                required
                placeholder="末班渡船"
                value={name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              说话人（可选）
              <input
                list="scene-speakers"
                placeholder="留空写旁白"
                value={speaker}
                onChange={(e) => change({ speaker: e.target.value })}
              />
              <datalist id="scene-speakers">
                {doc.entries
                  .filter((e) => e.kind === "角色")
                  .map((e) => (
                    <option key={e.id} value={e.name} />
                  ))}
              </datalist>
            </label>
          </div>
          {entry && entry !== name.trim() && (
            <p role="status">段落名将使用「{entry}」，避开特殊字符和重名。</p>
          )}
          <label>
            开场对白
            <textarea
              required
              rows={2}
              placeholder="船就要开了。你还等他吗？"
              value={opening}
              onChange={(e) => change({ opening: e.target.value })}
            />
          </label>
          <div className="scene-branches">
            {branches.map(({ label, result }, i) => (
              <fieldset key={i}>
                <legend>选项 {i + 1}</legend>
                {branches.length > 2 && (
                  <button
                    type="button"
                    className="scene-remove"
                    aria-label={"删除选项 " + (i + 1)}
                    onClick={() => {
                      if (
                        (!label && !result) ||
                        window.confirm("删除选项 " + (i + 1) + " 和对应的结果？")
                      ) {
                        change({ branches: branches.filter((_, n) => n !== i) });
                      }
                    }}
                  >
                    <X />
                  </button>
                )}
                <input
                  required
                  aria-label={"选项 " + (i + 1)}
                  placeholder={["再等一会儿", "现在登船", "去码头找他", "把票让给别人"][i]}
                  value={label}
                  onChange={(e) => editBranch(i, "label", e.target.value)}
                />
                <label>
                  选择后的结果
                  <textarea
                    required
                    aria-label={"结果 " + (i + 1)}
                    rows={2}
                    placeholder={
                      [
                        "汽笛响过第三声，雾里终于出现了那把红伞。",
                        "船离开岸边。你攥紧了口袋里的第二张票。",
                        "售票亭的窗台上压着一封留给你的信。",
                        "小女孩接过船票，拼命朝甲板上的母亲挥手。",
                      ][i]
                    }
                    value={result}
                    onChange={(e) => editBranch(i, "result", e.target.value)}
                  />
                </label>
              </fieldset>
            ))}
          </div>
          {branches.length < 4 && (
            <button
              type="button"
              className="scene-add"
              onClick={() => {
                change({ branches: [...branches, { label: "", result: "" }] });
                requestAnimationFrame(() =>
                  dialog.current?.querySelector<HTMLInputElement>("fieldset:last-child input")?.focus(),
                );
              }}
            >
              <Plus />
              添加选项
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button type="submit">
            <Check />
            {exit ? "接入剧本" : append ? "追加到末尾" : "写入剧本"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
