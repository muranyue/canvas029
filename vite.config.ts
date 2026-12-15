import path from 'path';
import fs from 'fs';
import os from 'os';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createCanvasBridgePlugin } from './local-bridge/viteBridgePlugin';

const TMPFILES_HOST = 'tmpfiles.org';
const execFileAsync = promisify(execFile);
const tmpFilesPowerShellResolver = path.resolve(__dirname, 'scripts', 'read-tmpfiles-page.ps1');

const decodeHtmlAttribute = (value: string): string => value
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'");

const readTmpFilesPage = async (shareUrl: URL): Promise<string> => {
  try {
    const pageResponse = await fetch(shareUrl, {
      headers: { Accept: 'text/html' },
      redirect: 'follow',
    });
    const html = await pageResponse.text();
    if (!pageResponse.ok) {
      throw new Error(`tmpfiles.org returned HTTP ${pageResponse.status}.`);
    }
    return html;
  } catch (fetchError) {
    if (process.platform !== 'win32') throw fetchError;
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      tmpFilesPowerShellResolver,
      shareUrl.toString(),
    ], {
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  }
};

const createTmpFilesResolver = () => (req: any, res: any, next: any) => {
  if (req.method !== 'POST') {
    next();
    return;
  }

  let raw = '';
  req.on('data', (chunk: any) => {
    raw += String(chunk);
    if (raw.length > 16 * 1024) raw = raw.slice(0, 16 * 1024);
  });

  req.on('end', async () => {
    try {
      const payload = raw ? JSON.parse(raw) : {};
      const shareUrl = new URL(String(payload?.shareUrl || ''));
      if (shareUrl.protocol !== 'https:' || shareUrl.hostname !== TMPFILES_HOST || shareUrl.pathname.startsWith('/dl/')) {
        throw new Error('Invalid tmpfiles.org share URL.');
      }

      const html = await readTmpFilesPage(shareUrl);

      const hrefMatch = html.match(/<a[^>]+class=["'][^"']*\bdownload\b[^"']*["'][^>]+href=["']([^"']+)["']/i)
        || html.match(/href=["'](https:\/\/tmpfiles\.org\/dl\/[^"']+)["']/i);
      if (!hrefMatch?.[1]) {
        throw new Error('tmpfiles.org did not expose a downloadable file URL.');
      }

      const directUrl = new URL(decodeHtmlAttribute(hrefMatch[1]), shareUrl);
      if (directUrl.protocol !== 'https:' || directUrl.hostname !== TMPFILES_HOST || !directUrl.pathname.startsWith('/dl/')) {
        throw new Error('tmpfiles.org returned an invalid downloadable file URL.');
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ url: directUrl.toString() }));
    } catch (error: any) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: error?.message || 'Failed to resolve tmpfiles.org URL.' }));
    }
  });
};

const isPrivateOrLocalHost = (hostname: string): boolean => {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return true;
  }
  return false;
};

const isProbeResponseHealthy = (
  status: number,
  contentTypeRaw: string,
  expectedKind?: string
): boolean => {
  if (status < 200 || status >= 300) return false;
  const ct = String(contentTypeRaw || '').trim().toLowerCase();
  if (
    ct.includes('text/html') ||
    ct.includes('application/json') ||
    ct.includes('text/plain')
  ) {
    return false;
  }
  if (expectedKind === 'image' && (ct.startsWith('audio/') || ct.startsWith('video/'))) {
    return false;
  }
  if (expectedKind === 'audio' && ct.startsWith('image/')) {
    return false;
  }
  if (expectedKind === 'video' && ct.startsWith('image/')) {
    return false;
  }
  return true;
};

const probeUrlViaPowerShell = async (targetUrl: string): Promise<{ status: number; contentType: string }> => {
  const script = [
    "$ProgressPreference = 'SilentlyContinue'",
    "$req = [System.Net.HttpWebRequest]::Create($env:PROBE_URL)",
    "$req.Method = 'HEAD'",
    "$req.Timeout = 5000",
    "$req.AllowAutoRedirect = $true",
    "try {",
    "  $resp = $req.GetResponse()",
    "  $code = [int]$resp.StatusCode",
    "  $ct = [string]$resp.ContentType",
    "  $resp.Close()",
    "  Write-Output \"$code`n$ct\"",
    "} catch [System.Net.WebException] {",
    "  if ($_.Exception.Response) {",
    "    $r = $_.Exception.Response",
    "    $code = [int]$r.StatusCode",
    "    $ct = [string]$r.ContentType",
    "    $r.Close()",
    "    Write-Output \"$code`n$ct\"",
    "  } else {",
    "    throw",
    "  }",
    "}",
  ].join('; ');

  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ], {
    encoding: 'utf8',
    timeout: 6500,
    windowsHide: true,
    env: { ...process.env, PROBE_URL: targetUrl },
  });
  const lines = stdout.trim().split(/\r?\n/);
  const status = Number(lines[0] || 0);
  const contentType = String(lines[1] || '').trim();
  if (!Number.isFinite(status) || status <= 0) {
    throw new Error('Invalid PowerShell probe response.');
  }
  return { status, contentType };
};

const probeRemoteUrlInNode = async (targetUrl: string): Promise<{ status: number; contentType: string }> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    let upstream = await fetch(targetUrl, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });
    if (upstream.status === 405 || upstream.status === 501 || upstream.status === 400 || upstream.status === 403) {
      try { await upstream.body?.cancel(); } catch {}
      upstream = await fetch(targetUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: controller.signal,
      });
    }
    const status = upstream.status;
    const contentType = (upstream.headers.get('content-type') || '').trim();
    try { await upstream.body?.cancel(); } catch {}
    return { status, contentType };
  } catch (fetchError) {
    if (process.platform === 'win32') {
      return await probeUrlViaPowerShell(targetUrl);
    }
    throw fetchError;
  } finally {
    clearTimeout(timeoutId);
  }
};

const createMediaProbeMiddleware = () => (req: any, res: any, next: any) => {
  if (req.method !== 'POST') {
    next();
    return;
  }

  let raw = '';
  req.on('data', (chunk: any) => {
    raw += String(chunk);
    if (raw.length > 16 * 1024) raw = raw.slice(0, 16 * 1024);
  });

  req.on('end', async () => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      const payload = raw ? JSON.parse(raw) : {};
      const rawUrl = String(payload?.url || '').trim();
      const expectedKind = typeof payload?.expectedKind === 'string' ? payload.expectedKind : undefined;

      let targetUrl: URL;
      try {
        targetUrl = new URL(rawUrl);
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, definitive: true, error: 'Invalid URL.' }));
        return;
      }

      if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, definitive: true, error: 'Unsupported protocol.' }));
        return;
      }

      if (isPrivateOrLocalHost(targetUrl.hostname)) {
        res.statusCode = 403;
        res.end(JSON.stringify({ ok: false, definitive: true, error: 'Private or local hosts are not allowed.' }));
        return;
      }

      const { status, contentType } = await probeRemoteUrlInNode(targetUrl.toString());
      const ok = isProbeResponseHealthy(status, contentType, expectedKind);
      res.statusCode = 200;
      res.end(JSON.stringify({ ok, definitive: true, status, contentType }));
    } catch (error: any) {
      res.statusCode = 200;
      res.end(JSON.stringify({
        ok: false,
        definitive: false,
        error: error?.message || 'Media probe failed.',
      }));
    }
  });
};

const MAX_PROXY_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_PROXY_VIDEO_BYTES = 200 * 1024 * 1024;

let cachedFfmpegPath: string | null | undefined;
let resolvingFfmpegPromise: Promise<string | null> | null = null;

const resolveFfmpegExecutable = async (): Promise<string | null> => {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  if (resolvingFfmpegPromise) return resolvingFfmpegPromise;

  resolvingFfmpegPromise = (async () => {
    const candidates: string[] = [];
    if (process.env.FFMPEG_PATH && process.env.FFMPEG_PATH.trim()) {
      candidates.push(process.env.FFMPEG_PATH.trim());
    }
    candidates.push('ffmpeg');

    for (const candidate of candidates) {
      try {
        await execFileAsync(candidate, ['-version'], { windowsHide: true, timeout: 5000 });
        cachedFfmpegPath = candidate;
        return candidate;
      } catch {
        // Try next candidate
      }
    }

    const pythonCandidates = ['D:\\Python\\python.exe', 'python', 'python3'];
    for (const py of pythonCandidates) {
      try {
        const { stdout } = await execFileAsync(
          py,
          ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
          { encoding: 'utf8', windowsHide: true, timeout: 8000 }
        );
        const resolved = String(stdout || '').trim().split(/\r?\n/)[0]?.trim();
        if (resolved && fs.existsSync(resolved)) {
          cachedFfmpegPath = resolved;
          return resolved;
        }
      } catch {
        // Try next python binary
      }
    }

    cachedFfmpegPath = null;
    return null;
  })();

  try {
    return await resolvingFfmpegPromise;
  } finally {
    resolvingFfmpegPromise = null;
  }
};

const createVideoProxyMiddleware = () => async (req: any, res: any, next: any) => {
  if (req.method !== 'GET') {
    next();
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const parsedReq = new URL(req.url || '/', 'http://localhost');
    const rawUrl = parsedReq.searchParams.get('url') || '';
    if (!rawUrl) {
      res.statusCode = 400;
      res.end('Missing url query parameter.');
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawUrl);
    } catch {
      res.statusCode = 400;
      res.end('Invalid url query parameter.');
      return;
    }

    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      res.statusCode = 400;
      res.end('Unsupported URL protocol.');
      return;
    }

    if (isPrivateOrLocalHost(targetUrl.hostname)) {
      res.statusCode = 403;
      res.end('Private or local hosts are not allowed.');
      return;
    }

    const forwardHeaders: Record<string, string> = {};
    if (typeof req.headers?.range === 'string' && req.headers.range.trim()) {
      forwardHeaders.Range = req.headers.range.trim();
    }

    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      headers: forwardHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      res.statusCode = upstream.status >= 400 ? upstream.status : 502;
      res.end(`Upstream video fetch failed (${upstream.status}).`);
      return;
    }

    const contentTypeRaw = (upstream.headers.get('content-type') || '').trim();
    const contentTypeLower = contentTypeRaw.toLowerCase();
    if (
      contentTypeLower.includes('text/html') ||
      contentTypeLower.includes('application/json') ||
      contentTypeLower.includes('text/plain')
    ) {
      res.statusCode = 415;
      res.end('Upstream URL did not return a video.');
      return;
    }

    const headerLen = Number(upstream.headers.get('content-length') || 0);
    if (Number.isFinite(headerLen) && headerLen > MAX_PROXY_VIDEO_BYTES) {
      res.statusCode = 413;
      res.end('Video exceeds 200 MB size limit.');
      return;
    }

    res.statusCode = upstream.status === 206 ? 206 : 200;
    res.setHeader('Content-Type', contentTypeRaw || 'video/mp4');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'private, max-age=300');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const acceptRanges = upstream.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

    if (!upstream.body) {
      const arrayBuffer = await upstream.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_PROXY_VIDEO_BYTES) {
        if (!res.headersSent) res.statusCode = 413;
        res.end('Video exceeds 200 MB size limit.');
        return;
      }
      res.end(Buffer.from(arrayBuffer));
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as any);
    let totalBytes = 0;
    nodeStream.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > MAX_PROXY_VIDEO_BYTES) {
        nodeStream.destroy(new Error('Video exceeds 200 MB size limit.'));
      }
    });
    nodeStream.on('error', (err: any) => {
      controller.abort();
      if (!res.headersSent) {
        res.statusCode = err?.message?.includes('200 MB') ? 413 : 502;
        res.end(err?.message || 'Video stream proxy failed.');
      } else {
        res.destroy(err);
      }
    });
    req.on('close', () => {
      controller.abort();
      nodeStream.destroy();
    });
    nodeStream.pipe(res);
  } catch (error: any) {
    const isAbort = error?.name === 'AbortError';
    if (!res.headersSent) {
      res.statusCode = isAbort ? 504 : 502;
      res.end(isAbort ? 'Upstream video fetch timed out.' : (error?.message || 'Video proxy failed.'));
    } else {
      res.end();
    }
  } finally {
    clearTimeout(timeoutId);
  }
};

const safeUnlink = async (filePath: string) => {
  try {
    await fs.promises.unlink(filePath);
  } catch (err: any) {
    if (err?.code !== 'ENOENT') {
      console.warn('Failed to remove temp file:', filePath, err);
    }
  }
};

const createVideoTrimMiddleware = () => async (req: any, res: any, next: any) => {
  if (req.method !== 'POST') {
    next();
    return;
  }

  const id = randomUUID();
  const inputPath = path.join(os.tmpdir(), `canvas029_trim_in_${id}.mp4`);
  const outputPath = path.join(os.tmpdir(), `canvas029_trim_out_${id}.mp4`);

  try {
    const ffmpegBin = await resolveFfmpegExecutable();
    if (!ffmpegBin) {
      res.statusCode = 501;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'FFMPEG_UNAVAILABLE' }));
      return;
    }

    const parsedReq = new URL(req.url || '/', 'http://localhost');
    const start = Number(parsedReq.searchParams.get('start'));
    const end = Number(parsedReq.searchParams.get('end'));
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Invalid start/end parameters.' }));
      return;
    }

    const duration = end - start;
    if (duration < 0.05) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Clip duration must be at least 0.05s.' }));
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const writeStream = fs.createWriteStream(inputPath);
      let totalBytes = 0;
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        writeStream.destroy();
        reject(err);
      };

      req.on('data', (chunk: Buffer) => {
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_PROXY_VIDEO_BYTES) {
          fail(Object.assign(new Error('Input video exceeds 200 MB size limit.'), { statusCode: 413 }));
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
          writeStream.once('drain', () => req.resume());
        }
      });

      req.on('end', () => {
        if (settled) return;
        writeStream.end();
      });

      req.on('error', (err: Error) => fail(err));
      writeStream.on('error', (err: Error) => fail(err));
      writeStream.on('finish', () => {
        if (settled) return;
        if (totalBytes === 0) {
          settled = true;
          reject(Object.assign(new Error('Empty video payload.'), { statusCode: 400 }));
          return;
        }
        settled = true;
        resolve();
      });
    });

    const args = start > 3
      ? ['-y', '-ss', (start - 2).toFixed(3), '-i', inputPath, '-ss', '2.000', '-t', duration.toFixed(3)]
      : ['-y', '-i', inputPath, '-ss', start.toFixed(3), '-t', duration.toFixed(3)];

    args.push(
      '-map', '0:v:0',
      '-map', '0:a:0?',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      outputPath
    );

    await execFileAsync(ffmpegBin, args, {
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const stat = await fs.promises.stat(outputPath);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'no-store');

    await new Promise<void>((resolve, reject) => {
      const readStream = fs.createReadStream(outputPath);
      readStream.on('error', reject);
      res.on('finish', resolve);
      res.on('close', resolve);
      readStream.pipe(res);
    });
  } catch (error: any) {
    if (!res.headersSent) {
      res.statusCode = error?.statusCode || 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: error?.message || 'Video trim failed.' }));
    } else {
      res.end();
    }
  } finally {
    await Promise.all([safeUnlink(inputPath), safeUnlink(outputPath)]);
  }
};

const createImageProxyMiddleware = () => async (req: any, res: any, next: any) => {
  if (req.method !== 'GET') {
    next();
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const parsedReq = new URL(req.url || '/', 'http://localhost');
    const rawUrl = parsedReq.searchParams.get('url') || '';
    if (!rawUrl) {
      res.statusCode = 400;
      res.end('Missing url query parameter.');
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(rawUrl);
    } catch {
      res.statusCode = 400;
      res.end('Invalid url query parameter.');
      return;
    }

    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      res.statusCode = 400;
      res.end('Unsupported URL protocol.');
      return;
    }

    if (isPrivateOrLocalHost(targetUrl.hostname)) {
      res.statusCode = 403;
      res.end('Private or local hosts are not allowed.');
      return;
    }

    const upstream = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!upstream.ok) {
      res.statusCode = upstream.status >= 400 ? upstream.status : 502;
      res.end(`Upstream image fetch failed (${upstream.status}).`);
      return;
    }

    const contentTypeRaw = (upstream.headers.get('content-type') || '').trim();
    const contentTypeLower = contentTypeRaw.toLowerCase();
    if (
      contentTypeLower.includes('text/html') ||
      contentTypeLower.includes('application/json') ||
      contentTypeLower.includes('text/plain')
    ) {
      res.statusCode = 415;
      res.end('Upstream URL did not return an image.');
      return;
    }

    const headerLen = Number(upstream.headers.get('content-length') || 0);
    if (Number.isFinite(headerLen) && headerLen > MAX_PROXY_IMAGE_BYTES) {
      res.statusCode = 413;
      res.end('Image exceeds 40 MB size limit.');
      return;
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_PROXY_IMAGE_BYTES) {
      res.statusCode = 413;
      res.end('Image exceeds 40 MB size limit.');
      return;
    }

    const buffer = Buffer.from(arrayBuffer);
    res.statusCode = 200;
    res.setHeader('Content-Type', contentTypeRaw || 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Length', String(buffer.byteLength));
    res.end(buffer);
  } catch (error: any) {
    const isAbort = error?.name === 'AbortError';
    res.statusCode = isAbort ? 504 : 502;
    res.end(isAbort ? 'Upstream image fetch timed out.' : (error?.message || 'Image proxy failed.'));
  } finally {
    clearTimeout(timeoutId);
  }
};

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    const localTestLogPlugin = {
      name: 'local-test-log-plugin',
      configureServer(server: any) {
        server.middlewares.use('/__local_test_log', (req: any, res: any, next: any) => {
          if (req.method !== 'POST') {
            next();
            return;
          }

          let raw = '';
          req.on('data', (chunk: any) => {
            raw += String(chunk);
            if (raw.length > 1024 * 1024) {
              raw = raw.slice(0, 1024 * 1024);
            }
          });

          req.on('end', () => {
            let payload: any = {};
            try {
              payload = raw ? JSON.parse(raw) : {};
            } catch (_err) {
              payload = { parseError: true, raw };
            }

            const line = `[${new Date().toISOString()}] CLIENT_FAILURE ${JSON.stringify(payload)}`;
            console.error(line);

            res.statusCode = 204;
            res.end();
          });
        });
      }
    };
    const tmpFilesResolverPlugin = {
      name: 'tmpfiles-direct-link-resolver',
      configureServer(server: any) {
        server.middlewares.use('/__tmpfiles_resolve', createTmpFilesResolver());
      },
      configurePreviewServer(server: any) {
        server.middlewares.use('/__tmpfiles_resolve', createTmpFilesResolver());
      },
    };
    const imageProxyPlugin = {
      name: 'same-origin-image-proxy',
      configureServer(server: any) {
        server.middlewares.use('/__image_proxy', createImageProxyMiddleware());
      },
      configurePreviewServer(server: any) {
        server.middlewares.use('/__image_proxy', createImageProxyMiddleware());
      },
    };
    const videoProxyPlugin = {
      name: 'same-origin-video-proxy',
      configureServer(server: any) {
        server.middlewares.use('/__video_proxy', createVideoProxyMiddleware());
      },
      configurePreviewServer(server: any) {
        server.middlewares.use('/__video_proxy', createVideoProxyMiddleware());
      },
    };
    const videoTrimPlugin = {
      name: 'local-video-trim-plugin',
      configureServer(server: any) {
        server.middlewares.use('/__video_trim', createVideoTrimMiddleware());
      },
      configurePreviewServer(server: any) {
        server.middlewares.use('/__video_trim', createVideoTrimMiddleware());
      },
    };
    const mediaProbePlugin = {
      name: 'remote-media-liveness-probe',
      configureServer(server: any) {
        server.middlewares.use('/__media_probe', createMediaProbeMiddleware());
      },
      configurePreviewServer(server: any) {
        server.middlewares.use('/__media_probe', createMediaProbeMiddleware());
      },
    };

    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        proxy: {
          '/__duomi_proxy': {
            target: 'https://duomiapi.com',
            changeOrigin: true,
            secure: true,
            rewrite: (path: string) => path.replace(/^\/__duomi_proxy/, ''),
          }
        }
      },
      plugins: [react(), localTestLogPlugin, tmpFilesResolverPlugin, imageProxyPlugin, videoProxyPlugin, videoTrimPlugin, mediaProbePlugin, createCanvasBridgePlugin()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
