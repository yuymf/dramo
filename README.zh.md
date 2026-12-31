<div align="center">
  <img src="docs/assets/logo.png" alt="Dramo" width="72" height="72">

# Dramo

**写一个选择，试玩两种结局。开源游戏与影视剧本工作台。**

[**直接打开游戏工作台**](https://yuymf.github.io/dramo/) · [从零写一个任务](docs/game-writing.md) · [下载独立版](https://github.com/yuymf/dramo/releases/latest)

[![Node.js](https://img.shields.io/badge/node-22.12%2B-brightgreen?style=flat-square)](https://nodejs.org)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](./docker-compose.yml)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square&logo=next.js)](./web)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](./LICENSE)

[English](README.md) · [中文](#) · [架构](docs/architecture.md) · [环境与部署](docs/env-and-deploy.md) · [API](docs/api-reference.md)
</div>

<p align="center">
  <img src="docs/assets/game.png" alt="Dramo 游戏剧本与试玩" width="100%">
</p>

## 先玩《雾港最后一班船》

[打开示例](https://yuymf.github.io/dramo/)，接下阿灯的信，在码头交信领取五枚铜币。再按「上一步」，买票离开。写作和试玩免登录，无需密钥或数据库。

- **写场景**。点「新建」选空白稿、角色恋爱、RPG 任务或肉鸽事件。填好对白、选项和结果就能试玩。走到结尾，点「续写这个结局」接下一场。
- **[剧情树](docs/assets/game-graph.png)** 会标出刚走过的路线。点节点查看分支条件、跳回原文，或直接从这个段落试玩。编辑器里也可以用 ⌘ / Ctrl + Enter。
- **[设定库](docs/assets/game-world.png)** 把人物、地点、阵营、道具和任务连起来。给人物添加别名，在引用列表里找出说过这句话的场景。
- **[剧情审查](docs/assets/game-review.png)** 在本机试走分支，列出选项、结局和每一步的变量变化。回放同一随机结果，退回任意选择继续试。可选 AI 审查能核对一条试玩路线、单个段落或全文。[本机版](docs/local-game.md) 可选 LM Studio 中的对话模型。在线版使用自填接口，核对请求并确认后才会发送所选内容。
- **导出与接入**。用单文件 Ink 写对白、任务和随机事件。导出 `.ink` 源码，或将运行包 JSON 交给 [Web、Godot .NET 或 Unity](examples/game/README.md)。

**请备份原稿。** 稿件保存在当前站点的浏览器存储中。清理站点数据前，用「导出 → 工程备份」保存含正文、笔记和设定库的 `.dramo.json`。运行包无法恢复工程。未公开稿件建议使用独立本地域名或本机服务。

[36 秒操作演示](docs/assets/game-demo.mp4) · [中文写作入门](docs/game-writing.md) · [完整改造计划](docs/game-roadmap.md) · [反馈问题](https://github.com/yuymf/dramo/issues/new?template=game.md)

## 本地使用游戏版

推荐 Node.js 22.12+ 和 npm。在仓库根目录运行以下命令，打开 [游戏工作台](http://localhost:12323/game)。

```bash
npm ci
npm run dev:web
```

想用本机 AI 审查，可下载 [Dramo 本机版](https://github.com/yuymf/dramo/releases/latest) 并解压。在 Mac 上双击「启动 Dramo.command」，其他平台执行 `node serve.mjs`。打开 [本机工作台](http://127.0.0.1:18589/)，按[本机版指南](docs/local-game.md)连接 LM Studio。只需静态网页时，直接部署包内的 `dist/`。

## 影视工作区

影视项目使用 Next.js、Hono、AgentOS 和 PostgreSQL，需要注册或登录。

```
Nginx (:80)  →  Web (:12323 / :3000)  +  /api/* → Server (:12321)  →  AgentOS (:12322)
```

## 功能

- 🎬 **剧本工作区** — 场次、对白、大纲、节拍，同一份文档真相源
- ✨ **有边界的 AI 改写** — 选区 / 场次 / 实体 / 大纲预览，接受或拒绝
- 🧍 **推导实体** — 角色、地点、道具从正文来，不是另一套平行数据
- 🖼️ **分镜 + SD 池** — A1111 兼容 worker 池（`SD_WORKERS`）出静帧
- 🐳 **一键 Docker** — Compose 拉起 web / API / AgentOS / Postgres / Nginx

## 部署完整影视工作区（Docker）

```bash
git clone https://github.com/yuymf/dramo.git
cd dramo
./deploy/setup-dramo.sh    # 生成 .env 密钥并 docker compose up -d --build
# 访问 http://localhost
```

或手动：

```bash
cp .env.example .env
# 生产必填：ENCRYPTION_KEY=$(openssl rand -hex 32)
docker compose up -d --build
```

运维：`./deploy/logs.sh [service] [-f]` · `./deploy/update.sh`

> **实话：** 完整产品依赖 Postgres + Hono + AgentOS。全栈一键路径是 Docker Compose。单独的 `web/` 可以挂到 Vercel（需设置 `BACKEND_API_URL` 指向已部署的 API）——**不是**全栈一键上 Vercel。

[![Deploy web with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fyuymf%2Fdramo&root-directory=web&env=BACKEND_API_URL,NEXT_PUBLIC_API_URL&envDescription=BACKEND_API_URL%20must%20point%20at%20your%20deployed%20Hono%20API%20(full%20stack%20still%20needs%20Docker).&envLink=https%3A%2F%2Fgithub.com%2Fyuymf%2Fdramo%2Fblob%2Fmain%2Fdocs%2Fenv-and-deploy.md&project-name=dramo-web&repository-name=dramo)

## 环境变量

根目录 `.env`（见 [`.env.example`](.env.example)）：

| 变量 | 必需 | 用途 |
|:---|:---:|:---|
| `ENCRYPTION_KEY` | **生产必填** | 64 位 hex；加密 `UserLLMConfig` |
| `DB_PASSWORD` | 是 | Postgres 密码 |
| `AGENTOS_KEY` | 是 | api ↔ agentos 共享密钥 |
| `PUBLIC_URL` | 是 | 对外 Origin |
| `PORT` | 否 | Nginx 宿主端口（默认 `80`） |
| `SD_WORKERS` | 出图需要 | JSON worker 池；容器内勿写 `127.0.0.1` |

LLM 密钥在界面 **设置 → LLM 配置** 填写，不进进程环境变量。本地开发见 [docs/env-and-deploy.md](docs/env-and-deploy.md)。

## 本地开发（不全用 Docker）

```bash
npm install
cd agentos && pip install -r requirements.txt && cd ..

docker run -d --name dramo-pg \
  -e POSTGRES_DB=dramo -e POSTGRES_USER=dramo -e POSTGRES_PASSWORD=dramo_secret \
  -p 5432:5432 postgres:15-alpine

cp server/env.example server/.env
npm run prisma:generate && npm run prisma:migrate
npm run dev
```

## 架构

| 服务 | 技术栈 | 端口 |
|:---|:---|:---|
| **web** | Next.js 15 + React 19 + Tailwind v4 | 12323 / 3000 |
| **server** | Hono v4 + Prisma 5 + PostgreSQL | 12321 |
| **agentos** | FastAPI + Agno | 12322 |
| **nginx** | 反向代理 | 80 |

## 许可证

[MIT](./LICENSE) © 2026 Yuymf
