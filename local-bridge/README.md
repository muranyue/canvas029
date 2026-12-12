# Canvas029 本地连接指南（MCP / CLI）

无需额外安装软件或 npm 包，保持页面在浏览器打开即可通过 MCP 或 CLI 上传素材、编排节点并保存生成结果。两者彼此独立，按需使用其一即可：

- **只接 MCP**：查看 [local-bridge/MCP.md](./MCP.md)
- **只用 CLI**：查看 [local-bridge/CLI.md](./CLI.md)

---

## 快速开始

1. 启动页面：
   ```powershell
   npm run dev
   ```
2. 浏览器打开 `http://127.0.0.1:3000`（并在设置中填好模型 Key）。
3. 命令行验证连接：
   ```powershell
   npm run cli -- status
   ```
