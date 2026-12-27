# vision-lab（二期离线视觉实验区）

本目录专用于二期右上角小地图视觉定位的离线 Python + OpenCV 实验与标定脚本，**严禁随首版 Web 或 Windows 安装包分发**。

## 预期输入与约束
1. 实机录制素材（1080p / 1440p / 2160p 非对称路口镜头旋转、角色转向与直行片段），由用户本地保存。
2. 基准模板直接读取 `generated/blackwater/<mapVersion>/slices/<sublayerId>/` 下的 `walkable.png`、`edges.png`、`distance.f32` 与 `slice.json`。
3. 离线输出事件严格遵循 `contracts/player-pose.v1.schema.json`，可直接拖入前端「位姿回放调试器」回放验证。
4. 纯外部视觉只读，不读写游戏内存、不注入 DLL、不模拟任何键鼠操作。
