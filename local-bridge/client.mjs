import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_BRIDGE_URL = (process.env.CANVAS_BRIDGE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const normalizeBaseUrl = (baseUrl) => (baseUrl || DEFAULT_BRIDGE_URL).replace(/\/$/, '');

const formatConnectionError = (error, baseUrl) => {
  const code = error?.cause?.code || error?.code || '';
  const message = error instanceof Error ? error.message : String(error || '');
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    /fetch failed|ECONNREFUSED|connect/i.test(message)
  ) {
    return new Error(
      `Cannot reach Canvas local bridge at ${baseUrl}. Start "npm run dev" and open the Canvas app in your browser first.`,
    );
  }
  return error instanceof Error ? error : new Error(message || 'Bridge request failed.');
};

export async function getBridgeStatus({ baseUrl } = {}) {
  const targetBaseUrl = normalizeBaseUrl(baseUrl);
  let response;
  try {
    response = await fetch(`${targetBaseUrl}/__canvas_bridge/status`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    throw formatConnectionError(error, targetBaseUrl);
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `Bridge status failed with HTTP ${response.status}.`);
  }
  return payload;
}

export async function invokeBridge(action, params = {}, { baseUrl, clientId, timeoutMs = 30_000 } = {}) {
  const targetBaseUrl = normalizeBaseUrl(baseUrl);
  const clampedTimeout = Math.min(900_000, Math.max(1_000, Number(timeoutMs) || 30_000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clampedTimeout + 5_000);

  let response;
  try {
    response = await fetch(`${targetBaseUrl}/__canvas_bridge/invoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        params,
        ...(clientId ? { clientId } : {}),
        timeoutMs: clampedTimeout,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (error?.name === 'AbortError') {
      throw new Error(`Bridge call "${action}" timed out after ${clampedTimeout}ms.`);
    }
    throw formatConnectionError(error, targetBaseUrl);
  } finally {
    clearTimeout(timer);
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `Bridge call "${action}" failed with HTTP ${response.status}.`);
  }
  return payload.result;
}

export async function readLocalFileAsDataUrl(filePath) {
  const resolved = path.resolve(String(filePath || '').trim());
  const buffer = await fs.readFile(resolved);
  const ext = path.extname(resolved).toLowerCase();
  const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const fileName = path.basename(resolved);
  return {
    dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
    fileName,
    mimeType,
    bytes: buffer.length,
  };
}

export async function saveMediaToFile(src, outputPath) {
  const resolved = path.resolve(String(outputPath || '').trim());
  let buffer;
  let mimeType = 'application/octet-stream';

  if (typeof src !== 'string' || !src.trim()) {
    throw new Error('Media source is empty.');
  }

  const trimmed = src.trim();
  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/is);
    if (!match) {
      throw new Error('Invalid media data URL.');
    }
    mimeType = match[1] || mimeType;
    const isBase64 = Boolean(match[2]);
    const raw = match[3] || '';
    buffer = isBase64 ? Buffer.from(raw, 'base64') : Buffer.from(decodeURIComponent(raw), 'utf8');
  } else if (/^https?:\/\//i.test(trimmed)) {
    const response = await fetch(trimmed);
    if (!response.ok) {
      throw new Error(`Failed to download media (${response.status} ${response.statusText}).`);
    }
    mimeType = response.headers.get('content-type') || mimeType;
    buffer = Buffer.from(await response.arrayBuffer());
  } else {
    throw new Error('Unsupported media source format.');
  }

  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, buffer);
  return {
    outputPath: resolved,
    bytes: buffer.length,
    mimeType,
  };
}
