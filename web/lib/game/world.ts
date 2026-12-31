export const worldKinds = ["角色", "阵营", "地点", "道具", "任务"] as const;
export type WorldKind = (typeof worldKinds)[number];
export type WorldEntry = {
  id: string;
  kind: WorldKind;
  name: string;
  aliases: string[];
  description: string;
  links: { targetId: string; label: string }[];
};

export const sampleEntries: WorldEntry[] = [
  {
    id: "keeper",
    kind: "角色",
    name: "阿灯",
    aliases: ["守灯员"],
    description:
      "七年前，他替姐姐收起一封退信。现在雾港要撤去最后一条邮路，他终于把信递给了邮差。\n\n说话简短，从来不说再见。紧张时会把灯芯拨亮。",
    links: [
      { targetId: "captain", label: "姐姐" },
      { targetId: "tower", label: "值守于" },
      { targetId: "delivery", label: "委托" },
    ],
  },
  {
    id: "captain",
    kind: "角色",
    name: "岚",
    aliases: ["船长"],
    description: "末班船的船长。她每年都来，假装只为收船票。只有读过蓝信，她才会把缆绳重新系紧。",
    links: [
      { targetId: "letter", label: "等待" },
      { targetId: "pier", label: "停靠于" },
    ],
  },
  {
    id: "player",
    kind: "角色",
    name: "邮差",
    aliases: ["玩家"],
    description: "雾港最后一位邮差，口袋里有两枚铜币。是否接下委托由玩家决定。",
    links: [
      { targetId: "post", label: "曾供职于" },
      { targetId: "delivery", label: "可接取" },
    ],
  },
  {
    id: "post",
    kind: "阵营",
    name: "雾港邮局",
    aliases: ["旧邮局"],
    description: "在钟楼下经营了半个世纪。航线裁撤后，柜台后只剩一枚鲸尾邮戳和一本未送达名册。",
    links: [{ targetId: "letter", label: "曾退回" }],
  },
  {
    id: "tower",
    kind: "地点",
    name: "灯塔",
    aliases: ["守灯室"],
    description: "故事的起点。海雾里最后能看见的地方，塔门正对着通往海堤的路。",
    links: [{ targetId: "pier", label: "沿海堤抵达" }],
  },
  {
    id: "pier",
    kind: "地点",
    name: "码头",
    aliases: ["雾港码头"],
    description: "两条路线在这里会合。潮水漫过钟楼的第三级台阶，渡船便要离港。船票两枚铜币。",
    links: [],
  },
  {
    id: "letter",
    kind: "道具",
    name: "蓝信",
    aliases: ["蓝信封", "鲸尾"],
    description: "一封迟到七年的信。鲸尾是旧航线的标志，遇水会洇开。交信后从背包移除。",
    links: [],
  },
  {
    id: "coin",
    kind: "道具",
    name: "铜币",
    aliases: ["旧铜币"],
    description: "初始两枚。海堤事件可能再获得一枚，交信获得五枚，买票消耗两枚。",
    links: [],
  },
  {
    id: "delivery",
    kind: "任务",
    name: "送信",
    aliases: ["有信", "交信"],
    description:
      "接下阿灯的委托，带着蓝信走到码头。\n\n交给岚后清除持信状态，获得五枚铜币，达成「留下的人」。没有接信也能买票离开。",
    links: [
      { targetId: "letter", label: "需要" },
      { targetId: "captain", label: "交给" },
      { targetId: "coin", label: "奖励五枚" },
    ],
  },
];

function nonempty(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}

export function parseEntries(value: unknown): WorldEntry[] {
  if (!Array.isArray(value)) throw new Error("设定库格式有误。");
  const ids = new Set<string>();
  const names = new Set<string>();
  const entries: WorldEntry[] = value.map((item) => {
    if (
      !item ||
      !nonempty(item.id) ||
      !worldKinds.includes(item.kind) ||
      !nonempty(item.name) ||
      typeof item.description !== "string" ||
      !Array.isArray(item.aliases) ||
      !item.aliases.every(nonempty) ||
      !Array.isArray(item.links)
    ) {
      throw new Error("请检查条目的名称、类别、别名和关系。");
    }
    const { id, name, kind, description, aliases, links } = item as WorldEntry;
    if (ids.has(id)) throw new Error("条目标识重复。");
    const key = kind + name.trim().toLowerCase();
    if (names.has(key)) throw new Error("此分类下已有同名条目，请修改名称。");
    ids.add(id);
    names.add(key);
    const targets = new Set<string>();
    return {
      id,
      name: name.trim(),
      kind,
      description,
      aliases: [...new Set(aliases.map((a) => a.trim()))].filter((a) => a !== name.trim()),
      links: links.map((link) => {
        if (!link || !nonempty(link.targetId) || !nonempty(link.label) || link.targetId === id) {
          throw new Error("请填写关系并选择其他条目。");
        }
        const pair = JSON.stringify([link.targetId, link.label.trim()]);
        if (targets.has(pair)) throw new Error("存在重复的关系。");
        targets.add(pair);
        return { targetId: link.targetId, label: link.label.trim() };
      }),
    };
  });
  if (entries.some((entry) => entry.links.some((link) => !ids.has(link.targetId)))) {
    throw new Error("关系指向了不存在的条目。");
  }
  return entries;
}

export function removeEntry(entries: WorldEntry[], id: string): WorldEntry[] {
  return entries
    .filter((entry) => entry.id !== id)
    .map((entry) => ({
      ...entry,
      links: entry.links.filter((link) => link.targetId !== id),
    }));
}

// Match aliases literally, including punctuation. Avoid matching "Ann" inside "Joanne".
function nameMatch(entry: WorldEntry, text: string) {
  const terms = [entry.name, ...entry.aliases].sort((a, b) => b.length - a.length);
  const lower = text.toLowerCase();
  for (const term of terms) {
    const needle = term.toLowerCase();
    if (!needle) continue;
    for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, i + 1)) {
      if (/^[a-z0-9_]/.test(needle) && /[a-z0-9_]/.test(lower[i - 1] ?? "")) continue;
      const end = i + needle.length;
      if (/[a-z0-9_]$/.test(needle) && /[a-z0-9_]/.test(lower[end] ?? "")) continue;
      return { start: i, end };
    }
  }
}

export function entriesForLine(entries: WorldEntry[], text: string): WorldEntry[] {
  return entries.filter((entry) => nameMatch(entry, text));
}

// Strip comments without moving line numbers.
function scriptLines(source: string) {
  return source
    .replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, " "))
    .split("\n");
}

// Suggestions only. Unconfirmed names are never added to the world or exported.
export function unlistedSpeakers(entries: WorldEntry[], source: string) {
  const known = new Set(
    entries
      .filter((entry) => entry.kind === "角色")
      .flatMap((entry) => [entry.name, ...entry.aliases].map((name) => name.toLowerCase())),
  );
  const speakers: { name: string; line: number }[] = [];
  scriptLines(source).forEach((line, index) => {
    if (/^\s*(?:VAR|CONST|LIST|EXTERNAL|INCLUDE|TODO)\b/.test(line)) return;
    const speaker = line.match(
      /^\s*([\p{L}][\p{L}\p{N}·.'’_ -]{0,23}?)\s*(?:（[^）]*）|\([^)]*\))?\s*[:：]\s*(?!->)[^/#\s]/u,
    );
    if (!speaker) return;
    const name = speaker[1].trim();
    if (/^(旁白|场景|时间|地点|提示|选项|任务|结局|角色|系统|else)$/.test(name)) return;
    if (!known.has(name.toLowerCase())) {
      speakers.push({ name, line: index + 1 });
      known.add(name.toLowerCase());
    }
  });
  return speakers;
}

export function entryReferences(entry: WorldEntry, source: string) {
  let scene = "开场";
  return scriptLines(source).flatMap((line, index) => {
    const text = line.trim();
    const heading = text.match(/^={2,}\s*([^=(]+)/);
    if (heading) scene = heading[1].trim();
    const match = nameMatch(entry, text);
    return match ? [{ ...match, line: index + 1, scene, text }] : [];
  });
}
