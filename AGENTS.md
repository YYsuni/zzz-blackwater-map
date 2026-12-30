# Blackwater Base Map — Agent & Project Rules

本项目为《绝区零》黑水基地三层 3D 战术地图（Web + Windows Tauri 2 原生 Rust 桌面端）。所有 AI Agent 与开发者在提交代码或打包发布时**必须**遵守以下规则。

---

## 1. 版本号规则（SemVer `MAJOR.MINOR.PATCH`）

### 1.1 软件版本 vs 地图数据版本（严格解耦）
- **软件/客户端版本号（App Version）**：遵循 `MAJOR.MINOR.PATCH`（如 `1.0.1`、`1.1.0`），由 `tools/release/bump-version.mjs` 统一同步到以下 9 个文件（`apps/desktop/src-tauri/src/lib.rs` 通过 `env!("CARGO_PKG_VERSION")` 自动跟随 `Cargo.toml`）：
  1. `package.json`
  2. `apps/desktop/package.json`
  3. `apps/web/package.json`
  4. `packages/map-core/package.json`
  5. `packages/map-three/package.json`
  6. `packages/map-ui/package.json`
  7. `apps/desktop/src-tauri/tauri.conf.json`
  8. `apps/desktop/src-tauri/Cargo.toml`
  9. `packages/map-core/src/bundleLoader.ts`（`CLIENT_VERSION`）
- **地图数据包版本（Map Bundle Version）**：`maps/blackwater/v1.0.0` 与 `schemaVersion: "1.0.0"` 属于数据结构/赛季地图版本，**不要**随软件常规提交或打包修改，仅在地图数据结构破坏性变更或新赛季地图发布时调整。

### 1.2 递增哪一位的判定标准

| 版本位 | 示例 | 触发场景 | 对应 Commit 前缀 |
| :--- | :--- | :--- | :--- |
| **MAJOR**（主版本） | `1.2.3 -> 2.0.0` | 架构级重写、地图数据 Schema 不兼容升级、跨大版本里程碑 | `feat!:` / `refactor!:` 或正文含 `BREAKING CHANGE` |
| **MINOR**（次版本） | `1.0.4 -> 1.1.0` | 新增功能模块、新实体类型（如激光屏障）、采集/定位引擎重大升级（如 WGC）、明显交互或动画改版 | `feat:` / `feat(...):` |
| **PATCH**（修订号） | `1.1.0 -> 1.1.1` | Bug 修复、性能优化、地图标点/闸口灯/房卡/激光坐标校准、图标与样式微调、重构、工具脚本、文档、测试、常规重新打包 | `fix:` / `perf:` / `style:` / `refactor:` / `chore:` / `docs:` / `test:` / `build:` / `map:` |

### 1.3 每次 Commit 必须递增版本号
- **Agent 在每次 `git commit` 前必须执行**：
  1. 根据本次改动内容按上表判断版本位（`major` / `minor` / `patch`）；
  2. 先运行 `pnpm.cmd version:bump <patch|minor|major> --stage`（或 `node tools/release/bump-version.mjs auto --message "<commit msg>" --stage`），将同步后的 9 个版本文件一并纳入本次 commit；
  3. 仓库已配置 `.githooks/pre-commit`（通过 `pnpm.cmd hooks:install` 启用）：若直接 `git commit` 且尚未升版本，hook 会自动按 `patch` 递增并暂存；若已手动/由 Agent 升过版本，hook 只校验 9 个文件版本一致，**不会重复递增**。
- 禁止在同一次 commit 中跳过版本同步或只改其中一个 `package.json`。

### 1.4 每次打包 exe 必须递增版本号并规范命名
- **必须**使用统一打包脚本：
  - 常规打包（自动 `+patch`）：`pnpm.cmd package:exe`
  - 含新功能打包（自动 `+minor`）：`pnpm.cmd package:exe -- --minor`
  - 大版本打包（自动 `+major`）：`pnpm.cmd package:exe -- --major`
  - 若刚刚已经在本次提交里升过版本且不希望连跳两个版本，可显式传 `--no-bump`：`pnpm.cmd package:exe -- --no-bump`（但默认每次独立打包都自动递增版本号）。
- 产物统一输出到 `release/黑水基地-v<MAJOR.MINOR.PATCH>.exe`（`release/` 已加入 `.gitignore`，禁止提交 `release/` 目录），并同步最新一版到 `apps/web/public/downloads/` 供 Vercel + Cloudflare 静态托管（每次打包自动清理旧版 `.exe`，仅保留当前最新版本）。

---

## 2. 仓库开发与校验约定

- **Windows Shell**：PowerShell 下优先使用 `pnpm.cmd`；调用 `cargo` / `tauri` 时确保 `$env:USERPROFILE\.cargo\bin` 在 `PATH` 中。
- **地图数据同步**：修改 `maps/blackwater/v1.0.0/features.json` 或 `tools/map-build/build-maps.mjs` 后，必须运行 `pnpm.cmd map:build` 同步到 `apps/web/public` 与 `apps/desktop/public`。
- **提交前校验**：涉及前端/TS 改动运行 `pnpm.cmd typecheck` 与 `pnpm.cmd test`；涉及 Rust 改动运行 `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`。
- **合规红线**：桌面端定位严格限定为只读外部视觉采集（WGC 窗口 ROI 裁切 / GDI 兜底），严禁读取游戏进程内存、注入 DLL、保存整屏游戏截图或接触右下角 UID 区域；临时诊断日志仅限开发模式写入 `%TEMP%\blackwater-live-logs\` 并定期清理。

详细版本号说明与命令速查见 [docs/VERSIONING.md](./docs/VERSIONING.md)。
