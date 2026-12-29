# 版本号与发布打包规范

本项目采用语义化版本号 **SemVer (`MAJOR.MINOR.PATCH`)**，用于统一管理 Web 端、Tauri 2 Windows 桌面端与安装包（`黑水基地-vX.Y.Z.exe`）的版本号。

---

## 1. 版本号三位含义与递增规则

格式：`MAJOR.MINOR.PATCH`（例如 `1.1.0`）

| 版本位 | 递增方式 | 适用场景 | 对应 Commit 前缀 |
| :--- | :--- | :--- | :--- |
| **MAJOR（主版本）** | `X+1.0.0` | 架构级重写、地图数据 Schema 不兼容升级、跨大版本里程碑 | `feat!:` / `refactor!:` 或正文包含 `BREAKING CHANGE` |
| **MINOR（次版本）** | `X.Y+1.0` | 新增功能模块、新增地图实体类型（如 3D 激光屏障）、采集/定位核心升级（如 WGC 窗口捕获）、重大 UI 或动画改版 | `feat:` / `feat(...):` |
| **PATCH（修订号）** | `X.Y.Z+1` | Bug 修复、性能优化、地图点位/闸口灯/房卡/激光校准、图标与视觉微调、重构、工具/文档/测试更新、常规打包 | `fix:` / `perf:` / `style:` / `refactor:` / `build:` / `chore:` / `docs:` / `test:` / `map:` |

### 软件版本与地图数据版本的区分
- **软件版本（App Version）**：每次 commit 与每次独立打包都会自动递增，同步覆盖全部 9 个工程配置/源码文件。
- **地图数据版本（Map Bundle Version）**：`maps/blackwater/v1.0.0` 与 `schemaVersion: "1.0.0"` 保持独立，不随软件日常小版本递增而改动。

---

## 2. 受统一脚本同步的全部版本文件

`tools/release/bump-version.mjs` 会一次性同步以下 9 个文件：

1. `package.json`
2. `apps/desktop/package.json`
3. `apps/web/package.json`
4. `packages/map-core/package.json`
5. `packages/map-three/package.json`
6. `packages/map-ui/package.json`
7. `apps/desktop/src-tauri/tauri.conf.json`
8. `apps/desktop/src-tauri/Cargo.toml`
9. `packages/map-core/src/bundleLoader.ts`（`CLIENT_VERSION`）

> `apps/desktop/src-tauri/src/lib.rs` 中通过 `env!("CARGO_PKG_VERSION")` 在编译期自动读取 `Cargo.toml` 的版本号，无需手动维护。

---

## 3. 自动递增机制

### 3.1 每次 Commit 自动递增（Git Hooks）
首次克隆仓库后执行一次即可启用仓库内置 Hook：

```bash
pnpm hooks:install
```

启用后（`.githooks/pre-commit` + `.githooks/commit-msg`）：
- **推荐工作流（精确区分 `major` / `minor` / `patch`）**：
  ```bash
  # 新功能提交（+minor）
  pnpm version:bump minor --stage
  git commit -m "feat: add new feature"

  # 破坏性提交（+major）
  pnpm version:bump major --stage
  git commit -m "feat!: breaking change"

  # 修复/校准/文档/重构（+patch，也可以省略 bump 直接 git commit，hook 会自动 +patch）
  git commit -m "fix: calibrate 1F gate light"
  ```
- **防重复递增**：若本次暂存区（staged diff）已经通过 `pnpm version:bump` 更新过版本号，`pre-commit` 只做一致性校验（`--check`），不会再次递增。
- **按 Commit Message 自动判断**：
  ```bash
  node tools/release/bump-version.mjs auto --message "feat: xxx" --stage
  ```
- **特殊跳过**（如极特殊修复提交）：设置环境变量 `SKIP_VERSION_BUMP=1`。

### 3.2 每次打包 exe 自动递增（一键打包）
使用内置打包命令，自动递增版本号并输出 `release/黑水基地-v<版本号>.exe`：

```bash
# 常规打包：自动 +patch 并生成 release/黑水基地-vX.Y.(Z+1).exe
pnpm package:exe

# 新功能发版打包：自动 +minor 并生成 release/黑水基地-vX.(Y+1).0.exe
pnpm package:exe -- --minor

# 大版本发版打包：自动 +major 并生成 release/黑水基地-v(X+1).0.0.exe
pnpm package:exe -- --major

# 仅在刚升完版本且不希望连跳版本时使用：保持当前版本号打包
pnpm package:exe -- --no-bump
```

> `release/` 目录已配置在 `.gitignore` 中，打包产物不会污染 Git 仓库。

---

## 4. 常用命令速查

| 命令 | 说明 |
| :--- | :--- |
| `pnpm version:check` | 校验全部 9 个版本文件是否一致 |
| `pnpm version:bump patch --stage` | 修订号 `+1` 并暂存版本文件 |
| `pnpm version:bump minor --stage` | 次版本号 `+1`（修订号归零）并暂存版本文件 |
| `pnpm version:bump major --stage` | 主版本号 `+1`（次/修订号归零）并暂存版本文件 |
| `pnpm version:bump -- --set 1.2.0` | 手动将全部 9 个文件校准为指定版本号 |
| `pnpm hooks:install` | 启用 `.githooks/` 自动版本递增 Git Hook |
| `pnpm package:exe` | 自动递增版本并打包 `release/黑水基地-vX.Y.Z.exe` |
