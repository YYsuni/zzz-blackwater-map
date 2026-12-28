# vision-lab（阶段二：实时小地图视觉定位引擎与实验原型）

本目录用于《绝区零》黑水基地右上角小地图的离线标定、实时识别定位、轨迹记录与回放分析。

## 严格合规与开源红线
- 纯外部视觉只读：仅采集游戏客户区右上角小地图 ROI（内存中裁剪，不落盘完整游戏画面）。
- **严禁**读写游戏进程内存、注入 DLL、模拟键鼠操作，或读取/保存右下角 UID。
- 实机录制素材、原始第三方参考资料、实时排障日志与截图**严禁提交到公开仓库**（本地回归样本放在已 `.gitignore` 忽略的 `source/samples/`，运行日志写到系统临时目录或 `source/` 下）。

## 模块结构
- `calibration.py`：游戏客户区 `W × H` 归一化锚点、外圈亮环迭代 Kasa 拟合（实测残差 `0.16–0.24px`）、多线索小地图在场检测（橙黄角色箭头 + 6 点钟 `M` 键徽章 + 外圈亮环）。
- `features.py`：灰墙与红房边界融合提取、动态元素掩码（黄箭头/光晕/导航点、绿色宝箱/青色标点、白色梯井齿轮图标、左侧表耳缺口），以及双朝向估计（橙→黄梯度 `yawDeg` + 黄扇形 `viewYawDeg` / `viewFovDeg`）。
- `matcher.py`：复用 `generated/blackwater/<mapVersion>/slices/` 的反向加权平滑截断 Chamfer 匹配器（兼容同屏绘制相邻子层，如 `1f-main` 与 `1f-hub-mid`）与基于 `geometry.json` 的精确承载面求值（平面 + 斜坡重心插值 + 柱洞 `holes` / 边沿回退吸附）。
- `tracker.py`：2D 常速卡尔曼平滑 + 严格对齐 `contracts/player-pose.v1.schema.json` 的状态机（`tracking` / `uncertain` / `transition` / `lost`，仅在 `links.json` 已核验可通行连接附近进入 `transition`）。
- `win_capture.py`：Windows Per-Monitor DPI-Aware V2 纯外部只读抓帧（`GetClientRect` + `ClientToScreen` + `mss` 仅采集右上角小地图 ROI，1440p/4K 自动规范化到 `r_outer ≈ 100px`）。
- `live_server.py`：仅绑定 `127.0.0.1:17420` 的本机实时定位服务（托管 `apps/web/dist/` 或通过 `--dev-url` 指向 Vite HMR；提供 `/ws` 实时 `PlayerPose v1`、`/api/{status,windows,control,debug-roi.jpg}`、`pywebview` 独立窗口 `--window-mode app` 与可选飞行记录仪 `--log-dir`）。
- `analyze_session.py`：汇总实时跑图 `--log-dir` 生成的 `.jsonl` 与异常 ROI 快照，快速定位丢帧/失锁原因。
- `schema_check.py` / `run_offline.py`：离线 Schema 校验与回放 CLI（兼容 Matroska `.mkv` 1ms timebase）。

## 已实测定标参数与关键发现
- **客户区归一化小地图几何**（基于 1080p 与 2560×1440 实测）：
  - `(W - cx) / H = 0.26872`，`cy / H = 0.28044`，`r_outer / H = 0.08945`，`r_inner / r_outer = 0.94`
  - 比例尺 `ppu / r_outer = 0.0254`（`r_outer ≈ 100px` 时约 `2.54 px/unit`）
  - 6 点钟 `M` 键徽章中心相对小地图圆心偏移 `(+0.025, +1.374) * r_outer`
- **游戏实机特性**：
  - 小地图固定正北朝上（North-Up）、角色居中；红色房间属于有效可行走区。
  - 相邻子层会被同屏绘制（如在 `1f-main` 附近同时可见 `1f-hub-mid`），匹配器已使用反向加权截断 Chamfer 抗干扰。
  - `2F` 两条未验证弧线在 `links.json` 中保持 `navigable: false`，勿擅自改为可通行。
- **已验证基线**：
  - 1F 离线样本（15fps）：可见帧跟踪召回率 `114/119 (95.8%)`、`link-01` 过渡 `87/87`、`0` 次 `lost`、`p95 = 18.5ms`、`PoseSessionController` `206/206` 零拒绝。
  - 1F 实机 2560×1440（3840×2160 @ 175% DPI）：`ringErrPx = 0.16px`、`inlier = 94.7%`、`p95 = 12.3ms`、零跳点。

## 开发热更新启动（推荐，改 Vue/CSS/Three.js 毫秒级生效）
> 说明：本机当前未安装 Rust（`cargo` / `rustc`），实时定位桌面端先以 Python + `pywebview`（WebView2）+ Vite HMR 形态快速迭代。

1. 终端 1 启动 Vite 热更新（`127.0.0.1:5173`，已配置代理 `/api` 与 `/ws` 到 `127.0.0.1:17420`）：
```powershell
.\apps\web\node_modules\.bin\vite.cmd --config .\apps\web\vite.config.ts .\apps\web
```
2. 终端 2 启动实时定位服务并打开独立窗口（按需加 `--log-dir` 记录跑图日志）：
```powershell
python vision-lab/live_server.py `
  --port 17420 --fps 12 --window-mode app `
  --dev-url http://127.0.0.1:5173/ `
  --log-dir "$env:TEMP\blackwater-live-logs"
```

## 一键本地运行（使用已构建静态包 `apps/web/dist/`）
1. 《绝区零》画面设置使用 **「无边框全屏」** 或 **「窗口模式」**（支持 1080p / 1440p / 4K / 21:9）。
2. 修改前端后先打包：`.\apps\web\node_modules\.bin\vite.cmd build --config .\apps\web\vite.config.ts .\apps\web`
3. 双击根目录 `start-live-map.bat`（或运行 `.\start-live-map.ps1`），自动拉起 `http://127.0.0.1:17420/` 独立桌面窗口。

## 离线回归与日志分析命令
本地回归样本已放在 gitignored 的 `source/samples/`（不入 Git）：
```powershell
# 1F 完整窗口截图（剥离 40px Windows 标题栏）
python vision-lab/run_offline.py `
  --image source/samples/1f_full_window.webp `
  --client-top-crop 40 `
  --out-dir "$env:TEMP\bw-offline\shot" `
  --save-overlays

# 1F 录屏片段（15fps 采样，输出 PlayerPose v1 JSONL 与统计报告）
python vision-lab/run_offline.py `
  --video source/samples/1f_minimap_walk.mkv `
  --cx 500.35 --cy 313.28 --r-outer 100.04 `
  --sample-fps 15 `
  --out-dir "$env:TEMP\bw-offline\clip"

# 分析实机跑图日志
python vision-lab/analyze_session.py "$env:TEMP\blackwater-live-logs\<session>.jsonl"
```

## 前端 / 桌面端交互约定（延续请严格遵守）
- **做减法**：保持克制，不随便新增按钮和冗长提示文案；安全提示仅首次进入桌面端弹一次游戏风格「安全提示」弹窗（`localStorage` 键 `blackwater_desktop_disclaimer_ack_v2`）。
- **窗口控制权归用户**：绝不主动调整窗口尺寸，也绝不因窗口缩小自动切换纯净模式；不绑定快捷键切换纯净模式。
- **纯净模式**：仅由用户手动点击切换，隐藏四周 HUD，仅留左上状态/居中胶囊与右上退出纯净模式按钮。
- **平台差异**：桌面/本地模式把 GitHub 入口收在设置弹窗里（Web 端保持顶栏原样）；分享功能与文案已全部移除，暂不恢复。
- **3D 表现**：官方风格立面琥珀金角色标 + 走过轨迹持久保留（`maxTrailPoints = 20000`）+ 双 Pass 硬件 `GreaterDepth` 蓝透视遮挡表现 + 60fps 阻尼镜头跟随（用户手动拖拽即让权）。
- **游戏内按钮呼吸高光**：1.52s 黄绿循环（`#92c908 <-> #f7e70a`）+ 0.76s 2:1 尺寸呼吸，底板外扩覆盖原按钮，黑边本身不呼吸。

## 阶段二剩余待办
1. **2F / 3F 实机跑图校准**：开 `--log-dir` 实测 2F/3F 全路线、跨层连接与子层同屏干扰，用 `analyze_session.py` 针对性修补。
2. **最终构建与 Git 提交**：阶段二功能与视觉确认收口后，执行 `vitest` / `tsc` / `vite build`，核对 `git status` 无私密素材后提交。
3. **（可选）原生 Rust / Tauri 2 迁移**：若后续本机安装 Rust 工具链（`cargo` / `rustc`），再将 `vision-lab` 采集与匹配内核迁入 `apps/desktop/src-tauri/` 打包独立原生安装包。
