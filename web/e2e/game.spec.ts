import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Story } from "inkjs";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const player = (page: Page) => page.getByRole("region", { name: "玩家试玩" });

async function download(page: Page, name: RegExp) {
  await button(page, "导出").click();
  const pending = page.waitForEvent("download");
  await page.getByRole("menuitem", { name }).click();
  const file = await pending;
  return {
    name: file.suggestedFilename(),
    buffer: await readFile(await file.path()),
    mimeType: "application/octet-stream",
  };
}

test("免登录试玩，分支、任务、回退与运行包读档", async ({ page }, info) => {
  const api: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/api/")) api.push(req.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "试玩并写游戏剧本" }).click();
  await button(page, "接过信，走上海堤").click();
  await expect(button(page, "把蓝信交给岚")).toBeEnabled();
  const before = await player(page).innerText();
  await button(page, "把蓝信交给岚").click();
  await expect(player(page)).toContainText("留下的人");
  await button(page, "上一步").click();
  await expect(button(page, "把蓝信交给岚")).toBeEnabled();
  expect(await player(page).innerText()).toBe(before);
  await button(page, "买票，离开雾港").click();
  await expect(player(page)).toContainText("出海的人");
  await button(page, "重玩").click();
  await button(page, "摇头，直接去码头").click();
  await expect(button(page, "买票，离开雾港")).toBeEnabled();
  await expect(button(page, "把蓝信交给岚")).toHaveCount(0);
  const { buffer } = await download(page, /游戏运行包/);
  await info.attach("story.json", { body: buffer, contentType: "application/json" });
  const story = new Story(buffer.toString());
  expect(story.ContinueMaximally()).toContain("潮水");
  story.ChooseChoiceIndex(0);
  story.ContinueMaximally();
  const money = Number(story.variablesState.$("铜币"));
  expect([2, 3]).toContain(money);
  const save = story.state.ToJson();
  story.ChooseChoiceIndex(0);
  expect(story.ContinueMaximally()).toContain("留下的人");
  expect(story.variablesState.$("铜币")).toBe(money + 5);
  story.state.LoadJson(save);
  story.ChooseChoiceIndex(1);
  expect(story.ContinueMaximally()).toContain("出海的人");
  expect(story.variablesState.$("铜币")).toBe(money - 2);
  expect(api).toEqual([]);
});

test("新建、笔记、本机恢复、源码与备份往返", async ({ page }) => {
  await page.goto("/game");
  await button(page, "新建").click();
  await button(page, "开始写作").click();
  await page.getByLabel("剧本标题").fill("新故事");
  await button(page, "+ 分支").click();
  await button(page, "答应").click();
  await expect(player(page)).toContainText("好，我去。");
  for (const name of ["角色", "大纲", "世界观"]) {
    await button(page, name).click();
    await page.getByRole("textbox", { name }).fill("私人笔记" + name);
  }
  await page.reload();
  await expect(page.getByLabel("剧本标题")).toHaveValue("新故事");
  await expect(button(page, "答应")).toBeVisible();
  const backup = await download(page, /工程备份/);
  const source = await download(page, /Ink 源码/);
  expect(source.buffer.toString()).toContain("=== 答应 ===");
  expect((await download(page, /游戏运行包/)).buffer.toString()).not.toContain("私人笔记");
  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles(source);
  await button(page, "角色").click();
  await expect(page.getByRole("textbox", { name: "角色" })).toHaveValue("");
  await upload.setInputFiles(backup);
  for (const name of ["角色", "大纲", "世界观"]) {
    await button(page, name).click();
    await expect(page.getByRole("textbox", { name })).toHaveValue("私人笔记" + name);
  }
  await button(page, "工程").click();
  await expect(page.getByRole("menuitem", { name: /新故事/ })).toHaveCount(3);
  await page.getByRole("menuitem", { name: /雾港/ }).click();
  await expect(button(page, "接过信，走上海堤")).toBeEnabled();
});

test("错误行、错误稿备份、循环隔离与恢复", async ({ page }) => {
  await page.goto("/game");
  await button(page, "新建").click();
  await button(page, "开始写作").click();
  const edit = page.locator(".cm-content");
  await edit.click();
  await page.keyboard.insertText("天亮了。\n-> missing");
  await button(page, "定位到第 2 行").click();
  await expect(edit).toBeFocused();
  await button(page, "导出").click();
  await expect(page.getByRole("menuitem", { name: /游戏运行包/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.keyboard.press("Escape");
  expect((await download(page, /Ink 源码/)).buffer.toString()).toContain("missing");
  await page.locator('input[type="file"]').setInputFiles({
    name: "循环.ink",
    mimeType: "text/plain",
    buffer: Buffer.from("-> loop\n=== loop ===\n-> loop"),
  });
  await expect(player(page)).toContainText("运行超时", { timeout: 12000 });
  await button(page, "新建").click();
  await button(page, "开始写作").click();
  await button(page, "+ 任务").click();
  await button(page, "接下任务").click();
  await button(page, "交付任务").click();
  await expect(player(page)).toContainText("获得五枚金币");
});

test("两页修改同一稿保留双方内容", async ({ page, context }) => {
  await page.goto("/game");
  await expect(button(page, "新建")).toBeEnabled();
  const other = await context.newPage();
  await other.goto("/game");
  await expect(button(other, "新建")).toBeEnabled();
  await page.getByLabel("剧本标题").fill("第一份");
  await other.getByLabel("剧本标题").fill("第二份");
  await expect(other.getByRole("main").getByRole("alert")).toContainText("副本");
  await button(other, "工程").click();
  await expect(other.getByRole("menuitem", { name: /第一份/ })).toBeVisible();
  await expect(other.getByRole("menuitem", { name: /第二份/ })).toBeVisible();
});

test("存储被禁用时仍可下载备份", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("quota");
    };
  });
  await page.goto("/game");
  await page.getByLabel("剧本标题").fill("临时稿");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("未能保存");
  expect(JSON.parse((await download(page, /工程备份/)).buffer.toString()).title).toBe("临时稿");
});

test("窄屏切换写作与试玩，保留进度", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/game");
  await button(page, "试玩").click();
  await button(page, "接过信，走上海堤").click();
  await button(page, "写作").click();
  await button(page, "大纲").click();
  await button(page, "试玩").click();
  await expect(button(page, "把蓝信交给岚")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("从段落反查直接跳转来源，点击定位", async ({ page }) => {
  await page.goto("/game");
  await expect(button(page, "接过信，走上海堤")).toBeEnabled();
  await page.getByRole("button", { name: /^码头/ }).click();
  await expect(button(page, "送信 · 第 21 行")).toBeVisible();
  await button(page, "灯塔 · 第 10 行").click();
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.anchorNode?.textContent)).toContain("摇头");
});

test("输入中文后立即关闭，重开保留稿件，拒绝错误导入", async ({ page, context }) => {
  await page.goto("/game");
  await button(page, "新建").click();
  await button(page, "开始写作").click();
  await page.locator(".cm-content").click();
  await page.keyboard.insertText("岚：今晚我不走了。\n-> END");
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/game");
  await expect(player(reopened)).toContainText("今晚我不走了");
  await reopened.locator('input[type="file"]').setInputFiles({
    name: "broken.dramo.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"source":"不完整的工程"}'),
  });
  await expect(reopened.getByRole("main").getByRole("alert")).toContainText("导入失败");
  await expect(player(reopened)).toContainText("今晚我不走了");
});

test("从段落快捷试玩不修改稿件", async ({ page }) => {
  await page.goto("/game");
  await expect(button(page, "接过信，走上海堤")).toBeEnabled();
  const source = (await download(page, /Ink 源码/)).buffer;
  await button(page, "码头 23").click();
  await page.locator(".cm-content").press("ControlOrMeta+Enter");
  await expect(button(page, "买票，离开雾港")).toBeEnabled();
  await expect(button(page, "把蓝信交给岚")).toHaveCount(0);
  expect((await download(page, /Ink 源码/)).buffer.equals(source)).toBe(true);
});
