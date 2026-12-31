import { useEffect, useRef } from "react";
import { ChevronRight, RotateCcw, Undo2, Play } from "lucide-react";
import type { usePlayer } from "./usePlayer";

export function Preview({
  player,
  locate,
  extend,
}: {
  player: ReturnType<typeof usePlayer>;
  locate: (line: number) => void;
  extend?: () => void;
}) {
  const { frame, busy, error, warnings, send, reset } = player;
  const changed = new Map(frame?.changes);
  const display = (v: string) => (v === "true" ? "是" : v === "false" ? "否" : v);
  const reading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    reading.current?.scrollTo(0, 0);
  }, [frame, error]);
  const line = error?.match(/line (\d+)/i)?.[1];
  return (
    <section className="game-player" aria-label="玩家试玩">
      <div className="game-bar">
        <h2>
          <Play size={15} fill="currentColor" />
          试玩
        </h2>
        <button disabled={busy || !frame?.path.length} onClick={() => send({ undo: true })}>
          <Undo2 />
          上一步
        </button>
        <button onClick={reset}>
          <RotateCcw />
          重玩
        </button>
      </div>
      <div ref={reading} className="game-read" aria-live="polite" aria-busy={busy}>
        {player.seed !== undefined && (
          <div className="game-start">路线回放 · 种子 {player.seed} · 可回退更改选择</div>
        )}
        {player.knot && <div className="game-start">从「{player.knot}」开始 · 使用初始变量</div>}
        {error && (
          <div role="alert">
            无法试玩<p>{error}</p>
            {line && <button onClick={() => locate(Number(line))}>定位到第 {line} 行</button>}
          </div>
        )}
        {!frame && !error && <p>{busy ? "正在编译…" : "写下正文，这里会显示玩家读到的故事。"}</p>}
        {frame && (
          <>
            {frame.path.length > 0 && (
              <div className="game-path">
                {frame.path.map((choice, i) => (
                  <button
                    key={i}
                    title="回到这次选择之前"
                    disabled={busy}
                    onClick={() => send({ undo: true, to: i })}
                  >
                    {choice}
                    <ChevronRight />
                  </button>
                ))}
              </div>
            )}
            <p>{frame.text}</p>
            <div className="game-choices">
              {frame.choices.map((choice, i) => (
                <button key={i} disabled={busy} onClick={() => send({ choice: i })}>
                  <span>{choice}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            {!frame.choices.length && (
              <div className="game-end">
                — 本次试玩结束 —
                {extend && (
                  <button disabled={busy} onClick={extend}>
                    续写这个结局 <ChevronRight />
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {!!warnings?.length && (
          <details>
            <summary>编译提示（{warnings.length}）</summary>
            {warnings.join("\n")}
          </details>
        )}
      </div>
      {!!frame?.variables.length && (
        <dl className="game-vars">
          {frame.variables.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {changed.has(name) && <span>{display(changed.get(name)!)} → </span>}
                {display(value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
