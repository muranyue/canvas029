#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_BRIDGE_URL,
  getBridgeStatus,
  invokeBridge,
  readLocalFileAsDataUrl,
  saveMediaToFile,
} from './client.mjs';

const SERVER_INFO = {
  name: 'canvas029-local-bridge',
  version: '0.1.0',
};
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2024-11-05',
  '2025-03-26',
  '2025-06-18',
]);
const DEFAULT_PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'canvas_bridge_status',
    description: 'Check whether the local Vite dev server bridge is reachable and list connected Canvas browser tabs.',
    inputSchema: {
      type: 'object',
      properties: {
        bridgeUrl: { type: 'string', description: `Optional bridge base URL (default: ${DEFAULT_BRIDGE_URL})` },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_get_state',
    description: 'Get the current browser tab state (launcher vs active canvas, open project, hydration status, node/connection counts).',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: { type: 'string', description: 'Optional browser tab clientId.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_list_models',
    description: 'List all available image and video models, whether each model has an API key configured in the browser, and supported resolutions/ratios/durations.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['IMAGE', 'VIDEO'], description: 'Filter models by category.' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_estimate_price',
    description: 'Estimate live CNY price for a model by parameters via upstream /v1/pricing (falls back to local reference table if unsupported; uses the browser’s currently selected route unless routeModelId is provided).',
    inputSchema: {
      type: 'object',
      properties: {
        model: { type: 'string', description: 'Model name (e.g. HappyWan, SD 2.5, SD 2.0, Seedream 5.5) or exact upstream model ID.' },
        resolution: { type: 'string', description: 'Optional resolution (e.g. 480p, 720p, 1080p, 2k, 4k).' },
        duration: { type: 'string', description: 'Optional duration (e.g. 5s, 8s, 10s).' },
        quality: { type: 'string', description: 'Optional image quality tier (e.g. low, medium, high).' },
        count: { type: 'number', description: 'Number of outputs (default 1).' },
        hasVideoInput: { type: 'boolean', description: 'Whether a reference video input is attached.' },
        refVideoSeconds: { type: 'number', description: 'Optional total duration of reference video(s) in seconds.' },
        routeModelId: { type: 'string', description: 'Optional route modelId override (defaults to current browser selection).' },
        live: { type: 'boolean', description: 'Query live upstream /v1/pricing first (default true).' },
        forceRefresh: { type: 'boolean', description: 'Bypass 5-minute client cache and refresh live price now.' },
        clientId: { type: 'string' },
      },
      required: ['model'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_list_live_pricing',
    description: 'Fetch the live upstream /v1/pricing catalog (real effective CNY prices, group/personal pricing, tiers, controls, health) using the API Key configured in the browser.',
    inputSchema: {
      type: 'object',
      properties: {
        capability: { type: 'string', enum: ['video', 'image', 'text', 'audio'], description: 'Optional capability filter.' },
        model: { type: 'string', description: 'Optional exact upstream model ID filter.' },
        forceRefresh: { type: 'boolean', description: 'Bypass cache and fetch fresh prices.' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_get_balance',
    description: 'Query live account wallet balance (CNY) via upstream GET /v1/balance (read-only, no cost).',
    inputSchema: {
      type: 'object',
      properties: {
        model: { type: 'string', description: 'Optional model name whose configured API Key should be used (defaults to configured relay key).' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_list_projects',
    description: 'List all local Canvas projects stored in the browser.',
    inputSchema: {
      type: 'object',
      properties: {
        includeCovers: { type: 'boolean', description: 'Include inline base64 cover thumbnails (default false).' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_create_project',
    description: 'Create a new Canvas project and optionally open it immediately in the browser tab.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project name.' },
        description: { type: 'string', description: 'Optional project description.' },
        open: { type: 'boolean', description: 'Whether to open the project immediately (default true).' },
        clientId: { type: 'string' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_open_project',
    description: 'Open an existing project in the connected Canvas browser tab and wait for hydration.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID from canvas_list_projects.' },
        clientId: { type: 'string' },
      },
      required: ['projectId'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_close_project',
    description: 'Flush pending saves and return the browser tab from the open canvas back to the project launcher.',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_get_graph',
    description: 'Get all nodes, connections, viewport transform, and selection in the currently open Canvas project.',
    inputSchema: {
      type: 'object',
      properties: {
        includeMediaData: { type: 'boolean', description: 'Include full base64 data URLs (default false, summarized).' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_add_node',
    description: 'Add a node to the open Canvas project. Supports local imagePath/audioPath files or imageUrl links.',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['TEXT_TO_IMAGE', 'TEXT_TO_VIDEO', 'ORIGINAL_IMAGE', 'AUDIO', 'CREATIVE_DESC', 'GROUP'],
          description: 'Node type to create.',
        },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        title: { type: 'string' },
        prompt: { type: 'string' },
        model: { type: 'string', description: 'Model name from canvas_list_models (e.g. BananaPro, Banana 2, SD 2.5, HappyWan).' },
        aspectRatio: { type: 'string' },
        resolution: { type: 'string' },
        quality: { type: 'string' },
        size: { type: 'string' },
        duration: { type: 'string' },
        count: { type: 'number' },
        promptOptimize: { type: 'boolean' },
        activeToolbarItem: { type: 'string' },
        color: { type: 'string' },
        allowOverlap: { type: 'boolean', description: 'Allow placing on top of an existing node (default false; automatically avoids overlaps).' },
        imagePath: { type: 'string', description: 'Local image file path to load into the node.' },
        imageUrl: { type: 'string', description: 'Image URL or data URL.' },
        audioPath: { type: 'string', description: 'Local audio file path for AUDIO nodes.' },
        clientId: { type: 'string' },
      },
      required: ['type'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_update_node',
    description: 'Update properties of an existing node on the open Canvas.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        patch: {
          type: 'object',
          description: 'Fields to update (title, prompt, model, aspectRatio, resolution, quality, size, duration, count, promptOptimize, activeToolbarItem, color, x, y, width, height, imagePath, imageUrl).',
        },
        clientId: { type: 'string' },
      },
      required: ['nodeId', 'patch'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_delete_node',
    description: 'Delete a node and its connected edges from the open Canvas.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        clientId: { type: 'string' },
      },
      required: ['nodeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_connect_nodes',
    description: 'Connect one or more upstream source nodes to a downstream target node.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', description: 'Single upstream node ID.' },
        sourceIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Multiple upstream node IDs to connect in order.',
        },
        targetId: { type: 'string', description: 'Downstream target node ID.' },
        clientId: { type: 'string' },
      },
      required: ['targetId'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_disconnect_nodes',
    description: 'Remove connection(s) by connectionId or by sourceId/targetId.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        sourceId: { type: 'string' },
        targetId: { type: 'string' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_run_node',
    description: 'Trigger generation on a TEXT_TO_IMAGE, TEXT_TO_VIDEO, or CREATIVE_DESC node. Waits for completion by default and can save the output directly to a local file.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        wait: { type: 'boolean', description: 'Wait for generation to complete (default true).' },
        overrides: { type: 'object', description: 'Optional temporary overrides (prompt, model, aspectRatio, resolution, duration, etc.).' },
        timeoutMs: { type: 'number', description: 'Timeout in ms (default 600000 for wait=true).' },
        saveToPath: { type: 'string', description: 'Optional local file path to save the primary generated image/video.' },
        clientId: { type: 'string' },
      },
      required: ['nodeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_download_node_media',
    description: 'Download a node’s image, video, or audio output from the browser to a local disk file.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        outputPath: { type: 'string', description: 'Local destination file path.' },
        artifactIndex: { type: 'number', description: 'Optional artifact index (default 0).' },
        clientId: { type: 'string' },
      },
      required: ['nodeId', 'outputPath'],
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_export_workflow',
    description: 'Export the current Canvas project workflow (.aistudio-flow JSON). Optionally write it directly to a local file.',
    inputSchema: {
      type: 'object',
      properties: {
        outputPath: { type: 'string', description: 'Optional local file path to write exported JSON.' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'canvas_auto_layout',
    description: 'Automatically arrange canvas nodes into clean non-overlapping topological layers (left-to-right or top-to-bottom) and refit any surrounding groups.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional subset of node IDs to arrange (defaults to all non-group nodes).',
        },
        direction: { type: 'string', enum: ['LR', 'TB'], description: 'Layout direction: LR (left-to-right, default) or TB (top-to-bottom).' },
        gapX: { type: 'number', description: 'Horizontal gap between columns/nodes in px (default 120).' },
        gapY: { type: 'number', description: 'Vertical gap between rows/nodes in px (default 60).' },
        startX: { type: 'number', description: 'Optional anchor X coordinate.' },
        startY: { type: 'number', description: 'Optional anchor Y coordinate.' },
        clientId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
];

async function handleToolCall(name, rawArgs = {}) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const clientId = typeof args.clientId === 'string' && args.clientId.trim() ? args.clientId.trim() : undefined;

  switch (name) {
    case 'canvas_bridge_status': {
      return await getBridgeStatus({
        baseUrl: typeof args.bridgeUrl === 'string' ? args.bridgeUrl : undefined,
      });
    }
    case 'canvas_get_state': {
      return await invokeBridge('canvas.get_state', {}, { clientId });
    }
    case 'canvas_list_models': {
      return await invokeBridge(
        'model.list',
        args.category ? { category: String(args.category) } : {},
        { clientId },
      );
    }
    case 'canvas_estimate_price': {
      return await invokeBridge(
        'model.estimate_price',
        {
          model: String(args.model || ''),
          ...(args.resolution !== undefined ? { resolution: String(args.resolution) } : {}),
          ...(args.duration !== undefined ? { duration: String(args.duration) } : {}),
          ...(args.quality !== undefined ? { quality: String(args.quality) } : {}),
          ...(args.count !== undefined ? { count: Number(args.count) } : {}),
          ...(args.hasVideoInput !== undefined ? { hasVideoInput: Boolean(args.hasVideoInput) } : {}),
          ...(args.refVideoSeconds !== undefined ? { refVideoSeconds: Number(args.refVideoSeconds) } : {}),
          ...(args.routeModelId !== undefined ? { routeModelId: String(args.routeModelId) } : {}),
          ...(args.live !== undefined ? { live: Boolean(args.live) } : {}),
          ...(args.forceRefresh !== undefined ? { forceRefresh: Boolean(args.forceRefresh) } : {}),
        },
        { clientId },
      );
    }
    case 'canvas_list_live_pricing': {
      return await invokeBridge(
        'model.live_pricing',
        {
          ...(args.capability !== undefined ? { capability: String(args.capability) } : {}),
          ...(args.model !== undefined ? { model: String(args.model) } : {}),
          ...(args.forceRefresh !== undefined ? { forceRefresh: Boolean(args.forceRefresh) } : {}),
        },
        { clientId },
      );
    }
    case 'canvas_get_balance': {
      return await invokeBridge(
        'account.balance',
        args.model !== undefined ? { model: String(args.model) } : {},
        { clientId },
      );
    }
    case 'canvas_list_projects': {
      return await invokeBridge(
        'project.list',
        { includeCovers: Boolean(args.includeCovers) },
        { clientId },
      );
    }
    case 'canvas_create_project': {
      return await invokeBridge(
        'project.create',
        {
          name: String(args.name || ''),
          ...(args.description !== undefined ? { description: String(args.description) } : {}),
          ...(args.open !== undefined ? { open: Boolean(args.open) } : {}),
        },
        { clientId },
      );
    }
    case 'canvas_open_project': {
      return await invokeBridge(
        'project.open',
        { projectId: String(args.projectId || '') },
        { clientId },
      );
    }
    case 'canvas_close_project': {
      return await invokeBridge('project.close', {}, { clientId });
    }
    case 'canvas_get_graph': {
      return await invokeBridge(
        'canvas.get_graph',
        { includeMediaData: Boolean(args.includeMediaData) },
        { clientId },
      );
    }
    case 'canvas_add_node': {
      const { clientId: _cid, imagePath, audioPath, ...rest } = args;
      const params = { ...rest };
      if (typeof imagePath === 'string' && imagePath.trim()) {
        const file = await readLocalFileAsDataUrl(imagePath);
        params.imageDataUrl = file.dataUrl;
      }
      if (typeof audioPath === 'string' && audioPath.trim()) {
        const file = await readLocalFileAsDataUrl(audioPath);
        params.audioDataUrl = file.dataUrl;
        params.audioFileName = file.fileName;
        params.audioMimeType = file.mimeType;
      }
      return await invokeBridge('node.add', params, { clientId });
    }
    case 'canvas_update_node': {
      const patch = args.patch && typeof args.patch === 'object' ? { ...args.patch } : {};
      if (typeof patch.imagePath === 'string' && patch.imagePath.trim()) {
        const file = await readLocalFileAsDataUrl(patch.imagePath);
        patch.imageDataUrl = file.dataUrl;
        delete patch.imagePath;
      }
      return await invokeBridge(
        'node.update',
        { nodeId: String(args.nodeId || ''), patch },
        { clientId },
      );
    }
    case 'canvas_delete_node': {
      return await invokeBridge(
        'node.delete',
        { nodeId: String(args.nodeId || '') },
        { clientId },
      );
    }
    case 'canvas_connect_nodes': {
      return await invokeBridge(
        'node.connect',
        {
          ...(args.sourceId !== undefined ? { sourceId: String(args.sourceId) } : {}),
          ...(Array.isArray(args.sourceIds) ? { sourceIds: args.sourceIds.map(String) } : {}),
          targetId: String(args.targetId || ''),
        },
        { clientId },
      );
    }
    case 'canvas_disconnect_nodes': {
      return await invokeBridge(
        'node.disconnect',
        {
          ...(args.connectionId !== undefined ? { connectionId: String(args.connectionId) } : {}),
          ...(args.sourceId !== undefined ? { sourceId: String(args.sourceId) } : {}),
          ...(args.targetId !== undefined ? { targetId: String(args.targetId) } : {}),
        },
        { clientId },
      );
    }
    case 'canvas_run_node': {
      const nodeId = String(args.nodeId || '');
      const wait = args.wait !== false;
      const timeoutMs = args.timeoutMs !== undefined ? Number(args.timeoutMs) : (wait ? 600_000 : 30_000);
      const runResult = await invokeBridge(
        'node.run',
        {
          nodeId,
          wait,
          ...(args.overrides && typeof args.overrides === 'object' ? { overrides: args.overrides } : {}),
        },
        { clientId, timeoutMs },
      );

      if (wait && typeof args.saveToPath === 'string' && args.saveToPath.trim()) {
        const media = await invokeBridge('node.get_media', { nodeId, artifactIndex: 0 }, { clientId, timeoutMs: 60_000 });
        const saved = await saveMediaToFile(media.src, args.saveToPath);
        return { ...runResult, saved };
      }
      return runResult;
    }
    case 'canvas_download_node_media': {
      const nodeId = String(args.nodeId || '');
      const artifactIndex = args.artifactIndex !== undefined ? Number(args.artifactIndex) : 0;
      const media = await invokeBridge('node.get_media', { nodeId, artifactIndex }, { clientId, timeoutMs: 60_000 });
      const saved = await saveMediaToFile(media.src, String(args.outputPath || ''));
      return { nodeId, kind: media.kind, ...saved };
    }
    case 'canvas_export_workflow': {
      const exported = await invokeBridge('workflow.export', {}, { clientId, timeoutMs: 60_000 });
      if (typeof args.outputPath === 'string' && args.outputPath.trim()) {
        const resolved = path.resolve(args.outputPath.trim());
        await fs.mkdir(path.dirname(resolved), { recursive: true });
        await fs.writeFile(resolved, JSON.stringify(exported, null, 2), 'utf8');
        return {
          exported: true,
          outputPath: resolved,
          nodeCount: Array.isArray(exported.nodes) ? exported.nodes.length : 0,
          connectionCount: Array.isArray(exported.connections) ? exported.connections.length : 0,
        };
      }
      return exported;
    }
    case 'canvas_auto_layout': {
      return await invokeBridge(
        'canvas.auto_layout',
        {
          ...(Array.isArray(args.nodeIds) ? { nodeIds: args.nodeIds.map(String) } : {}),
          ...(args.direction !== undefined ? { direction: String(args.direction) } : {}),
          ...(args.gapX !== undefined ? { gapX: Number(args.gapX) } : {}),
          ...(args.gapY !== undefined ? { gapY: Number(args.gapY) } : {}),
          ...(args.startX !== undefined ? { startX: Number(args.startX) } : {}),
          ...(args.startY !== undefined ? { startY: Number(args.startY) } : {}),
        },
        { clientId },
      );
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

let responseFraming = 'ndjson';

function sendJsonRpc(message) {
  const json = JSON.stringify(message);
  if (responseFraming === 'content-length') {
    const byteLength = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${byteLength}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

function sendResult(id, result) {
  sendJsonRpc({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  sendJsonRpc({
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  });
}

async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') {
    sendError(null, -32600, 'Invalid Request');
    return;
  }

  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (typeof method !== 'string') {
    if (hasId) sendError(id, -32600, 'Invalid Request: missing method');
    return;
  }

  // Notifications have no id and expect no response.
  if (!hasId) {
    return;
  }

  try {
    switch (method) {
      case 'initialize': {
        const clientVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(clientVersion)
          ? clientVersion
          : DEFAULT_PROTOCOL_VERSION;
        sendResult(id, {
          protocolVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: SERVER_INFO,
        });
        return;
      }
      case 'ping': {
        sendResult(id, {});
        return;
      }
      case 'tools/list': {
        sendResult(id, { tools: TOOLS });
        return;
      }
      case 'tools/call': {
        const toolName = String(params?.name || '').trim();
        if (!toolName) {
          sendError(id, -32602, 'Invalid params: tool name is required.');
          return;
        }
        try {
          const result = await handleToolCall(toolName, params?.arguments || {});
          sendResult(id, {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
          });
        } catch (toolError) {
          const errorMessage = toolError instanceof Error ? toolError.message : String(toolError || 'Tool execution failed.');
          sendResult(id, {
            content: [
              {
                type: 'text',
                text: errorMessage,
              },
            ],
            isError: true,
          });
        }
        return;
      }
      default: {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err || 'Internal error');
    sendError(id, -32603, message);
  }
}

let incomingBuffer = Buffer.alloc(0);
let messageQueue = Promise.resolve();

function enqueueMessage(rawJson) {
  messageQueue = messageQueue.then(async () => {
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      sendError(null, -32700, 'Parse error');
      return;
    }
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        await handleJsonRpcMessage(item);
      }
    } else {
      await handleJsonRpcMessage(parsed);
    }
  }).catch((err) => {
    process.stderr.write(`[canvas029-mcp] Unhandled error: ${err instanceof Error ? err.stack : String(err)}\n`);
  });
}

function drainIncomingBuffer() {
  while (incomingBuffer.length > 0) {
    // Strip leading whitespace/newlines between messages.
    let startIdx = 0;
    while (
      startIdx < incomingBuffer.length &&
      (incomingBuffer[startIdx] === 0x0d || incomingBuffer[startIdx] === 0x0a)
    ) {
      startIdx += 1;
    }
    if (startIdx > 0) {
      incomingBuffer = incomingBuffer.subarray(startIdx);
    }
    if (incomingBuffer.length === 0) break;

    const preview = incomingBuffer.subarray(0, Math.min(32, incomingBuffer.length)).toString('ascii');
    if (/^Content-Length:/i.test(preview)) {
      responseFraming = 'content-length';
      const headerEnd = incomingBuffer.indexOf('\r\n\r\n');
      const altHeaderEnd = headerEnd === -1 ? incomingBuffer.indexOf('\n\n') : -1;
      const boundary = headerEnd !== -1 ? headerEnd : altHeaderEnd;
      const sepLen = headerEnd !== -1 ? 4 : 2;
      if (boundary === -1) break;

      const headerStr = incomingBuffer.subarray(0, boundary).toString('ascii');
      const match = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        incomingBuffer = incomingBuffer.subarray(boundary + sepLen);
        sendError(null, -32700, 'Invalid Content-Length header');
        continue;
      }
      const contentLength = Number(match[1]);
      const totalNeeded = boundary + sepLen + contentLength;
      if (incomingBuffer.length < totalNeeded) break;

      const payload = incomingBuffer.subarray(boundary + sepLen, totalNeeded).toString('utf8');
      incomingBuffer = incomingBuffer.subarray(totalNeeded);
      enqueueMessage(payload);
      continue;
    }

    const newlineIdx = incomingBuffer.indexOf(0x0a);
    if (newlineIdx === -1) break;

    responseFraming = 'ndjson';
    const line = incomingBuffer.subarray(0, newlineIdx).toString('utf8').trim();
    incomingBuffer = incomingBuffer.subarray(newlineIdx + 1);
    if (line) {
      enqueueMessage(line);
    }
  }
}

process.stdin.on('data', (chunk) => {
  const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
  incomingBuffer = Buffer.concat([incomingBuffer, buf]);
  drainIncomingBuffer();
});

process.stdin.on('end', () => {
  // Let Node exit naturally after pending tool calls and stdout writes drain.
});
