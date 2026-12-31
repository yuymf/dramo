export type Scene = {
  name: string;
  speaker: string;
  opening: string;
  branches: { label: string; result: string }[];
};

// Reserve declarations, not dialogue or jumps. A writer may already have
// linked to this scene before creating it.
export function sceneName(source: string, title: string, count: number) {
  const clean = title
    .trim()
    .replace(/[^\w\u4e00-\u9fff]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!clean) return "";
  const base = /[\u4e00-\u9fff]/.test(clean) ? clean : "场景_" + clean;
  const used = new Set<string>();
  for (const line of source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n")) {
    const declaration = line.match(
      /^\s*(?:=+\s*(?:function\s+)?|(?:VAR|CONST|EXTERNAL|~\s*temp)\s+|[-*+]+\s*\(\s*)([\w\u4e00-\u9fff]+)/,
    );
    if (declaration) used.add(declaration[1]);
    if (/^\s*LIST\s/.test(line)) {
      for (const word of line.split("//")[0].match(/[\w\u4e00-\u9fff]+/g) ?? []) used.add(word);
    }
  }
  let name = base;
  let suffix = 2;
  while (
    used.has(name) ||
    Array.from({ length: count }, (_, i) => used.has(ending(name, i))).some(Boolean)
  ) {
    name = base + "_" + suffix++;
  }
  return name;
}

function ending(name: string, index: number) {
  return name + "_结局" + (index + 1);
}

// Ink removes comments before it parses escapes. Separate both characters in
// // and /*, and protect line-leading declarations even in multiline dialogue.
function literal(text: string) {
  return text
    .trim()
    .split(/\r\n?|\n/)
    .map((raw) =>
      raw
        .trim()
        .replace(/[\\{}[\]|#~/*+<>=-]/g, "\\$&")
        .replace(/^(?:VAR|CONST|LIST|EXTERNAL|INCLUDE|TODO)\b/, "\\$&"),
    )
    .join("\n");
}

export function writeScene(source: string, scene: Scene) {
  const { branches } = scene;
  if (branches.length < 2 || branches.length > 4) throw new Error("请为场景写 2 至 4 个选项。");
  const name = sceneName(source, scene.name, branches.length);
  if (!name) throw new Error("场景名中请至少写一个汉字、英文字母或数字。");
  if (!scene.opening.trim()) throw new Error("请写下开场对白或旁白。");
  if (/[\r\n]/.test(scene.speaker)) throw new Error("说话人请写在同一行。");
  const opening = (scene.speaker.trim() ? scene.speaker.trim() + "：" : "") + scene.opening.trim();
  const labels = new Set<string>();
  const choices = branches.map(({ label, result }, i) => {
    const text = label.trim();
    if (!text || /[\r\n]/.test(text)) throw new Error("请在一行内写好选项 " + (i + 1) + "。");
    if (labels.has(text)) throw new Error("选项 " + (i + 1) + " 和前面的选项重复了，请换个说法。");
    labels.add(text);
    if (!result.trim()) throw new Error("请补充选项 " + (i + 1) + " 的结果。");
    return "* [" + literal(text) + "] -> " + ending(name, i);
  });
  const endings = branches.map(({ result }, i) =>
    ["=== " + ending(name, i) + " ===", literal(result), "-> END"].join("\n"),
  );
  const entry = ["=== " + name + " ===", literal(opening), ...choices].join("\n");
  return [source.trim() ? "" : "-> " + name, entry, ...endings].filter(Boolean).join("\n\n");
}

// Only offer explicit, standalone endings. Leave inline and conditional diverts alone.
export function sceneExits(source: string) {
  let name = "开场";
  const raw = source.split("\n");
  const lines = source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .split("\n");
  return lines.flatMap((text, i) => {
    const knot = text.match(/^\s*={2,}\s*([^=(/]+)/);
    if (knot) name = knot[1].trim();
    return /^->\s*END\s*$/.test(text) && /^->\s*END\s*$/.test(raw[i]) ? [{ name, line: i + 1 }] : [];
  });
}
