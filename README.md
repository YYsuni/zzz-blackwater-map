# 黑水基地 3D 战术互动地图（Darkwater Research Center 3D Map）

面向《绝区零》「黑水基地」三层建筑（1F 能源层 / 2F 实验层 / 3F 阿塔庄园）的 **Web + Windows 桌面端（Tauri 2）同源 3D 战术沙盘地图**。

- 在线访问：https://zzz-blackwater.yysuni.com/

## 特性亮点

- **浅色立体建筑沙盘**：哑光灰白建筑体块 + 中深灰开放可行走地面 + 满厚齐平暗红门禁房 + 对称青色闸口指示灯 + 动画黑白条纹跨层电梯连线。
- **游戏风格工业风 HUD**：高对比黑黄工业风胶囊按钮、连续呼吸酸青绿 ↔ 金黄高亮色、左下角楼层与视角双上拉菜单、居中悬浮缩放条、统一深黑凹槽卡片与游戏同源 `开启 / 关闭` 下拉控件。
- **原生 WebGL 3D 标注系统**：区域名称始终置顶防遮挡，战术点位与 167 个独立物资坐标点真实参与 3D 深度遮挡、不聚合且按需展开，点击仅弹出标注与详情卡不强制拉镜。
- **多视角与战术路线规划**：支持沙盘（3D 弱透视）、战术（正交俯视）、自由（360° 立体观察）、分层切片、建筑爆炸展开，以及基于已核验连通图的层内/跨层路径规划。
- **数据校验与双端同源**：结构化 JSON 地图包（SHA-256 校验与损坏回退）+ `PlayerPose v1` 合成位姿回放协议（收纳于开发者模式）。

## 仓库结构

```text
├── apps/
│   ├── web/              # Vue 3 + Vite Web 应用
│   └── desktop/          # Tauri 2 + Rust 原生视觉定位与路线优化 Windows 桌面客户端
├── packages/
│   ├── map-core/         # 地图数据加载校验、坐标转换、Dijkstra 寻路、PlayerPose v1 协议
│   ├── map-three/        # Three.js 3D 建筑沙盘引擎、Canvas2D 降级渲染器与同源高清图标生成
│   └── map-ui/           # 双端共享 Vue 3 交互界面
├── maps/blackwater/      # 结构化地图数据包（v1.0.0 / demo-1）
├── generated/            # 9 个逻辑分层栅格切片（walkable / edges / distance.f32 / slice.json）
├── contracts/            # PlayerPose v1 JSON Schema 与合成回放样本
└── tools/map-build/      # 离线地图数据与分层切片构建管线（零依赖 Node ESM，pnpm map:build）
```

## 快速开始

需要 **Node.js 20+** 与 **pnpm 9+**；Windows 桌面端本地开发与打包需 **Rust（MSVC 工具链）**、**Visual Studio C++ 生成工具 + Windows SDK** 与 **WebView2**。

```bash
# 1. 安装依赖
pnpm install

# 2. 启动 Web 本地开发服务器（默认 http://localhost:5173/）
pnpm dev:web

# 3. 启动 Windows 桌面端本地开发（Tauri 2 + Rust 原生引擎 + Vite HMR，零 Python 依赖）
pnpm --filter @blackwater/desktop tauri:dev

# 4. 全仓类型检查、前端单元测试与 Rust 引擎单元测试
pnpm typecheck
pnpm test
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml

# 5. 生产构建（Web / Desktop 前端包 / Windows NSIS 安装包）
pnpm build:web
pnpm build:desktop
pnpm --filter @blackwater/desktop tauri:build
```

## 桌面端架构说明

实时小地图视觉定位、Win32 只读抓帧、路线优化与存储管理均由 `apps/desktop/src-tauri/src/vision/` 原生 Rust 引擎实现，通过 Tauri 2 IPC `Channel` 与前端通信，**零本地 HTTP/WS 端口、全仓零 Python 依赖**。地图与 9 层切片离线构建工具位于 `tools/map-build/build-maps.mjs`（可通过 `pnpm map:build` 重编与同步双端静态数据包）。

## 参考与合规说明

- 初始地图几何与点位基线参考自 [B站视频 BV1fmCmzoEYh](https://www.bilibili.com/video/BV1fmCmzoEYh/) 附带的社区 HTML 地图资源，谨此致谢。
- 本项目为社区粉丝向战术地图工具，采用外部结构化数据与纯前端 3D 渲染实现，**不读取/修改游戏内存、不注入 DLL、不模拟任何键鼠操作**。
- 《绝区零》相关美术概念、专有名词及商标归米哈游 / HoYoverse 所有。
