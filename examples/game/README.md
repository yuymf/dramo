# 把同一份剧本放进游戏

从 Dramo 的「导出 → 游戏运行包」下载 JSON，以下用 `story.json` 代指。三个样例都读取这个文件。要继续写作请保留 `.ink` 源码或含笔记的 `.dramo.json` 工程备份。

## Web / TypeScript

安装 `npm install inkjs@2.4.1`，复制 [web.ts](web.ts)，将运行包放在静态资源根目录。页面提供一个空的 `<main id="story"></main>`。

```ts
import { play } from "./web";

const response = await fetch("/story.json");
if (!response.ok) throw new Error("剧本加载失败");
const json = await response.text();
const root = document.getElementById("story")!;
const game = play(json, root);
```

在玩家决定存档时调用 `game.save()`，将返回对象与游戏进度一起持久化。读档调用 `play(json, root, saved)` 并保存新返回值。变量示例为 `game.story.variablesState.$("铜币")`。

## Godot .NET

使用 C# 版 Godot。取 [Ink 1.2.1 官方发布包](https://github.com/inkle/ink/releases/tag/v1.2.1) 中的 `ink-engine-runtime.dll`，按上游许可要求分发。在项目目录下放入该 DLL 和 `story.json`，在 .csproj 的 Project 内添加引用。

```xml
<ItemGroup>
  <Reference Include="ink-engine-runtime">
    <HintPath>ink-engine-runtime.dll</HintPath>
  </Reference>
</ItemGroup>
```

把 [DramoReader.cs](godot/DramoReader.cs) 挂到 Node 并构建。默认读取 `res://story.json`。启动后在输出窗口查看正文与选项，将按钮绑定到 `Choose(index)`。导出游戏时将 JSON 加入非资源文件过滤器。本样例需要 .NET，未验证原生 GDScript。

## Unity

按 [Ink Unity Integration](https://github.com/inkle/ink-unity-integration) 安装官方插件，复制 [DramoReader.cs](unity/DramoReader.cs) 到 Assets 并挂到 GameObject。把运行包作为 TextAsset 拖入 Story Json 字段，进入播放模式。脚本把文本和选项写入控制台，可在 Button 的 On Click 绑定 `Choose(int)`。若希望由插件重新编译源码，仅导入 `.ink`，避免同名生成文件覆盖手工导入的 JSON。此样例还需 Unity 编辑器实测。

## 用《雾港最后一班船》验收

1. 开场看到两个选项。选择 0 接信，检查「有信」为真，铜币为 2 或 3。记录码头的正文、铜币和存档。
2. 选择 0 交信，铜币增加 5，走到「留下的人」。
3. 读回码头存档，选择 1 买票，铜币减少 2，走到「出海的人」。
4. 重开后选择 1 拒绝接信，此时只能买票。

C# 用 `Story.state.ToJson()` 和 `Story.state.LoadJson(saved)` 保存和恢复 Ink 进度。当前段落已经被读取，需同时保存并重绘 Passage 和 `Story.currentChoices`。在同一份运行包上验证读档。示例的铜币是剧情变量，若接入真实背包，要由宿主游戏统一处理发奖、重复领取和读档。
