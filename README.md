# Business Acceptance Agent

Local-first **业务验收 Agent** monorepo：人登录 + CDP 附着 + 用例执行 + 报告；操作台与 CLI 共用 daemon API。

## 文档

- [docs/SPEC.md](./docs/SPEC.md) — 产品与架构基线  
- [docs/DATA.md](./docs/DATA.md) — SQLite 与数据模型  
- [docs/LAYOUT.md](./docs/LAYOUT.md) — Monorepo 与模块边界  

## 结构

```text
apps/
  daemon/     # HTTP + JobWorker（唯一执行权威）
  cli/        # HTTP 客户端
  web/        # Vite + React 操作台
packages/
  schema/ ports/ config/ data/ drivers/ tools/ skills/ core/ api-client/
```

## 要求

- Node.js ≥ 20  
- pnpm 9+  

## 快速开始

```bash
pnpm install
cp .env.example .env

# 终端 1：daemon
pnpm dev:daemon

# 终端 2：操作台
pnpm dev:web

# CLI（需 daemon 已启动）
pnpm baa -- health
```

默认 daemon：`http://127.0.0.1:7777`  
操作台 dev：`http://127.0.0.1:5173`（代理到 daemon）

## 数据目录

默认 `./data`（可用 `BAA_DATA_DIR` 覆盖）：

- `baa.sqlite`  
- `artifacts/runs/...`  

## 开发约定

- **组合根**仅在 `apps/daemon`  
- Web / CLI 只通过 `@baa/api-client` 访问能力  
- 业务不直连 SQL / CDP；经 ports / tools / drivers  

远程 Git 仓库创建后：

```bash
git remote add origin <your-github-url>
```
