import { nanoid } from "nanoid";
import { parseEntries, sampleEntries, type WorldEntry } from "./world";

export const sections = {
  source: "剧本",
  outline: "大纲",
  world: "世界观",
  cast: "角色",
};
export type Section = keyof typeof sections;
export type Manuscript = Record<Section | "title", string> & { entries: WorldEntry[] };

export const sample: Manuscript = {
  entries: sampleEntries,
  title: "雾港最后一班船",
  outline:
    "第一幕　涨潮前\n守灯员想托你送一封迟到了七年的信。\n\n第二幕　海堤\n雾里可能有搁浅的邮船，也可能只有潮水。\n\n第三幕　选择\n登船离开，或让收信人知道真相。",
  world:
    "雾港每年只通一次船。潮水漫过钟楼的第三阶，港口便要再等一年。\n\n铜币可以购买船票。蓝信封上的鲸尾是旧航线的标志。",
  cast: "阿灯｜守灯员\n说话简短，从来不说再见。七年前，他替姐姐收起一封退信。\n\n岚｜渡船船长\n阿灯的姐姐。她每年都来，假装只为收船票。\n\n玩家｜邮差\n刚被裁撤的最后一名邮差，口袋里还有两枚铜币。",
  source: `VAR 铜币 = 2
VAR 有信 = false
-> 灯塔

=== 灯塔 ===
潮水漫过第二级台阶。末班船还在等你。
阿灯：邮差，最后帮我跑一趟吧。
他递来一封印着鲸尾的蓝信。
* [接过信，走上海堤] -> 送信
* [摇头，直接去码头] -> 码头

=== 送信 ===
~ 有信 = true
~ temp 骰子 = RANDOM(1, 6)
{骰子 > 3:
    雾里搁浅的邮船上，有一枚旧铜币。
    ~ 铜币 = 铜币 + 1
- else:
    一阵浪扑过来，你把信藏进衣襟。
}
-> 码头

=== 码头 ===
岚：船票两枚。你要去哪儿？
* {有信} [把蓝信交给岚] -> 回港
* {铜币 >= 2} [买票，离开雾港] -> 远航

=== 回港 ===
~ 有信 = false
~ 铜币 = 铜币 + 5
岚：他总算肯写信了。
她付了五枚铜币，把缆绳重新系紧。
结局 · 留下的人
-> END

=== 远航 ===
~ 铜币 = 铜币 - 2
{有信:信上的鲸尾被海水洇开了。}
雾港的灯，第一次在你身后亮起。
结局 · 出海的人
-> END`,
};

export const empty: Manuscript = {
  entries: [],
  title: "未命名剧本",
  source: "",
  outline: "",
  world: "",
  cast: "",
};

export const snippets = [
  ["对白", "角色：在这里写一句对白。"],
  [
    "分支",
    "* [答应] -> 答应\n* [拒绝] -> 拒绝\n\n=== 答应 ===\n好，我去。\n-> END\n\n=== 拒绝 ===\n下次吧。\n-> END",
  ],
  [
    "任务",
    "VAR 已接任务 = false\nVAR 奖励 = 0\n* [接下任务]\n    ~ 已接任务 = true\n    -> 交付\n* [离开] -> END\n\n=== 交付 ===\n* {已接任务} [交付任务]\n    ~ 已接任务 = false\n    ~ 奖励 = 奖励 + 5\n    获得五枚金币。\n    -> END",
  ],
  [
    "随机事件",
    "~ temp 点数 = RANDOM(1, 6)\n{点数 > 3:\n    你发现了宝箱。\n- else:\n    这里空无一物。\n}",
  ],
  ["结局", "结局 · 归途\n-> END"],
];

export function readFile(name: string, text: string): Manuscript {
  if (/\.ink$/i.test(name)) return { ...empty, title: name.slice(0, -4), source: text };
  const data = JSON.parse(text);
  if (!data || !["title", ...Object.keys(sections)].every((key) => typeof data[key] === "string")) {
    throw new Error("请选择 Dramo 工程备份或 .ink 源码。运行时 JSON 无法恢复原稿。");
  }
  const { title, source, outline, world, cast } = data;
  return { title, source, outline, world, cast, entries: parseEntries(data.entries) };
}

const prefix = "dramo.game.";
export const activeKey = "dramo.lastGame";
export const newKey = () => prefix + nanoid();

export function library() {
  const entries = [];
  const damaged = [];
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    try {
      entries.push({ key, doc: readFile(key, raw), raw });
    } catch {
      damaged.push({ key, raw });
    }
  }
  return { entries, damaged };
}
