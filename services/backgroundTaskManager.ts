import {
    NodeData,
    NodeInputMedia,
    NodeType,
    PendingGenerationTask,
    PendingTaskProvider,
    ProjectMeta,
} from '../types';
import { generateCreativeDescription, generateImage, generateVideo } from './geminiService';
import { reportLocalDevFailure, normalizeErrorForLocalLog } from './localDevLogger';
import { createDisplayImageSrc, formatErrorMessage, mergeArtifacts } from './mediaUtils';
import { isPendingTaskResumable, resumePendingTask } from './mode/taskPoller';
import { isAbortError } from './mode/taskUtils';
import { loadProjectGraphOnly, patchStoredProjectNode } from './projectStorage';

export interface ProjectCanvasSink {
    projectId: string;
    applyNodeUpdate: (
        nodeId: string,
        updater: (node: NodeData) => NodeData,
        options?: { persistImmediately?: boolean }
    ) => boolean;
    flushPendingPersist: () => Promise<void>;
}

export interface ActiveTaskInfo {
    key: string;
    projectId: string;
    nodeId: string;
    nodeTitle?: string;
    kind: 'IMAGE' | 'VIDEO' | 'CREATIVE_DESC';
    model?: string;
    taskId?: string;
    provider?: PendingTaskProvider;
    startedAt: number;
    resumed: boolean;
}

interface ActiveTaskEntry {
    info: ActiveTaskInfo;
    controller: AbortController;
    pendingTask?: PendingGenerationTask;
    promise: Promise<any>;
}

export interface StartNodeGenerationParams {
    projectId: string;
    nodeId: string;
    effectiveNode: NodeData;
    immediateOverrides?: Partial<NodeData>;
    inputs: NodeInputMedia[];
    prepareVideoInputs?: (inputs: NodeInputMedia[]) => Promise<NodeInputMedia[]>;
    silent?: boolean;
    throwOnError?: boolean;
}

const makeTaskKey = (projectId: string, nodeId: string) => `${projectId}:${nodeId}`;

const CHANNEL_NAME = 'canvas029_bg_tasks_v1';

class BackgroundTaskManager {
    private activeRuns = new Map<string, ActiveTaskEntry>();
    private mountedSink: ProjectCanvasSink | null = null;
    private projectMetaUpdatedListener: ((meta: ProjectMeta) => void) | null = null;
    private changeListeners = new Set<() => void>();
    private cachedSnapshot: ActiveTaskInfo[] = [];
    private tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    private broadcastChannel: BroadcastChannel | null = null;

    constructor() {
        if (typeof BroadcastChannel !== 'undefined') {
            try {
                this.broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
                this.broadcastChannel.onmessage = (event) => {
                    this.handleBroadcastMessage(event?.data);
                };
            } catch {
                this.broadcastChannel = null;
            }
        }
    }

    private handleBroadcastMessage(payload: any): void {
        if (!payload || typeof payload !== 'object' || payload.sourceTabId === this.tabId) return;
        const { type, projectId, nodeId } = payload;
        if (!projectId || !nodeId || !this.mountedSink || this.mountedSink.projectId !== projectId) return;

        if (type === 'task_completed' && Array.isArray(payload.results) && payload.results.length > 0) {
            void this.applySuccessToMountedOrStorage(
                projectId,
                nodeId,
                payload.nodeType || NodeType.TEXT_TO_VIDEO,
                payload.results,
                false
            );
        } else if (type === 'task_failed') {
            this.mountedSink.applyNodeUpdate(
                nodeId,
                (node) => (node.isLoading || node.pendingTask ? { ...node, isLoading: false, pendingTask: undefined } : node),
                { persistImmediately: false }
            );
        }
    }

    private postBroadcast(payload: Record<string, any>): void {
        if (!this.broadcastChannel) return;
        try {
            this.broadcastChannel.postMessage({
                ...payload,
                sourceTabId: this.tabId,
            });
        } catch {
            // Ignore broadcast failures
        }
    }

    private rebuildSnapshot(): void {
        this.cachedSnapshot = Array.from(this.activeRuns.values()).map((entry) => ({ ...entry.info }));
    }

    private notifyListeners(): void {
        this.rebuildSnapshot();
        for (const listener of this.changeListeners) {
            try {
                listener();
            } catch (e) {
                console.warn('BackgroundTaskManager listener error', e);
            }
        }
    }

    subscribe = (listener: () => void): (() => void) => {
        this.changeListeners.add(listener);
        return () => {
            this.changeListeners.delete(listener);
        };
    };

    getActiveTasksSnapshot = (): ActiveTaskInfo[] => {
        return this.cachedSnapshot;
    };

    setProjectMetaUpdatedListener(listener: ((meta: ProjectMeta) => void) | null): void {
        this.projectMetaUpdatedListener = listener;
    }

    registerProjectSink(sink: ProjectCanvasSink): () => void {
        this.mountedSink = sink;

        for (const entry of this.activeRuns.values()) {
            if (entry.info.projectId !== sink.projectId) continue;
            const pendingTaskSnapshot = entry.pendingTask;
            sink.applyNodeUpdate(entry.info.nodeId, (node) => ({
                ...node,
                isLoading: true,
                ...(pendingTaskSnapshot ? { pendingTask: pendingTaskSnapshot } : {}),
            }));
        }

        return () => {
            if (this.mountedSink === sink) {
                this.mountedSink = null;
            }
        };
    }

    async flushMountedSink(): Promise<void> {
        if (this.mountedSink) {
            await this.mountedSink.flushPendingPersist();
        }
    }

    isNodeRunning(projectId: string, nodeId: string): boolean {
        return this.activeRuns.has(makeTaskKey(projectId, nodeId));
    }

    cancelNodeTask(projectId: string, nodeId: string): void {
        const key = makeTaskKey(projectId, nodeId);
        const entry = this.activeRuns.get(key);
        if (!entry) return;
        entry.controller.abort();
        this.activeRuns.delete(key);
        this.notifyListeners();
    }

    cancelProjectTasks(projectId: string): void {
        let changed = false;
        for (const [key, entry] of this.activeRuns.entries()) {
            if (entry.info.projectId !== projectId) continue;
            entry.controller.abort();
            this.activeRuns.delete(key);
            changed = true;
        }
        if (changed) {
            this.notifyListeners();
        }
    }

    private async applyNodePatch(
        projectId: string,
        nodeId: string,
        updater: (node: NodeData) => NodeData,
        options?: { persistImmediately?: boolean }
    ): Promise<void> {
        if (this.mountedSink && this.mountedSink.projectId === projectId) {
            this.mountedSink.applyNodeUpdate(nodeId, updater, options);
            return;
        }

        const { updatedMeta } = await patchStoredProjectNode(projectId, nodeId, (node) => updater(node));
        if (updatedMeta) {
            this.projectMetaUpdatedListener?.(updatedMeta);
        }
    }

    private async applySuccessToMountedOrStorage(
        projectId: string,
        nodeId: string,
        nodeType: NodeType,
        results: string[],
        shouldBroadcast = true
    ): Promise<void> {
        if (nodeType === NodeType.TEXT_TO_IMAGE) {
            const originalResults = results;
            const displayResults = await Promise.all(
                originalResults.map((src) => createDisplayImageSrc(src))
            );
            const normalizedDisplayResults = displayResults.map((src, idx) => src || originalResults[idx]);
            const nextDisplayPrimary = normalizedDisplayResults[0];
            const nextOriginalPrimary = originalResults[0];

            await this.applyNodePatch(
                projectId,
                nodeId,
                (existingNode) => {
                    const currentDisplayPrimary = existingNode.imageSrc;
                    const currentOriginalPrimary = existingNode.originalImageSrc || existingNode.imageSrc;
                    const existingOriginalArtifacts =
                        existingNode.outputOriginalArtifacts || existingNode.outputArtifacts || [];

                    return {
                        ...existingNode,
                        isLoading: false,
                        pendingTask: undefined,
                        imageSrc: nextDisplayPrimary,
                        originalImageSrc: nextOriginalPrimary,
                        outputArtifacts: mergeArtifacts(
                            normalizedDisplayResults,
                            existingNode.outputArtifacts || [],
                            currentDisplayPrimary
                        ),
                        outputOriginalArtifacts: mergeArtifacts(
                            originalResults,
                            existingOriginalArtifacts,
                            currentOriginalPrimary
                        ),
                    };
                },
                { persistImmediately: true }
            );
        } else {
            const nextPrimary = results[0];
            await this.applyNodePatch(
                projectId,
                nodeId,
                (existingNode) => ({
                    ...existingNode,
                    isLoading: false,
                    pendingTask: undefined,
                    videoSrc: nextPrimary,
                    outputArtifacts: mergeArtifacts(
                        results,
                        existingNode.outputArtifacts || [],
                        existingNode.videoSrc
                    ),
                }),
                { persistImmediately: true }
            );
        }

        if (shouldBroadcast) {
            this.postBroadcast({
                type: 'task_completed',
                projectId,
                nodeId,
                nodeType,
                results,
            });
        }
    }

    async startNodeGeneration(
        params: StartNodeGenerationParams
    ): Promise<{ nodeId: string; results?: string[]; optimizedPrompt?: string } | undefined> {
        const {
            projectId,
            nodeId,
            effectiveNode,
            immediateOverrides,
            inputs: initialInputs,
            prepareVideoInputs,
            silent,
            throwOnError,
        } = params;

        const key = makeTaskKey(projectId, nodeId);
        if (this.activeRuns.has(key)) {
            if (throwOnError) {
                throw new Error(`Node ${nodeId} is already generating.`);
            }
            return undefined;
        }

        const kind: ActiveTaskInfo['kind'] =
            effectiveNode.type === NodeType.CREATIVE_DESC
                ? 'CREATIVE_DESC'
                : effectiveNode.type === NodeType.TEXT_TO_IMAGE
                    ? 'IMAGE'
                    : 'VIDEO';

        const controller = new AbortController();
        const entry: ActiveTaskEntry = {
            info: {
                key,
                projectId,
                nodeId,
                nodeTitle: effectiveNode.title,
                kind,
                model: effectiveNode.model,
                startedAt: Date.now(),
                resumed: false,
            },
            controller,
            promise: Promise.resolve(),
        };

        this.activeRuns.set(key, entry);
        this.notifyListeners();

        const runPromise = (async () => {
            await this.applyNodePatch(
                projectId,
                nodeId,
                (node) => ({
                    ...node,
                    ...(immediateOverrides || {}),
                    isLoading: true,
                    pendingTask: undefined,
                }),
                { persistImmediately: false }
            );

            let resolvedInputs = initialInputs;
            try {
                if (
                    (effectiveNode.type === NodeType.TEXT_TO_VIDEO || effectiveNode.type === NodeType.TEXT_TO_IMAGE) &&
                    resolvedInputs.length > 0 &&
                    prepareVideoInputs
                ) {
                    resolvedInputs = await prepareVideoInputs(resolvedInputs);
                }
                const inputSrcs = resolvedInputs.filter((i) => !i.isAudio).map((i) => i.src);

                if (effectiveNode.type === NodeType.CREATIVE_DESC) {
                    const res = await generateCreativeDescription(
                        effectiveNode.prompt || '',
                        effectiveNode.model === 'TEXT_TO_VIDEO' ? 'VIDEO' : 'IMAGE'
                    );
                    if (controller.signal.aborted) return undefined;
                    await this.applyNodePatch(
                        projectId,
                        nodeId,
                        (node) => ({
                            ...node,
                            optimizedPrompt: res,
                            isLoading: false,
                            pendingTask: undefined,
                        }),
                        { persistImmediately: true }
                    );
                    return { nodeId, optimizedPrompt: res };
                }

                const onTaskCreated = (task: PendingGenerationTask) => {
                    if (controller.signal.aborted) return;
                    entry.pendingTask = task;
                    entry.info = {
                        ...entry.info,
                        taskId: task.taskId,
                        provider: task.provider,
                    };
                    this.notifyListeners();
                    void this.applyNodePatch(
                        projectId,
                        nodeId,
                        (node) => ({
                            ...node,
                            isLoading: true,
                            pendingTask: task,
                        }),
                        { persistImmediately: true }
                    );
                };

                let results: string[] = [];
                if (effectiveNode.type === NodeType.TEXT_TO_IMAGE) {
                    results = await generateImage(
                        effectiveNode.prompt || '',
                        effectiveNode.aspectRatio,
                        effectiveNode.model,
                        effectiveNode.resolution,
                        effectiveNode.count || 1,
                        inputSrcs,
                        !!effectiveNode.promptOptimize,
                        effectiveNode.quality,
                        { onTaskCreated, signal: controller.signal }
                    );
                } else if (effectiveNode.type === NodeType.TEXT_TO_VIDEO) {
                    results = await generateVideo(
                        effectiveNode.prompt || '',
                        inputSrcs,
                        resolvedInputs,
                        effectiveNode.aspectRatio,
                        effectiveNode.model,
                        effectiveNode.resolution,
                        effectiveNode.size,
                        effectiveNode.duration,
                        effectiveNode.count || 1,
                        false,
                        effectiveNode.activeToolbarItem === 'start_end',
                        effectiveNode.activeToolbarItem === 'all_reference',
                        { onTaskCreated, signal: controller.signal }
                    );
                }

                if (controller.signal.aborted) return undefined;
                if (results.length > 0) {
                    await this.applySuccessToMountedOrStorage(projectId, nodeId, effectiveNode.type, results, true);
                    return { nodeId, results };
                }
                throw new Error('No results returned');
            } catch (e: any) {
                if (isAbortError(e) || controller.signal.aborted) {
                    return undefined;
                }

                console.error(e);
                const errorMessage = formatErrorMessage(e);
                reportLocalDevFailure({
                    event: 'generation_failed',
                    projectId,
                    nodeId,
                    nodeType: effectiveNode.type,
                    model: effectiveNode.model,
                    aspectRatio: effectiveNode.aspectRatio,
                    resolution: effectiveNode.resolution,
                    duration: effectiveNode.duration,
                    activeToolbarItem: effectiveNode.activeToolbarItem,
                    inputCount: resolvedInputs.length,
                    inputKinds: resolvedInputs.map((input) => (input.isAudio ? 'audio' : input.isVideo ? 'video' : 'image')),
                    errorMessage,
                    sd2Payload: e?.sd2Payload,
                    sd2CreateUrl: e?.sd2CreateUrl,
                    error: normalizeErrorForLocalLog(e),
                });

                await this.applyNodePatch(
                    projectId,
                    nodeId,
                    (node) => ({
                        ...node,
                        isLoading: false,
                        pendingTask: undefined,
                    }),
                    { persistImmediately: true }
                );
                this.postBroadcast({
                    type: 'task_failed',
                    projectId,
                    nodeId,
                });

                const isProjectCurrentlyActive = this.mountedSink?.projectId === projectId;
                if (!silent && isProjectCurrentlyActive) {
                    alert(`Generation Failed: ${errorMessage}`);
                }
                if (throwOnError) {
                    throw new Error(errorMessage);
                }
                return undefined;
            } finally {
                if (this.activeRuns.get(key) === entry) {
                    this.activeRuns.delete(key);
                    this.notifyListeners();
                }
            }
        })();

        entry.promise = runPromise;
        return await runPromise;
    }

    private launchResumedTask(projectId: string, node: NodeData, task: PendingGenerationTask): void {
        const key = makeTaskKey(projectId, node.id);
        if (this.activeRuns.has(key)) return;

        const controller = new AbortController();
        const entry: ActiveTaskEntry = {
            info: {
                key,
                projectId,
                nodeId: node.id,
                nodeTitle: node.title,
                kind: task.kind,
                model: task.modelName || node.model,
                taskId: task.taskId,
                provider: task.provider,
                startedAt: task.createdAt || Date.now(),
                resumed: true,
            },
            controller,
            pendingTask: task,
            promise: Promise.resolve(),
        };

        this.activeRuns.set(key, entry);
        this.notifyListeners();

        const resumePromise = (async () => {
            try {
                const results = await resumePendingTask(task, controller.signal);
                if (controller.signal.aborted) return;
                if (results.length > 0) {
                    const nodeType = task.kind === 'IMAGE' ? NodeType.TEXT_TO_IMAGE : NodeType.TEXT_TO_VIDEO;
                    await this.applySuccessToMountedOrStorage(projectId, node.id, nodeType, results, true);
                    return;
                }
                throw new Error('Resumed task returned empty result.');
            } catch (e: any) {
                if (isAbortError(e) || controller.signal.aborted) {
                    return;
                }

                const errorMessage = formatErrorMessage(e);
                console.warn(`[BackgroundTaskManager] Resumed task ${task.taskId} failed:`, errorMessage);
                reportLocalDevFailure({
                    event: 'generation_resume_failed',
                    projectId,
                    nodeId: node.id,
                    model: task.modelName,
                    provider: task.provider,
                    taskId: task.taskId,
                    errorMessage,
                    error: normalizeErrorForLocalLog(e),
                });

                await this.applyNodePatch(
                    projectId,
                    node.id,
                    (existing) => ({
                        ...existing,
                        isLoading: false,
                        pendingTask: undefined,
                    }),
                    { persistImmediately: true }
                );
                this.postBroadcast({
                    type: 'task_failed',
                    projectId,
                    nodeId: node.id,
                });
            } finally {
                if (this.activeRuns.get(key) === entry) {
                    this.activeRuns.delete(key);
                    this.notifyListeners();
                }
            }
        })();

        entry.promise = resumePromise;
    }

    async resumeAllPendingTasks(projectIds: string[]): Promise<number> {
        let resumedCount = 0;

        for (const projectId of projectIds) {
            try {
                const snapshot = await loadProjectGraphOnly(projectId);
                if (!snapshot || !Array.isArray(snapshot.nodes)) continue;

                for (const node of snapshot.nodes) {
                    if (!node?.pendingTask) continue;

                    if (!isPendingTaskResumable(node.pendingTask)) {
                        await this.applyNodePatch(
                            projectId,
                            node.id,
                            (existing) => ({
                                ...existing,
                                isLoading: false,
                                pendingTask: undefined,
                            }),
                            { persistImmediately: true }
                        );
                        continue;
                    }

                    const key = makeTaskKey(projectId, node.id);
                    if (this.activeRuns.has(key)) continue;

                    this.launchResumedTask(projectId, node, node.pendingTask);
                    resumedCount++;
                }
            } catch (e) {
                console.warn(`Failed to scan project ${projectId} for pending tasks`, e);
            }
        }

        return resumedCount;
    }
}

export const backgroundTaskManager = new BackgroundTaskManager();
