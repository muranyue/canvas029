import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Icons } from './Icons';
import { canvasBridgeClient, isLocalBridgeEnvironment } from '../services/canvasBridgeClient';

interface LocalBridgeDocsModalProps {
    isOpen: boolean;
    onClose: () => void;
}

type DocsTab = 'MCP' | 'CLI' | 'MARKDOWN';
type MarkdownScope = 'MCP' | 'CLI' | 'ALL';

interface BridgeStatusResponse {
    ok: boolean;
    bridgeVersion?: string;
    mcpScriptPath?: string;
    cliScriptPath?: string;
    clients?: Array<{
        clientId: string;
        connectedAt: number;
        lastSeenAt: number;
        meta?: Record<string, any>;
    }>;
}

const MCP_TOOL_GROUPS = [
    {
        title: '连接与模型',
        tools: [
            { name: 'canvas_bridge_status', desc: '检查当前是否已连接到浏览器画布标签页' },
            { name: 'canvas_get_state', desc: '获取当前所在页面与已打开的项目信息' },
            { name: 'canvas_list_models', desc: '查看可用图像/视频模型及支持的比例、分辨率与时长' },
            { name: 'canvas_estimate_price', desc: '按参数查实时价格（优先走上游 /v1/pricing，自动匹配当前线路）' },
            { name: 'canvas_list_live_pricing', desc: '拉取上游 /v1/pricing 全部在线模型实时价格与档位' },
            { name: 'canvas_get_balance', desc: '查询当前账号的人民币钱包余额（/v1/balance）' },
        ],
    },
    {
        title: '项目管理',
        tools: [
            { name: 'canvas_list_projects', desc: '列出已有项目' },
            { name: 'canvas_create_project', desc: '新建项目并可选立即打开' },
            { name: 'canvas_open_project', desc: '打开指定项目' },
            { name: 'canvas_close_project', desc: '保存并返回项目首页' },
        ],
    },
    {
        title: '节点与连线',
        tools: [
            { name: 'canvas_get_graph', desc: '获取当前画布的全部节点与连线' },
            { name: 'canvas_add_node', desc: '新增节点，支持传入本地图片/音频路径或公网链接' },
            { name: 'canvas_update_node', desc: '修改节点提示词、模型、比例、分辨率或位置' },
            { name: 'canvas_delete_node', desc: '删除节点及其连线' },
            { name: 'canvas_connect_nodes', desc: '将上游参考节点连接到下游生成节点' },
            { name: 'canvas_disconnect_nodes', desc: '断开指定连线' },
            { name: 'canvas_auto_layout', desc: '按依赖关系一键自动整理排版，消除节点重叠' },
        ],
    },
    {
        title: '生成与导出',
        tools: [
            { name: 'canvas_run_node', desc: '触发生成并等待完成，可直接把结果保存到本地' },
            { name: 'canvas_download_node_media', desc: '将节点当前的图片、视频或音频保存到本地' },
            { name: 'canvas_export_workflow', desc: '导出工作流文件（.aistudio-flow）' },
        ],
    },
];

export const LocalBridgeDocsModal: React.FC<LocalBridgeDocsModalProps> = ({ isOpen, onClose }) => {
    const [activeTab, setActiveTab] = useState<DocsTab>('MCP');
    const [mdScope, setMdScope] = useState<MarkdownScope>('MCP');
    const [statusData, setStatusData] = useState<BridgeStatusResponse | null>(null);
    const [statusError, setStatusError] = useState<string | null>(null);
    const [isCheckingStatus, setIsCheckingStatus] = useState(false);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    const originUrl = useMemo(() => {
        if (typeof window === 'undefined') return 'http://127.0.0.1:3000';
        return window.location.origin.replace(/localhost/i, '127.0.0.1');
    }, []);

    const isLocalHost = useMemo(() => isLocalBridgeEnvironment(), []);
    const selfClientId = useMemo(() => canvasBridgeClient.getClientId(), []);

    const refreshStatus = useCallback(async () => {
        setIsCheckingStatus(true);
        setStatusError(null);
        try {
            const response = await fetch('/__canvas_bridge/status', {
                method: 'GET',
                headers: { Accept: 'application/json' },
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const data = (await response.json()) as BridgeStatusResponse;
            if (!data?.ok) {
                throw new Error('Bridge status returned not ok');
            }
            setStatusData(data);
        } catch (err) {
            setStatusData(null);
            setStatusError(
                err instanceof Error
                    ? `未检测到本地服务（${err.message}）。请先执行 npm run dev 启动页面。`
                    : '未检测到本地服务。'
            );
        } finally {
            setIsCheckingStatus(false);
        }
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        void refreshStatus();
    }, [isOpen, refreshStatus]);

    const handleCopy = async (id: string, text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedId(id);
            window.setTimeout(() => {
                setCopiedId((prev) => (prev === id ? null : prev));
            }, 2000);
        } catch {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            try {
                document.execCommand('copy');
                setCopiedId(id);
                window.setTimeout(() => {
                    setCopiedId((prev) => (prev === id ? null : prev));
                }, 2000);
            } finally {
                document.body.removeChild(textarea);
            }
        }
    };

    const mcpScriptPath = statusData?.mcpScriptPath || '<项目目录>/local-bridge/mcp.mjs';
    const cliScriptPath = statusData?.cliScriptPath || '<项目目录>/local-bridge/cli.mjs';

    const mcpConfigJson = useMemo(
        () =>
            JSON.stringify(
                {
                    mcpServers: {
                        canvas029: {
                            command: 'node',
                            args: [mcpScriptPath],
                            env: {
                                CANVAS_BRIDGE_URL: originUrl,
                            },
                        },
                    },
                },
                null,
                2,
            ),
        [mcpScriptPath, originUrl],
    );

    const toolsTableRows = useMemo(
        () =>
            MCP_TOOL_GROUPS.flatMap((group) =>
                group.tools.map((tool) => `| \`${tool.name}\` | ${group.title} | ${tool.desc} |`),
            ).join('\n'),
        [],
    );

    const mcpMarkdownDoc = useMemo(
        () =>
            [
                '# Canvas029 MCP 连接说明',
                '',
                '## 1. 使用前提',
                '',
                '1. 在项目目录启动页面：`npm run dev`',
                `2. 在浏览器打开并保持访问：\`${originUrl}\`（并在页面设置中配置好模型 Key）`,
                '',
                '## 2. MCP 客户端配置',
                '',
                '将以下配置粘贴到你的 MCP 客户端中（如 Antigravity / Claude Code / Cursor）：',
                '',
                '```json',
                mcpConfigJson,
                '```',
                '',
                '## 3. 可用工具（共 20 个）',
                '',
                '| 工具名 | 分类 | 说明 |',
                '| --- | --- | --- |',
                toolsTableRows,
                '',
                '## 4. 常用流程提示',
                '',
                '- 先调用 `canvas_bridge_status` 确认连接正常，再通过 `canvas_list_projects` / `canvas_open_project` 进入目标画布。',
                '- 上传本地素材可使用 `canvas_add_node` 传入 `imagePath` / `audioPath`（或公网 `imageUrl`），坐标可省略，新增节点默认自动避开重叠，也可随时调用 `canvas_auto_layout` 一键整理排版。',
                '- 调用 `canvas_run_node` 触发生成，传入 `saveToPath` 可在生成完成后直接将图片/视频保存到本地；Kling / Vidu / Wan 等模型建议直接传公网图片链接。',
                '',
            ].join('\n'),
        [mcpConfigJson, originUrl, toolsTableRows],
    );

    const cliMarkdownDoc = useMemo(
        () =>
            [
                '# Canvas029 CLI 连接说明',
                '',
                '## 1. 使用前提',
                '',
                '1. 在项目目录启动页面：`npm run dev`',
                `2. 在浏览器打开并保持访问：\`${originUrl}\`（并在页面设置中配置好模型 Key）`,
                '3. 验证连接：',
                '   ```powershell',
                '   npm run cli -- status',
                '   ```',
                '',
                '> 也可直接运行：`node "' + cliScriptPath + '" <命令>`；或在项目根目录执行一次 `npm link` 后在任意目录使用 `canvas029`。',
                '',
                '## 2. 查看状态与模型',
                '',
                '```powershell',
                'npm run cli -- status',
                'npm run cli -- state',
                'npm run cli -- models --category IMAGE',
                'npm run cli -- models --category VIDEO',
                'npm run cli -- price --model HappyWan --resolution 720p --duration 8s',
                'npm run cli -- price --list --capability video',
                'npm run cli -- balance',
                '```',
                '',
                '## 3. 项目管理',
                '',
                '```powershell',
                'npm run cli -- projects list',
                'npm run cli -- projects create "新画布项目"',
                'npm run cli -- projects open <projectId>',
                'npm run cli -- projects close',
                'npm run cli -- projects rename <projectId> "新名称"',
                'npm run cli -- projects delete <projectId>',
                '```',
                '',
                '## 4. 上传素材、连线、生成与保存',
                '',
                '```powershell',
                '# 查看当前画布节点与连线',
                'npm run cli -- graph',
                '',
                '# 添加本地图片 / 音频节点（坐标可省略，默认自动避开已有节点重叠）',
                'npm run cli -- nodes add --type ORIGINAL_IMAGE --title "角色参考" --image ./ref.png',
                'npm run cli -- nodes add --type AUDIO --title "配音" --audio ./voice.mp3',
                '',
                '# 添加生图 / 生视频节点',
                'npm run cli -- nodes add --type TEXT_TO_IMAGE --title "概念图" --model BananaPro --ratio 16:9 --resolution 2k --prompt "赛博朋克雨夜街道"',
                '',
                '# 修改节点、连接或断开连线，以及一键自动整理排版',
                'npm run cli -- nodes update <nodeId> --prompt "新提示词" --resolution 4k',
                'npm run cli -- nodes connect <sourceNodeId> <targetNodeId>',
                'npm run cli -- nodes disconnect --source <sourceNodeId> --target <targetNodeId>',
                'npm run cli -- layout --direction LR',
                '',
                '# 运行生成并保存结果到本地（Kling / Vidu / Wan 等模型建议直接传公网图片链接）',
                'npm run cli -- nodes run <nodeId> --out ./output.png',
                '',
                '# 单独下载节点结果或导出工作流',
                'npm run cli -- nodes download <nodeId> --out ./media.png',
                'npm run cli -- workflow export --out ./workflow.aistudio-flow',
                '```',
                '',
                '## 5. 常用参数',
                '',
                '- `--url <url>` / `CANVAS_BRIDGE_URL`：指定页面地址（默认 `' + originUrl + '`）',
                '- `--client <clientId>`：同时打开多个标签页时指定目标标签页',
                '- `--timeout <ms>`：自定义超时时间（`nodes run` 默认 `600000`ms）',
                '',
            ].join('\n'),
        [cliScriptPath, originUrl],
    );

    const fullMarkdownDoc = useMemo(
        () =>
            [
                '# Canvas029 MCP & CLI 连接说明',
                '',
                'MCP 与 CLI 彼此独立，按需接入其中一种或同时使用均可。',
                '',
                '## 1. 使用前提',
                '',
                '1. 在项目目录启动页面：`npm run dev`',
                `2. 在浏览器打开并保持访问：\`${originUrl}\``,
                '',
                '## 2. MCP 接入配置（仅用 MCP 时看本节）',
                '',
                '```json',
                mcpConfigJson,
                '```',
                '',
                '| 工具名 | 分类 | 说明 |',
                '| --- | --- | --- |',
                toolsTableRows,
                '',
                '## 3. CLI 常用命令（仅用 CLI 时看本节）',
                '',
                '> 也可直接运行：`node "' + cliScriptPath + '" <命令>`；或执行一次 `npm link` 后全局使用 `canvas029`。',
                '',
                '```powershell',
                'npm run cli -- status',
                'npm run cli -- state',
                'npm run cli -- models --category IMAGE',
                'npm run cli -- price --model HappyWan --resolution 720p --duration 8s',
                'npm run cli -- balance',
                'npm run cli -- projects list',
                'npm run cli -- projects create "新画布项目"',
                'npm run cli -- projects open <projectId>',
                'npm run cli -- graph',
                'npm run cli -- nodes add --type ORIGINAL_IMAGE --title "角色参考" --image ./ref.png',
                'npm run cli -- nodes add --type TEXT_TO_IMAGE --title "概念图" --model BananaPro --ratio 16:9 --resolution 2k --prompt "赛博朋克雨夜街道"',
                'npm run cli -- nodes connect <sourceNodeId> <targetNodeId>',
                'npm run cli -- layout --direction LR',
                'npm run cli -- nodes run <targetNodeId> --out ./output.png',
                'npm run cli -- nodes download <nodeId> --out ./media.png',
                'npm run cli -- workflow export --out ./workflow.aistudio-flow',
                '```',
                '',
            ].join('\n'),
        [cliScriptPath, mcpConfigJson, originUrl, toolsTableRows],
    );

    const activeMarkdownMeta = useMemo(() => {
        if (mdScope === 'MCP') {
            return {
                doc: mcpMarkdownDoc,
                fileName: 'canvas029-mcp-guide.md',
                title: '仅 MCP 文档（canvas029-mcp-guide.md）',
            };
        }
        if (mdScope === 'CLI') {
            return {
                doc: cliMarkdownDoc,
                fileName: 'canvas029-cli-guide.md',
                title: '仅 CLI 文档（canvas029-cli-guide.md）',
            };
        }
        return {
            doc: fullMarkdownDoc,
            fileName: 'canvas029-mcp-cli-guide.md',
            title: 'MCP & CLI 完整合集（canvas029-mcp-cli-guide.md）',
        };
    }, [cliMarkdownDoc, fullMarkdownDoc, mcpMarkdownDoc, mdScope]);

    const handleDownloadMarkdown = () => {
        const blob = new Blob([activeMarkdownMeta.doc], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = activeMarkdownMeta.fileName;
        document.body.appendChild(link);
        link.click();
        window.setTimeout(() => {
            link.remove();
            URL.revokeObjectURL(url);
        }, 1000);
    };

    if (!isOpen) return null;

    const connectedClients = statusData?.clients || [];
    const currentTabConnected = connectedClients.some((c) => c.clientId === selfClientId);

    const cliCheckCmd = [
        '# 检查连接状态、可用模型、实时查价与账户余额',
        'npm run cli -- status',
        'npm run cli -- state',
        'npm run cli -- models --category IMAGE',
        'npm run cli -- models --category VIDEO',
        'npm run cli -- price --model HappyWan --resolution 720p --duration 8s',
        'npm run cli -- price --list --capability video',
        'npm run cli -- balance',
    ].join('\n');

    const cliProjectCmd = [
        '# 列出、创建并打开画布项目',
        'npm run cli -- projects list',
        'npm run cli -- projects create "MCP 测试项目"',
        'npm run cli -- projects open <projectId>',
    ].join('\n');

    const cliWorkflowCmd = [
        '# 添加参考图节点（坐标可省略，默认自动避开重叠；也支持 https:// 链接）',
        'npm run cli -- nodes add --type ORIGINAL_IMAGE --title "角色参考" --image ./ref.png',
        '',
        '# 添加生图节点并指定模型与参数',
        'npm run cli -- nodes add --type TEXT_TO_IMAGE --title "概念图" --model BananaPro --ratio 16:9 --resolution 2k --prompt "赛博朋克雨夜街道"',
        '',
        '# 连线、一键自动排版并执行生成，结果直接保存到本地',
        'npm run cli -- nodes connect <sourceNodeId> <targetNodeId>',
        'npm run cli -- layout --direction LR',
        'npm run cli -- nodes run <targetNodeId> --out ./output.png',
        '',
        '# 导出工作流文件',
        'npm run cli -- workflow export --out ./workflow.aistudio-flow',
    ].join('\n');

    const cliGlobalCmd = [
        '# 直接通过脚本路径调用，或执行一次 npm link 后全局使用 canvas029',
        `node "${cliScriptPath}" status`,
        'canvas029 status',
    ].join('\n');

    const renderCodeBlock = (id: string, title: string, code: string) => {
        const isCopied = copiedId === id;
        return (
            <div className="rounded-2xl border border-white/10 bg-black/45 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.02]">
                    <span className="text-[11px] font-medium text-zinc-400">{title}</span>
                    <button
                        type="button"
                        onClick={() => handleCopy(id, code)}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                            isCopied
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 border border-white/10'
                        }`}
                    >
                        {isCopied ? <Icons.Check size={12} /> : <Icons.Copy size={12} />}
                        <span>{isCopied ? '已复制' : '复制'}</span>
                    </button>
                </div>
                <pre className="p-4 text-[12px] leading-relaxed font-mono text-zinc-200 overflow-x-auto whitespace-pre fox-dark-scroll">
                    {code}
                </pre>
            </div>
        );
    };

    return (
        <div
            className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-150 select-text"
            onClick={onClose}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-3xl max-h-[88vh] rounded-3xl border border-white/15 bg-[#111317] text-white shadow-2xl flex flex-col overflow-hidden"
            >
                {/* Header */}
                <div className="px-6 py-5 border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
                    <div>
                        <div className="flex items-center gap-2.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#ff5a1f]" />
                            <h2 className="text-base sm:text-lg font-semibold tracking-tight">
                                本地 MCP & CLI 连接文档
                            </h2>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-zinc-300 uppercase tracking-wider">
                                本地直连
                            </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1">
                            保持页面打开，即可通过 MCP 或 CLI 上传素材、编排节点并直接保存生成结果。
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="关闭文档弹窗"
                        className="w-8 h-8 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                    >
                        <Icons.X size={16} />
                    </button>
                </div>

                {/* Live Status Banner */}
                <div className="px-6 py-3 border-b border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {statusData ? (
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
                                    connectedClients.length > 0
                                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                        : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        connectedClients.length > 0 ? 'bg-emerald-400' : 'bg-amber-400'
                                    }`}
                                />
                                {connectedClients.length > 0
                                    ? `已连接 ${connectedClients.length} 个标签页`
                                    : '服务在线 · 等待页面连接'}
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-zinc-800 border-white/10 text-zinc-300 font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                                {statusError ? '服务未连接' : '检测连接中...'}
                            </span>
                        )}

                        <span className="text-[11px] text-zinc-400 font-mono">
                            {originUrl}
                        </span>

                        {isLocalHost && currentTabConnected && (
                            <span className="text-[11px] text-emerald-300/80 font-mono">
                                当前页已接入
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => void handleCopy('mcp-md-top', mcpMarkdownDoc)}
                            className={`h-7 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                copiedId === 'mcp-md-top'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-[#ff5a1f] hover:bg-[#ff6d38] text-white shadow-sm'
                            }`}
                            title="仅复制 MCP 连接说明（Markdown）"
                        >
                            {copiedId === 'mcp-md-top' ? <Icons.Check size={12} /> : <Icons.Copy size={12} />}
                            <span>{copiedId === 'mcp-md-top' ? '已复制 MCP' : '复制 MCP 文档'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => void handleCopy('cli-md-top', cliMarkdownDoc)}
                            className={`h-7 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                copiedId === 'cli-md-top'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-white text-[#0b0b0b] hover:bg-zinc-200 shadow-sm'
                            }`}
                            title="仅复制 CLI 命令说明（Markdown）"
                        >
                            {copiedId === 'cli-md-top' ? <Icons.Check size={12} /> : <Icons.Copy size={12} />}
                            <span>{copiedId === 'cli-md-top' ? '已复制 CLI' : '复制 CLI 文档'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => void refreshStatus()}
                            disabled={isCheckingStatus}
                            className="h-7 px-3 rounded-full border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                            <Icons.RefreshCw size={12} className={isCheckingStatus ? 'animate-spin' : ''} />
                            <span>刷新状态</span>
                        </button>
                    </div>
                </div>

                {/* Tabs */}
                <div className="px-6 pt-3 border-b border-white/10 flex items-center gap-2 overflow-x-auto shrink-0 fox-dark-scroll">
                    {(
                        [
                            { id: 'MCP', label: 'MCP 连接配置' },
                            { id: 'CLI', label: 'CLI 命令手册' },
                            { id: 'MARKDOWN', label: 'Markdown 导出' },
                        ] as const
                    ).map((tab) => {
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl border-b-2 transition-colors ${
                                    active
                                        ? 'border-[#ff5a1f] text-white bg-white/[0.04]'
                                        : 'border-transparent text-zinc-400 hover:text-zinc-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 fox-dark-scroll">
                    {statusError && (
                        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 leading-relaxed">
                            {statusError}
                        </div>
                    )}

                    {activeTab === 'MCP' && (
                        <div className="space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {[
                                    {
                                        step: '01',
                                        title: '启动页面',
                                        desc: '在项目目录运行 npm run dev。',
                                    },
                                    {
                                        step: '02',
                                        title: '保持浏览器打开',
                                        desc: '确保页面开着且已设置好模型 Key。',
                                    },
                                    {
                                        step: '03',
                                        title: '复制下方配置',
                                        desc: '粘贴到你的 MCP 客户端即可直接调用。',
                                    },
                                ].map((item) => (
                                    <div
                                        key={item.step}
                                        className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5"
                                    >
                                        <div className="text-[10px] font-bold tracking-[0.2em] text-[#ff5a1f]">
                                            STEP {item.step}
                                        </div>
                                        <div className="text-xs font-semibold text-white mt-1">
                                            {item.title}
                                        </div>
                                        <div className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                                            {item.desc}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {renderCodeBlock(
                                'mcp-json',
                                'mcpServers 配置片段（复制到 MCP 客户端）',
                                mcpConfigJson,
                            )}

                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                                        可用工具（20 个）
                                    </h3>
                                    <span className="text-[11px] text-zinc-500">
                                        支持传本地素材并保存生成结果
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {MCP_TOOL_GROUPS.map((group) => (
                                        <div
                                            key={group.title}
                                            className="rounded-2xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2"
                                        >
                                            <div className="text-xs font-semibold text-zinc-200">
                                                {group.title}
                                            </div>
                                            <div className="space-y-1.5">
                                                {group.tools.map((tool) => (
                                                    <div key={tool.name} className="text-[11px] leading-snug">
                                                        <code className="text-[#ff7a49] font-mono">
                                                            {tool.name}
                                                        </code>
                                                        <span className="text-zinc-400 ml-1.5">
                                                            — {tool.desc}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'CLI' && (
                        <div className="space-y-4">
                            {renderCodeBlock('cli-check', '检查连接与可用模型', cliCheckCmd)}
                            {renderCodeBlock('cli-project', '项目管理', cliProjectCmd)}
                            {renderCodeBlock('cli-workflow', '传素材、连线、生成与导出', cliWorkflowCmd)}
                            {renderCodeBlock('cli-global', '直接路径或全局命令（可选 npm link）', cliGlobalCmd)}
                        </div>
                    )}

                    {activeTab === 'MARKDOWN' && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {(
                                        [
                                            { id: 'MCP', label: '仅 MCP 文档' },
                                            { id: 'CLI', label: '仅 CLI 文档' },
                                            { id: 'ALL', label: 'MCP + CLI 合集' },
                                        ] as const
                                    ).map((item) => {
                                        const selected = mdScope === item.id;
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => setMdScope(item.id)}
                                                className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors ${
                                                    selected
                                                        ? 'bg-[#ff5a1f] text-white'
                                                        : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] border border-white/10'
                                                }`}
                                            >
                                                {item.label}
                                            </button>
                                        );
                                    })}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleDownloadMarkdown}
                                    className="h-8 px-3.5 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 shrink-0 transition-colors"
                                >
                                    <Icons.Download size={13} />
                                    <span>下载 {activeMarkdownMeta.fileName}</span>
                                </button>
                            </div>
                            {renderCodeBlock(`md-tab-${mdScope}`, activeMarkdownMeta.title, activeMarkdownMeta.doc)}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-3.5 border-t border-white/10 bg-white/[0.02] flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
                    <span>可按需只接 MCP 或只用 CLI，无需额外安装依赖</span>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-8 px-4 rounded-full bg-white text-[#0b0b0b] font-semibold hover:bg-[#ff5a1f] hover:text-white transition-colors"
                    >
                        完成
                    </button>
                </div>
            </div>
        </div>
    );
};
