"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Dices, FilePenLine, Heart, ScrollText, X } from "lucide-react";
import { empty, type Manuscript } from "@/lib/game/project";
import { starters } from "@/lib/game/starters";
import "./new-game.css";

const blank = { id: "blank", title: "空白工程", summary: "从第一句对白或旁白开始。", doc: empty };
const options = [blank, ...starters];
const icons = new Map([
  ["blank", FilePenLine],
  ["romance", Heart],
  ["quest", ScrollText],
  ["roguelike", Dices],
]);

type Props = {
  onCreate: (doc: Manuscript) => void;
  onClose: () => void;
};

export function NewGame({ onCreate, onClose }: Props) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState(blank);
  const [title, setTitle] = useState("");
  const line = chosen.doc.source.match(/^([^\s：]+)：(.+)$/m);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    first.current?.focus();
    return () => el.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="new-game"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onCreate({ ...structuredClone(chosen.doc), title: title.trim() || chosen.doc.title });
        }}
      >
        <header>
          <h2 id={heading}>新建工程</h2>
          <button type="button" onClick={onClose} aria-label="关闭">
            <X />
          </button>
        </header>
        <div className="ng-body">
          <fieldset aria-label="选择模板">
            {options.map((option) => {
              const Icon = icons.get(option.id)!;
              const active = chosen.id === option.id;
              return (
                <label key={option.id}>
                  <input
                    type="radio"
                    name="template"
                    ref={option === blank ? first : undefined}
                    checked={active}
                    value={option.id}
                    aria-label={option.title}
                    onChange={() => setChosen(option)}
                  />
                  <Icon aria-hidden />
                  <strong>{option.title}</strong>
                  {active && <Check aria-hidden />}
                  <span>{option.summary}</span>
                </label>
              );
            })}
          </fieldset>
          <section className="ng-preview" aria-label="模板预览" aria-live="polite">
            <p className="ng-summary">{chosen.summary}</p>
            {line ? (
              <>
                <h3>{chosen.doc.title}</h3>
                <blockquote>
                  <strong>{line[1]}</strong>
                  {line[2]}
                </blockquote>
              </>
            ) : (
              <>
                <h3>空白稿纸</h3>
                <p>直接写下旁白，或用「角色名：台词」写对白。</p>
              </>
            )}
          </section>
        </div>
        <footer>
          <label>
            工程名称
            <input
              type="text"
              autoComplete="off"
              value={title}
              placeholder={chosen.doc.title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229))
                  event.preventDefault();
              }}
            />
          </label>
          <button type="submit">开始写作</button>
        </footer>
      </form>
    </dialog>
  );
}
