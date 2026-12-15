# Canvas029 MCP 连接说明

## 1. 使用前提

1. 在项目目录启动页面：
   ```powershell
   npm run dev
   ```
2. 在浏览器打开并保持访问 `http://127.0.0.1:3000`（并在页面设置中配置好模型 Key）。

---

## 2. MCP 客户端配置

将以下 JSON 添加到你的 MCP 客户端配置中（如 Antigravity / Claude Code / Cursor）：

```json
{
  "mcpServers": {
    "canvas029": {
      "command": "node",
      "args": ["x:/Canvas/029/canvas029/local-bridge/mcp.mjs"],
      "env": {
        "CANVAS_BRIDGE_URL": "http://127.0.0.1:3000"
      }
    }
  }
}
```

---

## 3. 可用工具（共 20 个）

| 工具名 | 分类 | 说明 |
| --- | --- | --- |
| `canvas_bridge_status` | 连接与模型 | 检查当前是否已连接到浏览器画布标签页 |
| `canvas_get_state` | 连接与模型 | 获取当前所在页面与已打开的项目信息 |
| `canvas_list_models` | 连接与模型 | 查看可用图像/视频模型及支持的比例、分辨率与时长 |
| `canvas_estimate_price` | 连接与模型 | 按参数查实时价格（优先走上游 `/v1/pricing`，自动匹配当前线路） |
| `canvas_list_live_pricing` | 连接与模型 | 拉取上游 `/v1/pricing` 全部在线模型实时价格与档位 |
| `canvas_get_balance` | 连接与模型 | 查询当前账号的人民币钱包余额（`/v1/balance`） |
| `canvas_list_projects` | 项目管理 | 列出已有项目 |
| `canvas_create_project` | 项目管理 | 新建项目并可选立即打开 |
| `canvas_open_project` | 项目管理 | 打开指定项目 |
| `canvas_close_project` | 项目管理 | 保存并返回项目首页 |
| `canvas_get_graph` | 节点与连线 | 获取当前画布的全部节点与连线 |
| `canvas_add_node` | 节点与连线 | 新增节点，支持传入本地图片/音频路径或公网链接 |
| `canvas_update_node` | 节点与连线 | 修改节点提示词、模型、比例、分辨率或位置 |
| `canvas_delete_node` | 节点与连线 | 删除节点及其连线 |
| `canvas_connect_nodes` | 节点与连线 | 将上游参考节点连接到下游生成节点 |
| `canvas_disconnect_nodes` | 节点与连线 | 断开指定连线 |
| `canvas_auto_layout` | 节点与连线 | 按依赖关系一键自动整理排版，消除节点重叠 |
| `canvas_run_node` | 生成与导出 | 触发生成并等待完成，可直接把结果保存到本地 |
| `canvas_download_node_media` | 生成与导出 | 将节点当前的图片、视频或音频保存到本地 |
| `canvas_export_workflow` | 生成与导出 | 导出工作流文件（`.aistudio-flow`） |

---

## 4. 常用流程提示

- 先调用 `canvas_bridge_status` 确认连接正常，再通过 `canvas_list_projects` / `canvas_open_project` 进入目标画布。
- 上传本地素材可使用 `canvas_add_node` 传入 `imagePath` / `audioPath`（或公网 `imageUrl`），坐标可省略，新增节点默认自动避开重叠，也可随时调用 `canvas_auto_layout` 一键整理排版。
- 调用 `canvas_run_node` 触发生成，传入 `saveToPath` 可在生成完成后直接将图片/视频保存到本地；Kling / Vidu / Wan 等模型建议直接传公网图片链接。
