import type { IncomingMessage, ServerResponse } from 'http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const BRIDGE_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_SCRIPT_PATH = path.resolve(BRIDGE_DIR, 'mcp.mjs').replace(/\\/g, '/');
const CLI_SCRIPT_PATH = path.resolve(BRIDGE_DIR, 'cli.mjs').replace(/\\/g, '/');

const BRIDGE_VERSION = '0.1.0';
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const HEARTBEAT_INTERVAL_MS = 20_000;
const META_MAX_BYTES = 256 * 1024;
const PAYLOAD_MAX_BYTES = 64 * 1024 * 1024;
const DEFAULT_INVOKE_TIMEOUT_MS = 30_000;
const MIN_INVOKE_TIMEOUT_MS = 1_000;
const MAX_INVOKE_TIMEOUT_MS = 900_000;

interface BridgeClientRecord {
    clientId: string;
    res: ServerResponse;
    connectedAt: number;
    lastSeenAt: number;
    heartbeatTimer: ReturnType<typeof setInterval>;
    meta: Record<string, any>;
}

interface PendingBridgeRequest {
    resolve: (value: any) => void;
    reject: (error: Error & { statusCode?: number }) => void;
    timer: ReturnType<typeof setTimeout>;
    clientId: string;
}

const sendJson = (res: ServerResponse, statusCode: number, payload: unknown): void => {
    if (res.writableEnded) return;
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
};

const isLoopbackRequest = (req: IncomingMessage): boolean => {
    const remoteAddress = req.socket?.remoteAddress || '';
    return LOOPBACK_ADDRESSES.has(remoteAddress);
};

const readJsonBody = (req: IncomingMessage, maxBytes: number): Promise<any> => {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let settled = false;

        const fail = (err: Error & { statusCode?: number }) => {
            if (settled) return;
            settled = true;
            reject(err);
        };

        req.on('data', (chunk: Buffer | string) => {
            if (settled) return;
            const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
            totalBytes += buf.length;
            if (totalBytes > maxBytes) {
                const err: Error & { statusCode?: number } = new Error(`Request body exceeded ${maxBytes} bytes.`);
                err.statusCode = 413;
                fail(err);
                req.destroy();
                return;
            }
            chunks.push(buf);
        });

        req.on('end', () => {
            if (settled) return;
            settled = true;
            if (chunks.length === 0) {
                resolve({});
                return;
            }
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                resolve({});
                return;
            }
            try {
                resolve(JSON.parse(raw));
            } catch (_error) {
                const err: Error & { statusCode?: number } = new Error('Invalid JSON request body.');
                err.statusCode = 400;
                reject(err);
            }
        });

        req.on('error', (error: Error) => {
            fail(error);
        });
    });
};

const generateRequestId = (): string =>
    `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const clampTimeoutMs = (value: unknown): number => {
    const num = Number(value);
    if (!Number.isFinite(num)) return DEFAULT_INVOKE_TIMEOUT_MS;
    return Math.min(MAX_INVOKE_TIMEOUT_MS, Math.max(MIN_INVOKE_TIMEOUT_MS, Math.round(num)));
};

const createCanvasBridgeMiddleware = () => {
    const clients = new Map<string, BridgeClientRecord>();
    const pendingRequests = new Map<string, PendingBridgeRequest>();

    const removeClient = (clientId: string, expectedRes?: ServerResponse, disconnectReason = 'Canvas browser tab disconnected') => {
        const current = clients.get(clientId);
        if (!current) return;
        if (expectedRes && current.res !== expectedRes) return;

        clearInterval(current.heartbeatTimer);
        clients.delete(clientId);

        if (!current.res.writableEnded) {
            try {
                current.res.end();
            } catch {
                // Ignore stream close errors
            }
        }

        for (const [requestId, pending] of pendingRequests.entries()) {
            if (pending.clientId !== clientId) continue;
            clearTimeout(pending.timer);
            pendingRequests.delete(requestId);
            const err: Error & { statusCode?: number } = new Error(disconnectReason);
            err.statusCode = 502;
            pending.reject(err);
        }
    };

    const getSortedClients = () => {
        return Array.from(clients.values()).sort((a, b) => {
            const aCanvas = a.meta?.view === 'canvas' ? 1 : 0;
            const bCanvas = b.meta?.view === 'canvas' ? 1 : 0;
            if (aCanvas !== bCanvas) return bCanvas - aCanvas;
            return b.lastSeenAt - a.lastSeenAt;
        });
    };

    return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (!isLoopbackRequest(req)) {
            sendJson(res, 403, { ok: false, error: 'Canvas bridge only accepts loopback connections.' });
            return;
        }

        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = parsedUrl.pathname.replace(/^\/__canvas_bridge/, '') || '/';
        const method = (req.method || 'GET').toUpperCase();

        if (method === 'GET' && pathname === '/status') {
            const sorted = getSortedClients().map((client) => ({
                clientId: client.clientId,
                connectedAt: client.connectedAt,
                lastSeenAt: client.lastSeenAt,
                meta: client.meta,
            }));
            sendJson(res, 200, {
                ok: true,
                bridgeVersion: BRIDGE_VERSION,
                mcpScriptPath: MCP_SCRIPT_PATH,
                cliScriptPath: CLI_SCRIPT_PATH,
                clients: sorted,
            });
            return;
        }

        if (method === 'GET' && pathname === '/events') {
            const clientId = (parsedUrl.searchParams.get('clientId') || '').trim() || `c_${Date.now().toString(36)}`;
            const initialMeta: Record<string, any> = {};
            const view = parsedUrl.searchParams.get('view');
            const projectId = parsedUrl.searchParams.get('projectId');
            const projectName = parsedUrl.searchParams.get('projectName');
            const title = parsedUrl.searchParams.get('title');
            if (view !== null) initialMeta.view = view;
            if (projectId !== null) initialMeta.projectId = projectId || null;
            if (projectName !== null) initialMeta.projectName = projectName || null;
            if (title !== null) initialMeta.title = title;

            if (clients.has(clientId)) {
                removeClient(clientId, undefined, 'Canvas browser tab reconnected');
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            res.flushHeaders?.();

            const now = Date.now();
            const heartbeatTimer = setInterval(() => {
                if (res.writableEnded) {
                    removeClient(clientId, res);
                    return;
                }
                try {
                    res.write(': ping\n\n');
                    const record = clients.get(clientId);
                    if (record && record.res === res) {
                        record.lastSeenAt = Date.now();
                    }
                } catch {
                    removeClient(clientId, res);
                }
            }, HEARTBEAT_INTERVAL_MS);

            clients.set(clientId, {
                clientId,
                res,
                connectedAt: now,
                lastSeenAt: now,
                heartbeatTimer,
                meta: initialMeta,
            });

            res.write(`event: ready\ndata: ${JSON.stringify({ clientId })}\n\n`);

            req.on('close', () => {
                removeClient(clientId, res);
            });
            return;
        }

        if (method === 'POST' && pathname === '/meta') {
            try {
                const body = await readJsonBody(req, META_MAX_BYTES);
                const clientId = String(body?.clientId || '').trim();
                if (!clientId) {
                    sendJson(res, 400, { ok: false, error: 'clientId is required.' });
                    return;
                }
                const client = clients.get(clientId);
                if (!client) {
                    sendJson(res, 404, { ok: false, error: `Client not connected: ${clientId}` });
                    return;
                }
                const metaPatch = body?.meta && typeof body.meta === 'object' ? body.meta : {};
                client.meta = { ...client.meta, ...metaPatch };
                client.lastSeenAt = Date.now();
                sendJson(res, 200, { ok: true });
            } catch (error: any) {
                sendJson(res, error?.statusCode || 400, { ok: false, error: error?.message || 'Failed to update meta.' });
            }
            return;
        }

        if (method === 'POST' && pathname === '/reply') {
            try {
                const body = await readJsonBody(req, PAYLOAD_MAX_BYTES);
                const requestId = String(body?.requestId || '').trim();
                if (!requestId) {
                    sendJson(res, 400, { ok: false, error: 'requestId is required.' });
                    return;
                }
                const pending = pendingRequests.get(requestId);
                if (!pending) {
                    sendJson(res, 200, { ok: true, ignored: true });
                    return;
                }

                clearTimeout(pending.timer);
                pendingRequests.delete(requestId);
                const client = clients.get(pending.clientId);
                if (client) {
                    client.lastSeenAt = Date.now();
                }

                if (body?.ok) {
                    pending.resolve(body.result);
                } else {
                    const err: Error & { statusCode?: number } = new Error(String(body?.error || 'Bridge command failed.'));
                    err.statusCode = typeof body?.statusCode === 'number' ? body.statusCode : 400;
                    pending.reject(err);
                }

                sendJson(res, 200, { ok: true });
            } catch (error: any) {
                sendJson(res, error?.statusCode || 400, { ok: false, error: error?.message || 'Failed to process reply.' });
            }
            return;
        }

        if (method === 'POST' && pathname === '/invoke') {
            let targetClientId = '';
            try {
                const body = await readJsonBody(req, PAYLOAD_MAX_BYTES);
                const action = typeof body?.action === 'string' ? body.action.trim() : '';
                if (!action) {
                    sendJson(res, 400, { ok: false, error: 'action must be a non-empty string.' });
                    return;
                }

                const requestedClientId = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
                let target: BridgeClientRecord | undefined;

                if (requestedClientId) {
                    target = clients.get(requestedClientId);
                    if (!target) {
                        sendJson(res, 404, { ok: false, error: `Bridge client not found: ${requestedClientId}` });
                        return;
                    }
                } else {
                    target = getSortedClients()[0];
                    if (!target) {
                        sendJson(res, 503, {
                            ok: false,
                            error: 'No active Canvas browser tab connected. Open http://127.0.0.1:3000 in your browser first.',
                        });
                        return;
                    }
                }

                targetClientId = target.clientId;
                const timeoutMs = clampTimeoutMs(body?.timeoutMs);
                const requestId = generateRequestId();
                const params = body?.params && typeof body.params === 'object' ? body.params : {};

                const result = await new Promise<any>((resolve, reject) => {
                    const timer = setTimeout(() => {
                        pendingRequests.delete(requestId);
                        const err: Error & { statusCode?: number } = new Error(
                            `Bridge command "${action}" timed out after ${timeoutMs}ms.`
                        );
                        err.statusCode = 504;
                        reject(err);
                    }, timeoutMs);

                    pendingRequests.set(requestId, {
                        resolve,
                        reject,
                        timer,
                        clientId: target!.clientId,
                    });

                    try {
                        target!.res.write(
                            `event: command\ndata: ${JSON.stringify({ requestId, action, params })}\n\n`
                        );
                    } catch (writeErr: any) {
                        clearTimeout(timer);
                        pendingRequests.delete(requestId);
                        const err: Error & { statusCode?: number } = new Error(
                            writeErr?.message || 'Failed to write command to Canvas browser tab.'
                        );
                        err.statusCode = 502;
                        reject(err);
                    }
                });

                sendJson(res, 200, { ok: true, clientId: targetClientId, result });
            } catch (error: any) {
                const statusCode = typeof error?.statusCode === 'number' ? error.statusCode : 500;
                sendJson(res, statusCode, {
                    ok: false,
                    ...(targetClientId ? { clientId: targetClientId } : {}),
                    error: error?.message || 'Bridge invoke failed.',
                });
            }
            return;
        }

        next();
    };
};

export const createCanvasBridgePlugin = (): Plugin => ({
    name: 'canvas-local-bridge-plugin',
    configureServer(server) {
        server.middlewares.use('/__canvas_bridge', createCanvasBridgeMiddleware());
    },
    configurePreviewServer(server) {
        server.middlewares.use('/__canvas_bridge', createCanvasBridgeMiddleware());
    },
});
