# Canvas029 CLI 连接说明

## 1. 使用前提

1. 在项目目录启动页面：
   ```powershell
   npm run dev
   ```
2. 在浏览器打开并保持访问 `http://127.0.0.1:3000`（并在页面设置中配置好模型 Key）。
3. 验证连接：
   ```powershell
   npm run cli -- status
   ```

> 也可直接运行：`node x:/Canvas/029/canvas029/local-bridge/cli.mjs <命令>`；或在项目根目录执行一次 `npm link` 后在任意目录使用 `canvas029`。

---

## 2. 查看状态、模型、实时查价与余额

```powershell
npm run cli -- status
npm run cli -- state
npm run cli -- models --category IMAGE
npm run cli -- models --category VIDEO
npm run cli -- price --model HappyWan --resolution 720p --duration 8s
npm run cli -- price --list --capability video
npm run cli -- balance
```

---

## 3. 项目管理

```powershell
npm run cli -- projects list
npm run cli -- projects create "新画布项目"
npm run cli -- projects open <projectId>
npm run cli -- projects close
npm run cli -- projects rename <projectId> "新名称"
npm run cli -- projects delete <projectId>
```

---

## 4. 上传素材、连线、生成与导出

```powershell
# 查看当前画布节点与连线
npm run cli -- graph

# 添加本地图片 / 音频节点（坐标可省略，默认自动避开已有节点重叠；也支持 https:// 公网图片链接）
npm run cli -- nodes add --type ORIGINAL_IMAGE --title "角色参考" --image ./ref.png
npm run cli -- nodes add --type AUDIO --title "配音" --audio ./voice.mp3

# 添加生图 / 生视频节点
npm run cli -- nodes add --type TEXT_TO_IMAGE --title "概念图" --model BananaPro --ratio 16:9 --resolution 2k --prompt "赛博朋克雨夜街道"

# 修改节点、连接或断开连线，以及一键自动整理排版
npm run cli -- nodes update <nodeId> --prompt "新提示词" --resolution 4k
npm run cli -- nodes connect <sourceNodeId> <targetNodeId>
npm run cli -- nodes disconnect --source <sourceNodeId> --target <targetNodeId>
npm run cli -- layout --direction LR

# 运行生成并保存结果到本地（Kling / Vidu / Wan 等模型建议直接传公网图片链接）
npm run cli -- nodes run <nodeId> --out ./output.png

# 单独下载节点结果或导出工作流
npm run cli -- nodes download <nodeId> --out ./media.png
npm run cli -- workflow export --out ./workflow.aistudio-flow
```

---

## 5. 常用参数

- `--url <url>` / `CANVAS_BRIDGE_URL`：指定页面地址（默认 `http://127.0.0.1:3000`）
- `--client <clientId>`：同时打开多个标签页时指定目标标签页
- `--timeout <ms>`：自定义超时时间（`nodes run` 默认 `600000`ms）
- `--help`：查看全部命令参数
