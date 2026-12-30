# 黑水基地 · B站学习视频同步扩展（Chrome / Edge MV3）

极简浏览器扩展，用于在用户自己的浏览器中观看白名单 B 站黑水基地攻略视频时，将播放进度实时同步到黑水基地 3D 战术地图。

## 隐私与合规说明
- **零敏感权限**：`manifest.json` 的 `permissions` 为空，不读取 Cookie、账号登录态、浏览历史或网络请求。
- **严格白名单 & 单向只读**：仅在白名单 BV 号（当前为 `BV1xdk9zXEwd`）页面只读 `<video>.currentTime`，不控制 B 站播放/暂停/跳转、不修改 B 站页面元素、不屏蔽广告、不搬运视频。
- **纯本地中转**：仅在浏览器本机的 B 站标签页与黑水地图标签页（`https://zzz-blackwater.yysuni.com/` 及本地开发地址）之间单向同步秒数，不连接任何外部服务器。

## 安装方式（Chrome / Edge）
1. 打开扩展管理页：`chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角 **「开发者模式」**。
3. 点击 **「加载已解压的扩展程序」**，选择本目录 `extensions/blackwater-video-sync`。
4. 打开黑水基地地图网页（`https://zzz-blackwater.yysuni.com/`）并在「路线 → 学习视频」点击 **「去 B 站观看」**，在 B 站播放器中播放或拖动进度条即可单向实时同步到 3D 地图。
