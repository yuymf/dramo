import { useCallback, useEffect, useRef, useState } from "react";
import type { Preview, Request, Start, Replay } from "@/lib/game/engine";

export function usePlayer(source: string) {
  const [start, restart] = useState<Start>({ source });
  const knot = start.source === source ? start.knot : undefined;
  const replay = start.source === source ? start.replay : undefined;
  const [preview, setPreview] = useState<Preview>({});
  const [busy, setBusy] = useState(true);
  const worker = useRef<Worker | null>(null);
  const timer = useRef<number>(0);

  const send = useCallback((data: Request) => {
    const player = worker.current;
    if (!player) return;
    setBusy(true);
    timer.current = window.setTimeout(() => {
      player.terminate();
      setPreview({ error: "运行超时，请检查是否存在没有选项或出口的循环跳转。" });
      setBusy(false);
    }, 5000);
    player.postMessage(data);
  }, []);

  useEffect(() => {
    if ((start.knot || start.replay) && start.source !== source) restart({ source });
    setPreview({});
    setBusy(true);
    if (!source.trim()) {
      setBusy(false);
      return;
    }
    const debounce = window.setTimeout(() => {
      const player = new Worker(new URL("../../lib/game/player.worker.ts", import.meta.url));
      worker.current = player;
      player.onmessage = ({ data }: MessageEvent<Preview>) => {
        window.clearTimeout(timer.current);
        setPreview((prev) => ("error" in data ? data : { ...prev, ...data }));
        setBusy(false);
      };
      player.onerror = () => {
        window.clearTimeout(timer.current);
        setPreview({ error: "无法启动试玩，请检查网络后重试。原稿仍可导出。" });
        setBusy(false);
      };
      send({ source, knot, replay });
    }, 350);
    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(timer.current);
      worker.current?.terminate();
      worker.current = null;
    };
  }, [source, start, knot, replay, send]);

  return {
    ...preview,
    busy,
    send,
    knot,
    seed: replay?.seed,
    replay: (replay: Replay) => restart({ source, replay }),
    reset: () => restart({ source }),
    from: (knot: string) => restart({ source, knot }),
  };
}
