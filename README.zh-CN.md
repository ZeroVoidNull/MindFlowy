<div align="center">

<img src="resources/icon.svg" width="96" height="96" alt="MindFlowy logo" />

# MindFlowy

跨平台桌面端与可自部署的思维导图应用，默认使用 FreeMind（`.mm`）格式并兼容 XMind（`.xmind`）。

[![CI](https://github.com/ZeroVoidNull/MindFlowy/actions/workflows/ci.yml/badge.svg)](https://github.com/ZeroVoidNull/MindFlowy/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/ZeroVoidNull/MindFlowy?include_prereleases)](https://github.com/ZeroVoidNull/MindFlowy/releases)

[English](README.md) · 简体中文

</div>

> [!NOTE]
> 本项目通过 Vibe coding 构建：大部分代码由 AI 编程助手在人工指导和审阅下完成。欢迎提交 Issue、代码审阅和 Pull Request。

---

## 功能特性

- **文档格式**：默认保存为 FreeMind `.mm` 格式（附带无损扩展元数据），支持导入和导出 `.xmind`（XMind Zen 与 XMind 8）以及 Obsidian JSON Canvas（`.canvas`）。
- **导入格式**：`.mm`、`.xmind`、`.canvas`、`.mmap`（MindManager）、`.opml`、Markdown、Mermaid。
- **导出格式**：PNG、SVG、PDF、Markdown、PPTX、DOCX、HTML、CSV、TXT、OPML、JSON Canvas（`.canvas`）、iCalendar（`.ics`），并支持通过插件扩展更多格式。
- **加密文档**：`.mfenc` 格式使用 AES-256-GCM 加密与 PBKDF2-SHA256 密钥派生，通过 Web Crypto API 在本地完成加解密。
- **多视图与布局**：提供导图画布、分屏（画布 + 大纲）、大纲、看板与甘特图五种视图；内置 14 种布局结构，包括思维导图、逻辑图、组织架构图、树形图、树形表格、括号图、鱼骨图、水平/垂直时间轴、四象限与二维矩阵。
- **演示模式与禅模式**：支持全屏幻灯片演示（`F5`，含激光笔、画笔批注与逐条展示），以及隐藏界面干扰的禅模式（内置正计时器与番茄钟）。
- **自定义标记与主题**：支持创建、导入和导出自定义图标与标记包；内置多套主题、深色模式与自定义主题编辑器。
- **插件系统**：支持注册工具栏按钮、检查器面板、右键菜单、状态栏、命令、节点徽标、导入导出器、主题与标记组，详见[插件开发文档](docs/plugin-development.md)（英文）。
- **AI 辅助与 MCP Server**（可选）：自行配置 API Key 后可接入 OpenAI 兼容或 Anthropic 兼容接口（含本地模型），支持文档/图片转导图与结构重组；同时内置原生 [MCP Server 与 CLI](docs/mcp-server.md)（英文），供 AI 编程助手直接读写和搜索本地或自部署导图。
- **同步与协作**：桌面端支持本地工作区、WebDAV 双向同步与 Git 版本管理；自部署服务端支持多用户独立空间、团队共享空间（角色权限）、TOTP 双因素验证、OIDC/OAuth2 单点登录与实时协同编辑。
- **多语言**：English、简体中文、繁體中文、日本語。
- **三种运行方式**：
  - **桌面端**：基于 Electron，支持 macOS、Windows、Linux，不启用账号功能时完全纯本地运行。
  - **自部署**：Node.js 服务端与 Web UI 打包在同一个 Docker 镜像里，支持多用户鉴权、服务端托管 AI 密钥与只读分享链接。
  - **纯静态 Web**：纯浏览器运行，数据保存在浏览器本地。

## 下载

### macOS 一键安装（推荐）

脚本会自动识别 Apple Silicon / Intel 架构、校验 SHA-256、安装到 `/Applications` 并移除 macOS 隔离属性，避免未签名应用被系统拦截：

```bash
curl -fsSL https://raw.githubusercontent.com/ZeroVoidNull/MindFlowy/main/install.sh | bash
```

> 可选参数：指定版本 `bash -s -- --version v2.0.0`、自定义目录 `--dir ~/Applications`、安装后不自动启动 `--no-open`。

### 手动下载安装包

桌面端预构建安装包发布在 [Releases](https://github.com/ZeroVoidNull/MindFlowy/releases) 页面：

| 平台 | 安装包格式 |
|---|---|
| macOS (Apple Silicon / Intel) | `.dmg`、`.zip` |
| Windows (x64 / arm64) | NSIS 安装包、便携版 `.exe` |
| Linux (x64 / arm64) | `.AppImage`、`.deb`、`.rpm` (x64) |

> [!WARNING]
> 当前发布的安装包**未进行代码签名**。
> - **macOS**：推荐使用上方安装脚本；若手动下载 `.dmg` / `.zip` 后系统提示应用无法打开或已损坏，请右键应用选择**打开**，或在终端执行：
>   `xattr -dr com.apple.quarantine /Applications/MindFlowy.app`
> - **Windows**：SmartScreen 可能会拦截未签名程序，点击**更多信息 → 仍要运行**继续。

## Docker 自部署

直接拉取 GHCR 预构建多架构镜像（`linux/amd64`、`linux/arm64`）：

```bash
docker run -d --name mindflowy \
  -p 3000:3000 \
  -v $(pwd)/data:/data \
  ghcr.io/zerovoidnull/mindflowy:latest
# 浏览器访问 http://localhost:3000
```

或使用 Docker Compose 从源码构建：

```bash
git clone https://github.com/ZeroVoidNull/MindFlowy.git
cd MindFlowy
docker compose up -d
# 浏览器访问 http://localhost:3000
```

数据保存在宿主机 `./data` 目录（容器内挂载为 `/data`）。常用环境变量如下：

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3000` | HTTP 监听端口 |
| `HOST` | `0.0.0.0` | 绑定地址 |
| `DATA_DIR` | `./data`（Docker 中为 `/data`） | 存放导图、账号、标记、插件与分享数据的目录 |
| `WEB_DIR` | `./dist-web` | Web 前端构建产物目录 |
| `MINDFLOWY_AUTH_MODE` | `multi-user`（若设置了 `MINDFLOWY_ACCESS_TOKEN` 则为 `token`） | 鉴权模式：`multi-user`（多用户独立空间）、`token`（单口令）或 `none`（免登录，仅限受信任内网） |
| `MINDFLOWY_ACCESS_TOKEN` | _(未设置)_ | 兼容单口令模式；设置后所有 `/api/*` 请求需携带 `Authorization: Bearer <token>` |
| `MINDFLOWY_AI_API_KEY` | _(未设置)_ | 设置后由服务端代理 AI 请求，客户端无需保存密钥 |
| `MINDFLOWY_AI_PROTOCOL` | `openai` | `openai` 或 `anthropic` |
| `MINDFLOWY_AI_BASE_URL` | 协议默认地址 | API 基础地址（如 `https://api.openai.com/v1`） |
| `MINDFLOWY_AI_MODEL` | _(未设置)_ | 默认模型标识 |

默认进入 `multi-user` 模式，首次打开页面时创建首位管理员账号。反向代理、OIDC 单点登录、备份与升级步骤详见[自部署指南](docs/self-hosting.md)（英文）。

> [!CAUTION]
> 服务端仅提供明文 HTTP。暴露到公网前，请通过反向代理启用 HTTPS，并**不要**在公网环境下使用 `MINDFLOWY_AUTH_MODE=none`。

## 本地开发

环境要求：**Node.js ≥ 22** 与 **pnpm**。

```bash
pnpm install

pnpm dev          # Electron 桌面端开发
pnpm dev:web      # 纯 Web 开发（浏览器本地存储模式）

pnpm typecheck    # TypeScript 类型检查
pnpm test         # 单元测试

pnpm build:web && pnpm build:server && pnpm start:server   # 构建并启动自部署服务端
pnpm build:mcp                                             # 构建 MCP Server CLI
```

### 目录结构

```
src/
  core/        无框架依赖的核心逻辑：模型、布局、编解码、插件、AI、同步、协作、i18n、主题
  components/  React 界面组件（画布、大纲、看板、甘特图、面板、演示模式）
  store/       Zustand 状态管理
  platform/    平台适配层（Electron、自部署服务端、浏览器本地）
electron/      Electron 主进程、Preload 与 IPC 处理
server/        自部署 Node.js HTTP/WebSocket 服务端（存储、多用户鉴权、SSO/2FA、实时协作、AI 代理）
mcp/           原生 MCP Server 与 CLI
tests/         Vitest 测试套件
resources/     应用图标与打包资源
```

## 相关文档

- [自部署指南](docs/self-hosting.md)（英文）
- [MCP Server 与 CLI](docs/mcp-server.md)（英文）
- [插件开发文档](docs/plugin-development.md)（英文）
- [架构概览](docs/architecture.md)（英文）
- [文件格式说明](docs/file-formats.md)（英文）

## 参与贡献

欢迎参与贡献。提交前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与[行为准则](CODE_OF_CONDUCT.md)。
如发现安全漏洞，请按 [SECURITY.md](SECURITY.md) 私下报告，**切勿**公开提交 Issue。

## 贡献者

- **ZeroVoidNull**（[@ZeroVoidNull](https://github.com/ZeroVoidNull)）— 创建者与维护者
- **Antigravity**（Google DeepMind）— AI 编程助手

## 许可证

[Apache License 2.0](LICENSE) © 2026 ZeroVoidNull

FreeMind、XMind 与 MindManager 为各自所有者的商标。MindFlowy 与上述品牌无关联关系，仅提供格式互通支持。
