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

const HELP_TEXT = `canvas029 local bridge CLI

Usage:
  node local-bridge/cli.mjs [global options] <command> [command options]

Global Options:
  --url <url>        Bridge base URL (default: ${DEFAULT_BRIDGE_URL})
  --client <id>      Target browser tab clientId
  --timeout <ms>     Command timeout in milliseconds
  --json             Force JSON output (default)
  -h, --help         Show this help message

Commands:
  status
  state
  models [--category IMAGE|VIDEO]
  price --model <name> [--resolution <res>] [--duration <d>] [--quality <q>] [--count <n>]
        [--has-video-input] [--ref-video-seconds <sec>] [--route <modelId>]
        [--refresh] [--static-only]
  price --list [--capability video|image|text|audio] [--model <exactId>] [--refresh]
  balance [--model <name>]
  projects list [--include-covers]
  projects create <name> [--desc <text>] [--no-open]
  projects open <projectId>
  projects close
  projects rename <projectId> <name>
  projects delete <projectId>
  graph [--include-media]
  nodes list [--type <NodeType>] [--include-media]
  nodes get <nodeId> [--include-media]
  nodes add --type <NodeType> [--title <t>] [--prompt <p>] [--model <m>] [--ratio <r>]
            [--resolution <res>] [--quality <q>] [--size <s>] [--duration <d>]
            [--count <n>] [--toolbar <item>] [--x <num>] [--y <num>]
            [--width <num>] [--height <num>] [--color <hex>] [--allow-overlap]
            [--image <localPathOrUrl>] [--audio <localPath>]
  nodes update <nodeId> [--title <t>] [--prompt <p>] [--model <m>] [--ratio <r>]
               [--resolution <res>] [--quality <q>] [--size <s>] [--duration <d>]
               [--count <n>] [--toolbar <item>] [--x <num>] [--y <num>]
               [--width <num>] [--height <num>] [--color <hex>]
               [--image <localPathOrUrl>]
  nodes delete <nodeId>
  nodes connect <sourceId> <targetId>
  nodes disconnect <connectionId> | [--source <id>] [--target <id>]
  nodes run <nodeId> [--no-wait] [--prompt <p>] [--model <m>] [--ratio <r>]
            [--resolution <res>] [--duration <d>] [--out <filePath>]
  nodes download <nodeId> --out <filePath> [--index <n>]
  layout [--direction LR|TB] [--gap-x <num>] [--gap-y <num>]
         [--start-x <num>] [--start-y <num>] [--nodes <id1,id2>]
  workflow export [--out <filePath>]
`;

const BOOLEAN_FLAGS = new Set([
  'help',
  'h',
  'json',
  'include-covers',
  'include-media',
  'no-open',
  'no-wait',
  'prompt-optimize',
  'allow-overlap',
  'has-video-input',
  'refresh',
  'static-only',
  'list',
]);

function parseArgs(argv) {
  const flags = {};
  const positionals = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h') {
      flags.help = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eqIndex = token.indexOf('=');
      if (eqIndex !== -1) {
        const key = token.slice(2, eqIndex);
        flags[key] = token.slice(eqIndex + 1);
        continue;
      }
      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && (!next.startsWith('--') || /^-\d/.test(next))) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
      continue;
    }
    positionals.push(token);
  }

  return { flags, positionals };
}

function toNumberIfPresent(val, flagName) {
  if (val === undefined) return undefined;
  const num = Number(val);
  if (!Number.isFinite(num)) {
    throw new Error(`--${flagName} must be a finite number.`);
  }
  return num;
}

async function resolveImageParam(imageInput) {
  if (!imageInput || typeof imageInput !== 'string') return {};
  const trimmed = imageInput.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return { imageUrl: trimmed };
  }
  if (trimmed.startsWith('data:')) {
    return { imageDataUrl: trimmed };
  }
  const file = await readLocalFileAsDataUrl(trimmed);
  return { imageDataUrl: file.dataUrl };
}

async function resolveAudioParam(audioInput) {
  if (!audioInput || typeof audioInput !== 'string') return {};
  const trimmed = audioInput.trim();
  if (trimmed.startsWith('data:')) {
    return { audioDataUrl: trimmed, audioFileName: 'audio.mp3' };
  }
  const file = await readLocalFileAsDataUrl(trimmed);
  return {
    audioDataUrl: file.dataUrl,
    audioFileName: file.fileName,
    audioMimeType: file.mimeType,
  };
}

function buildNodeFieldsFromFlags(flags) {
  const fields = {};
  if (flags.title !== undefined) fields.title = String(flags.title);
  if (flags.prompt !== undefined) fields.prompt = String(flags.prompt);
  if (flags.model !== undefined) fields.model = String(flags.model);
  if (flags.ratio !== undefined) fields.aspectRatio = String(flags.ratio);
  if (flags.resolution !== undefined) fields.resolution = String(flags.resolution);
  if (flags.quality !== undefined) fields.quality = String(flags.quality);
  if (flags.size !== undefined) fields.size = String(flags.size);
  if (flags.duration !== undefined) fields.duration = String(flags.duration);
  if (flags.toolbar !== undefined) fields.activeToolbarItem = String(flags.toolbar);
  if (flags.color !== undefined) fields.color = String(flags.color);
  if (flags['prompt-optimize'] !== undefined) fields.promptOptimize = Boolean(flags['prompt-optimize']);
  const count = toNumberIfPresent(flags.count, 'count');
  if (count !== undefined) fields.count = count;
  const x = toNumberIfPresent(flags.x, 'x');
  if (x !== undefined) fields.x = x;
  const y = toNumberIfPresent(flags.y, 'y');
  if (y !== undefined) fields.y = y;
  const width = toNumberIfPresent(flags.width, 'width');
  if (width !== undefined) fields.width = width;
  const height = toNumberIfPresent(flags.height, 'height');
  if (height !== undefined) fields.height = height;
  return fields;
}

function buildLayoutParamsFromFlags(flags) {
  const params = {};
  if (flags.direction !== undefined) {
    params.direction = String(flags.direction).toUpperCase() === 'TB' ? 'TB' : 'LR';
  }
  const gapX = toNumberIfPresent(flags['gap-x'], 'gap-x');
  if (gapX !== undefined) params.gapX = gapX;
  const gapY = toNumberIfPresent(flags['gap-y'], 'gap-y');
  if (gapY !== undefined) params.gapY = gapY;
  const startX = toNumberIfPresent(flags['start-x'], 'start-x');
  if (startX !== undefined) params.startX = startX;
  const startY = toNumberIfPresent(flags['start-y'], 'start-y');
  if (startY !== undefined) params.startY = startY;
  if (typeof flags.nodes === 'string' && flags.nodes.trim()) {
    params.nodeIds = flags.nodes.split(',').map((id) => id.trim()).filter(Boolean);
  }
  return params;
}

async function runCli() {
  const { flags, positionals } = parseArgs(process.argv.slice(2));
  if (flags.help || positionals.length === 0) {
    process.stdout.write(`${HELP_TEXT}\n`);
    return;
  }

  const baseUrl = typeof flags.url === 'string' ? flags.url : DEFAULT_BRIDGE_URL;
  const clientId = typeof flags.client === 'string' ? flags.client : undefined;
  const defaultTimeout = flags.timeout !== undefined ? toNumberIfPresent(flags.timeout, 'timeout') : undefined;
  const opts = (fallbackTimeout = 30_000) => ({
    baseUrl,
    clientId,
    timeoutMs: defaultTimeout ?? fallbackTimeout,
  });

  const [cmd, sub, ...rest] = positionals;
  let output;

  switch (cmd) {
    case 'status': {
      output = await getBridgeStatus({ baseUrl });
      break;
    }
    case 'state': {
      output = await invokeBridge('canvas.get_state', {}, opts());
      break;
    }
    case 'models': {
      output = await invokeBridge(
        'model.list',
        flags.category ? { category: String(flags.category) } : {},
        opts(),
      );
      break;
    }
    case 'price': {
      if (flags.list) {
        const params = {
          ...(flags.capability ? { capability: String(flags.capability) } : {}),
          ...(typeof flags.model === 'string' && flags.model.trim() ? { model: flags.model.trim() } : {}),
          ...(flags.refresh ? { forceRefresh: true } : {}),
        };
        output = await invokeBridge('model.live_pricing', params, opts());
        break;
      }
      const model = typeof flags.model === 'string' && flags.model.trim()
        ? flags.model.trim()
        : (typeof sub === 'string' && sub.trim() ? sub.trim() : '');
      if (!model) {
        throw new Error('Usage: price --model <name> [--resolution <res>] [--duration <d>] [--count <n>] [--refresh] | price --list [--capability video|image|text|audio]');
      }
      const params = {
        model,
        live: !flags['static-only'],
        ...(flags.refresh ? { forceRefresh: true } : {}),
      };
      if (flags.resolution !== undefined) params.resolution = String(flags.resolution);
      if (flags.duration !== undefined) params.duration = String(flags.duration);
      if (flags.quality !== undefined) params.quality = String(flags.quality);
      const count = toNumberIfPresent(flags.count, 'count');
      if (count !== undefined) params.count = count;
      if (flags['has-video-input'] !== undefined) params.hasVideoInput = Boolean(flags['has-video-input']);
      const refVideoSeconds = toNumberIfPresent(flags['ref-video-seconds'], 'ref-video-seconds');
      if (refVideoSeconds !== undefined) params.refVideoSeconds = refVideoSeconds;
      if (typeof flags.route === 'string' && flags.route.trim()) params.routeModelId = flags.route.trim();
      output = await invokeBridge('model.estimate_price', params, opts());
      break;
    }
    case 'balance': {
      const model = typeof flags.model === 'string' && flags.model.trim()
        ? flags.model.trim()
        : (typeof sub === 'string' && sub.trim() ? sub.trim() : undefined);
      output = await invokeBridge('account.balance', model ? { model } : {}, opts());
      break;
    }
    case 'projects': {
      if (sub === 'list') {
        output = await invokeBridge(
          'project.list',
          { includeCovers: Boolean(flags['include-covers']) },
          opts(),
        );
      } else if (sub === 'create') {
        const name = rest[0];
        if (!name) throw new Error('Usage: projects create <name> [--desc <text>] [--no-open]');
        output = await invokeBridge(
          'project.create',
          {
            name,
            ...(flags.desc !== undefined ? { description: String(flags.desc) } : {}),
            open: !flags['no-open'],
          },
          opts(),
        );
      } else if (sub === 'open') {
        const projectId = rest[0];
        if (!projectId) throw new Error('Usage: projects open <projectId>');
        output = await invokeBridge('project.open', { projectId }, opts());
      } else if (sub === 'close') {
        output = await invokeBridge('project.close', {}, opts());
      } else if (sub === 'rename') {
        const [projectId, name] = rest;
        if (!projectId || !name) throw new Error('Usage: projects rename <projectId> <name>');
        output = await invokeBridge('project.rename', { projectId, name }, opts());
      } else if (sub === 'delete') {
        const projectId = rest[0];
        if (!projectId) throw new Error('Usage: projects delete <projectId>');
        output = await invokeBridge('project.delete', { projectId }, opts());
      } else {
        throw new Error(`Unknown projects subcommand: ${sub || '(none)'}`);
      }
      break;
    }
    case 'graph': {
      output = await invokeBridge(
        'canvas.get_graph',
        { includeMediaData: Boolean(flags['include-media']) },
        opts(),
      );
      break;
    }
    case 'nodes': {
      if (sub === 'list') {
        output = await invokeBridge(
          'node.list',
          {
            ...(flags.type ? { type: String(flags.type) } : {}),
            includeMediaData: Boolean(flags['include-media']),
          },
          opts(),
        );
      } else if (sub === 'get') {
        const nodeId = rest[0];
        if (!nodeId) throw new Error('Usage: nodes get <nodeId>');
        output = await invokeBridge(
          'node.get',
          { nodeId, includeMediaData: Boolean(flags['include-media']) },
          opts(),
        );
      } else if (sub === 'add') {
        if (!flags.type) throw new Error('Usage: nodes add --type <NodeType> ...');
        const fields = buildNodeFieldsFromFlags(flags);
        const imageParam = await resolveImageParam(flags.image);
        const audioParam = await resolveAudioParam(flags.audio);
        output = await invokeBridge(
          'node.add',
          {
            type: String(flags.type),
            ...fields,
            ...imageParam,
            ...audioParam,
            ...(flags['allow-overlap'] ? { allowOverlap: true } : {}),
          },
          opts(),
        );
      } else if (sub === 'update') {
        const nodeId = rest[0];
        if (!nodeId) throw new Error('Usage: nodes update <nodeId> ...');
        const fields = buildNodeFieldsFromFlags(flags);
        const imageParam = await resolveImageParam(flags.image);
        output = await invokeBridge(
          'node.update',
          { nodeId, patch: { ...fields, ...imageParam } },
          opts(),
        );
      } else if (sub === 'delete') {
        const nodeId = rest[0];
        if (!nodeId) throw new Error('Usage: nodes delete <nodeId>');
        output = await invokeBridge('node.delete', { nodeId }, opts());
      } else if (sub === 'connect') {
        const [sourceId, targetId] = rest;
        if (!sourceId || !targetId) throw new Error('Usage: nodes connect <sourceId> <targetId>');
        output = await invokeBridge('node.connect', { sourceId, targetId }, opts());
      } else if (sub === 'disconnect') {
        const connectionId = rest[0];
        if (!connectionId && !flags.source && !flags.target) {
          throw new Error('Usage: nodes disconnect <connectionId> | [--source <id>] [--target <id>]');
        }
        output = await invokeBridge(
          'node.disconnect',
          {
            ...(connectionId ? { connectionId } : {}),
            ...(flags.source ? { sourceId: String(flags.source) } : {}),
            ...(flags.target ? { targetId: String(flags.target) } : {}),
          },
          opts(),
        );
      } else if (sub === 'run') {
        const nodeId = rest[0];
        if (!nodeId) throw new Error('Usage: nodes run <nodeId> [--no-wait] [--out <filePath>] ...');
        const overrides = buildNodeFieldsFromFlags(flags);
        const wait = !flags['no-wait'];
        const runResult = await invokeBridge(
          'node.run',
          {
            nodeId,
            wait,
            ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
          },
          opts(wait ? 600_000 : 30_000),
        );
        if (wait && typeof flags.out === 'string' && flags.out.trim()) {
          const media = await invokeBridge('node.get_media', { nodeId, artifactIndex: 0 }, opts(60_000));
          const saved = await saveMediaToFile(media.src, flags.out);
          output = { ...runResult, saved };
        } else {
          output = runResult;
        }
      } else if (sub === 'download') {
        const nodeId = rest[0];
        if (!nodeId || typeof flags.out !== 'string' || !flags.out.trim()) {
          throw new Error('Usage: nodes download <nodeId> --out <filePath> [--index <n>]');
        }
        const artifactIndex = flags.index !== undefined ? toNumberIfPresent(flags.index, 'index') : 0;
        const media = await invokeBridge('node.get_media', { nodeId, artifactIndex }, opts(60_000));
        const saved = await saveMediaToFile(media.src, flags.out);
        output = { nodeId, kind: media.kind, ...saved };
      } else if (sub === 'layout') {
        output = await invokeBridge('canvas.auto_layout', buildLayoutParamsFromFlags(flags), opts());
      } else {
        throw new Error(`Unknown nodes subcommand: ${sub || '(none)'}`);
      }
      break;
    }
    case 'layout': {
      output = await invokeBridge('canvas.auto_layout', buildLayoutParamsFromFlags(flags), opts());
      break;
    }
    case 'workflow': {
      if (sub === 'export') {
        const exported = await invokeBridge('workflow.export', {}, opts(60_000));
        if (typeof flags.out === 'string' && flags.out.trim()) {
          const outPath = path.resolve(flags.out.trim());
          await fs.mkdir(path.dirname(outPath), { recursive: true });
          await fs.writeFile(outPath, JSON.stringify(exported, null, 2), 'utf8');
          output = {
            exported: true,
            outputPath: outPath,
            nodeCount: Array.isArray(exported.nodes) ? exported.nodes.length : 0,
            connectionCount: Array.isArray(exported.connections) ? exported.connections.length : 0,
          };
        } else {
          output = exported;
        }
      } else {
        throw new Error(`Unknown workflow subcommand: ${sub || '(none)'}`);
      }
      break;
    }
    default:
      throw new Error(`Unknown command: ${cmd}`);
  }

  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}

runCli().catch((error) => {
  const message = error instanceof Error ? error.message : String(error || 'CLI command failed.');
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
