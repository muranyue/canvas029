import path from 'path';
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
      plugins: [react(), localTestLogPlugin, tmpFilesResolverPlugin, createCanvasBridgePlugin()],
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
