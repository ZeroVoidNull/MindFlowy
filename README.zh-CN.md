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
> 本项目为 Vibe coding 产物：大部分代码由 AI 编程助手在人工指导与审阅下编写。欢迎提交 Issue、代码审阅与 Pull Request。

---

## 功能特性

- **文档格式**：默认保存为 FreeMind `.mm` 格式，支持导入和导出 `.xmind`（XMind Zen 与 XMind 8）。
- **导入格式**：`.mm`、`.xmind`、`.mmap`（MindManager）、`.opml`、Markdown、Mermaid。
- **导出格式**：PNG、SVG、PDF、Markdown、PPTX、DOCX、HTML、CSV、TXT、OPML，支持通过插件扩展更多格式。
- **加密文档**：`.mfenc` 格式使用 AES-256-GCM 加密与 PBKDF2-SHA256 密钥派生，通过 Web Crypto API 在本地完成加解密。
- **多视图**：导图画布、大纲、看板、甘特图。
- **演示模式**：以全屏幻灯片形式演示导图（`F5`）。
- **禅模式**：精简界面的专注编辑模式，内置正计时器与番茄钟。
- **自定义标记**：支持创建、导入和导出自定义图标与标记包。
- **插件系统**：支持注册工具栏按钮、检查器面板、右键菜单、状态栏、命令、节点徽标、导入导出器、主题与标记组。参见[插件开发文档](docs/plugin-development.md)（英文）。
- **AI 辅助**（可选）：需自行配置 API Key，支持 OpenAI 兼容与 Anthropic 兼容接口（含本地模型）。
- **主题**：内置多套主题与暗色模式。
- **多语言**：English、简体中文、繁體中文、日本語。
- **部署方式**：
  - **桌面端**：基于 Electron，支持 macOS、Windows、Linux。
  - **自部署**：Node.js 服务端与 Web UI 打包于单一 Docker 镜像，支持访问口令鉴权、服务端托管 AI 密钥与只读分享链接。
  - **纯静态 Web**：纯浏览器运行，数据仅存储在本地。

## 截图

截图将在后续更新中补充。

## 下载

### macOS 一键安装（推荐）

自动识别 Apple Silicon / Intel 架构、校验 SHA-256、安装至 `/Applications` 并自动移除 macOS 隔离属性（避免未签名应用被系统拦截无法打开）：

```bash
curl -fsSL https://raw.githubusercontent.com/ZeroVoidNull/MindFlowy/main/install.sh | bash
```

> 可选参数：指定版本 `bash -s -- --version v1.0.1`、自定义目录 `--dir ~/Applications`、安装后不自动启动 `--no-open`。

### 手动下载安装包

桌面端预构建安装包发布在 [Releases](https://github.com/ZeroVoidNull/MindFlowy/releases) 页面：

| 平台 | 安装包格式 |
|---|---|
| macOS (Apple Silicon / Intel) | `.dmg`、`.zip` |
| Windows (x64 / arm64) | NSIS 安装包、便携版 `.exe` |
| Linux (x64 / arm64) | `.AppImage`、`.deb`、`.rpm` (x64) |

> [!WARNING]
> 当前发布的安装包**未进行代码签名**。
> - **macOS**：推荐使用上方一键安装脚本；若手动下载 `.dmg`/`.zip` 后系统提示应用无法打开或已损坏，请右键应用选择**打开**，或执行：
>   `xattr -dr com.apple.quarantine /Applications/MindFlowy.app`
> - **Windows**：SmartScreen 可能会拦截未签名程序，点击**更多信息 → 仍要运行**继续。

## Docker 自部署

拉取 GHCR 预构建多架构镜像（`linux/amd64`、`linux/arm64`）：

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

数据保存在 `./data` 目录。完整的环境变量说明见[英文 README](README.md#self-hosting-with-docker) 与[自部署指南](docs/self-hosting.md)。

> [!CAUTION]
> 未设置 `MINDFLOWY_ACCESS_TOKEN` 时，**任何可访问该服务的主机均可读取和修改全部文档**。
> 暴露至公网前，请设置强口令并通过反向代理启用 HTTPS。

## 本地开发

环境要求：**Node.js ≥ 22** 与 **pnpm**。

```bash
pnpm install
pnpm dev          # Electron 桌面端开发
pnpm dev:web      # 纯 Web 开发（浏览器本地存储模式）
pnpm typecheck    # TypeScript 类型检查
pnpm test         # 单元测试
```

## 参与贡献

欢迎参与贡献。提交前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与[行为准则](CODE_OF_CONDUCT.md)。
如发现安全漏洞，请遵循 [SECURITY.md](SECURITY.md) 私下报告，**切勿**公开提交 Issue。

## 许可证

[Apache License 2.0](LICENSE) © 2026 ZeroVoidNull
