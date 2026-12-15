import React, { useRef, useEffect, useState, useMemo, useCallback, useSyncExternalStore } from 'react';
import Sidebar from './components/Sidebar';
import { CanvasTransform, Point, NodeData, NodeType, ProjectMeta } from './types';
import { backgroundTaskManager } from './services/backgroundTaskManager';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { SettingsModal } from './components/Settings/SettingsModal';
import { ContextMenu } from './components/ContextMenu';
import { QuickAddMenu } from './components/QuickAddMenu';
import { NewWorkflowDialog } from './components/NewWorkflowDialog';
import { PreviewModal } from './components/PreviewModal';
import { CanvasArea } from './components/CanvasArea';
import { ImageCropModal, ImageCropResult } from './components/ImageCropModal';
import { VideoToolsModal, VideoClipExportItem, VideoFrameCaptureResult } from './components/VideoToolsModal';
import { formatCompactSeconds } from './services/videoEditor';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CanvasAssetPickerModal } from './components/CanvasAssetPickerModal';
import { ProjectLauncher } from './components/ProjectLauncher';
import { Icons } from './components/Icons';
import { createWorkflowMediaSerializer } from './services/workflowSerialization';
import { computeAutoLayout } from './services/canvasLayout';
import { canConnectNodes } from './hooks/useConnectionManager';
import {
    buildModelsCatalog,
    canvasBridgeClient,
    dataUrlToFile,
    estimateModelPriceForBridge,
    fetchBalanceForBridge,
    fetchLivePricingForBridge,
    serializeNodeForBridge,
    summarizeMediaValue,
} from './services/canvasBridgeClient';
import {
    loadProjectsIndex,
    createProject,
    updateProjectMeta,
    duplicateProject,
    deleteProject,
    exportProjectAsWorkflow,
    importWorkflowFileAsProject,
    setProjectCustomCover,
    resetProjectCoverToAuto,
    getLastOpenedProjectId,
    setLastOpenedProjectId,
    sortProjectsList,
} from './services/projectStorage';
import {
    useCanvasState,
    useNodeOperations,
    useConnectionManager,
    useClipboard,
    useKeyboardShortcuts,
    useGrouping,
    useCanvasHandlers,
    createDisplayImageSrc,
} from './hooks';

const loadInitialTheme = (): boolean => {
    try {
        const storedTheme = localStorage.getItem('canvas_theme_dark');
        if (storedTheme !== null) return JSON.parse(storedTheme) !== false;
        const legacyBg = localStorage.getItem('canvas_bg');
        if (legacyBg !== null) return JSON.parse(legacyBg) !== '#F5F7FA';
    } catch {
        // Ignore invalid storage values
    }
    return true;
};

const SESSION_ACTIVE_PROJECT_KEY = 'canvas_session_active_project_id_v1';

const getSessionActiveProjectId = (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
        return window.sessionStorage.getItem(SESSION_ACTIVE_PROJECT_KEY) || null;
    } catch {
        return null;
    }
};

const setSessionActiveProjectId = (projectId: string | null) => {
    if (typeof window === 'undefined') return;
    try {
        if (projectId) {
            window.sessionStorage.setItem(SESSION_ACTIVE_PROJECT_KEY, projectId);
        } else {
            window.sessionStorage.removeItem(SESSION_ACTIVE_PROJECT_KEY);
        }
    } catch {
        // Ignore sessionStorage restrictions
    }
};

const App: React.FC = () => {
    const [projects, setProjects] = useState<ProjectMeta[]>([]);
    const [isProjectsReady, setIsProjectsReady] = useState(false);
    const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
    const [lastOpenedProjectId, setLastOpenedProjectIdState] = useState<string | null>(() => getLastOpenedProjectId());
    const [isDark, setIsDark] = useState<boolean>(() => loadInitialTheme());
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const activeTasks = useSyncExternalStore(
        backgroundTaskManager.subscribe,
        backgroundTaskManager.getActiveTasksSnapshot,
        backgroundTaskManager.getActiveTasksSnapshot
    );
    const activeTaskCountsByProject = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const task of activeTasks) {
            counts[task.projectId] = (counts[task.projectId] || 0) + 1;
        }
        return counts;
    }, [activeTasks]);

    useEffect(() => {
        let cancelled = false;
        loadProjectsIndex()
            .then((list) => {
                if (cancelled) return;
                setProjects(list);
                const sessionProjectId = getSessionActiveProjectId();
                if (sessionProjectId && list.some((p) => p.id === sessionProjectId)) {
                    setActiveProjectId((prev) => prev ?? sessionProjectId);
                } else if (sessionProjectId) {
                    setSessionActiveProjectId(null);
                }
                void backgroundTaskManager.resumeAllPendingTasks(list.map((p) => p.id));
            })
            .catch((err) => {
                console.warn('Failed to load projects index', err);
            })
            .finally(() => {
                if (!cancelled) setIsProjectsReady(true);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const handleToggleTheme = useCallback((dark: boolean) => {
        setIsDark(dark);
        try {
            localStorage.setItem('canvas_theme_dark', JSON.stringify(dark));
            localStorage.setItem('canvas_bg', JSON.stringify(dark ? '#0B0C0E' : '#F5F7FA'));
        } catch {
            // Ignore storage errors
        }
    }, []);

    const handleOpenProject = useCallback((projectId: string) => {
        setLastOpenedProjectId(projectId);
        setLastOpenedProjectIdState(projectId);
        setSessionActiveProjectId(projectId);
        setActiveProjectId(projectId);
    }, []);

    const handleCreateProject = useCallback(async (
        name: string,
        description?: string,
        options?: { open?: boolean },
    ): Promise<ProjectMeta> => {
        const created = await createProject({
            name,
            description,
            defaultBg: isDark ? '#0B0C0E' : '#F5F7FA',
        });
        setProjects((prev) => sortProjectsList([created, ...prev]));
        if (options?.open !== false) {
            setLastOpenedProjectId(created.id);
            setLastOpenedProjectIdState(created.id);
            setSessionActiveProjectId(created.id);
            setActiveProjectId(created.id);
        }
        return created;
    }, [isDark]);

    const handleUpdateProject = useCallback(async (
        id: string,
        patch: { name?: string; description?: string; pinned?: boolean },
    ) => {
        const nextList = await updateProjectMeta(id, patch);
        setProjects(nextList);
    }, []);

    const handleRenameProject = useCallback(async (id: string, name: string) => {
        const nextList = await updateProjectMeta(id, { name });
        setProjects(nextList);
    }, []);

    const handleDuplicateProject = useCallback(async (id: string) => {
        const cloned = await duplicateProject(id);
        if (cloned) {
            setProjects((prev) => sortProjectsList([cloned, ...prev]));
        }
    }, []);

    const handleDeleteProject = useCallback(async (id: string) => {
        backgroundTaskManager.cancelProjectTasks(id);
        const nextList = await deleteProject(id);
        setProjects(nextList);
        setLastOpenedProjectIdState(getLastOpenedProjectId());
        if (getSessionActiveProjectId() === id) {
            setSessionActiveProjectId(null);
        }
        setActiveProjectId((prev) => (prev === id ? null : prev));
    }, []);

    const handleImportWorkflowFile = useCallback(async (file: File) => {
        const created = await importWorkflowFileAsProject(file, isDark ? '#0B0C0E' : '#F5F7FA');
        setProjects((prev) => sortProjectsList([created, ...prev]));
    }, [isDark]);

    const handleExportProject = useCallback(async (project: ProjectMeta) => {
        return await exportProjectAsWorkflow(project);
    }, []);

    const handleProjectMetaUpdated = useCallback((updatedMeta: ProjectMeta) => {
        setProjects((prev) =>
            sortProjectsList(prev.map((item) => (item.id === updatedMeta.id ? updatedMeta : item)))
        );
    }, []);

    useEffect(() => {
        backgroundTaskManager.setProjectMetaUpdatedListener(handleProjectMetaUpdated);
        return () => {
            backgroundTaskManager.setProjectMetaUpdatedListener(null);
        };
    }, [handleProjectMetaUpdated]);

    const handleSetProjectCover = useCallback(async (
        id: string,
        input: { type: 'image' | 'video'; src?: string; file?: File },
    ) => {
        const nextList = await setProjectCustomCover(id, input);
        setProjects(nextList);
    }, []);

    const handleResetProjectCover = useCallback(async (id: string) => {
        const nextList = await resetProjectCoverToAuto(id);
        setProjects(nextList);
    }, []);

    const handleBackToProjects = useCallback(() => {
        setSessionActiveProjectId(null);
        setActiveProjectId(null);
    }, []);

    const activeProject = useMemo(
        () => (activeProjectId ? projects.find((p) => p.id === activeProjectId) || null : null),
        [activeProjectId, projects]
    );

    const appBridgeStateRef = useRef({
        projects,
        activeProject,
        isProjectsReady,
        handleCreateProject,
        handleOpenProject,
        handleRenameProject,
        handleDeleteProject,
        handleBackToProjects,
    });
    appBridgeStateRef.current = {
        projects,
        activeProject,
        isProjectsReady,
        handleCreateProject,
        handleOpenProject,
        handleRenameProject,
        handleDeleteProject,
        handleBackToProjects,
    };

    useEffect(() => {
        canvasBridgeClient.updateMeta({
            view: activeProject ? 'canvas' : 'launcher',
            projectId: activeProject?.id ?? null,
            projectName: activeProject?.name ?? null,
        });
        if (!activeProject) {
            canvasBridgeClient.setCanvasReady(null, false);
        }
    }, [activeProject]);

    useEffect(() => {
        const unregister = canvasBridgeClient.registerAppHandlers({
            'canvas.get_state': () => {
                const state = appBridgeStateRef.current;
                return {
                    view: state.activeProject ? 'canvas' : 'launcher',
                    activeProject: state.activeProject,
                    isProjectsReady: state.isProjectsReady,
                    projectsCount: state.projects.length,
                    activeBackgroundTasks: backgroundTaskManager.getActiveTasksSnapshot(),
                };
            },
            'model.list': (params) => buildModelsCatalog(params.category),
            'model.estimate_price': (params) => estimateModelPriceForBridge(params),
            'model.live_pricing': (params) => fetchLivePricingForBridge(params),
            'account.balance': (params) => fetchBalanceForBridge(params),
            'project.list': (params) => {
                const includeCovers = Boolean(params.includeCovers);
                const list = appBridgeStateRef.current.projects.map((item) => {
                    if (includeCovers || !item.coverThumb) return item;
                    const { coverThumb, ...rest } = item;
                    return {
                        ...rest,
                        coverThumb: summarizeMediaValue(coverThumb, false),
                    };
                });
                return { projects: list };
            },
            'project.create': async (params) => {
                const name = String(params.name || '').trim();
                if (!name) throw new Error('Project name is required.');
                const open = params.open !== false;
                const created = await appBridgeStateRef.current.handleCreateProject(
                    name,
                    typeof params.description === 'string' ? params.description : undefined,
                    { open },
                );
                if (open) {
                    await canvasBridgeClient.waitForCanvasReady(created.id);
                }
                return { project: created, opened: open };
            },
            'project.open': async (params) => {
                const projectId = String(params.projectId || '').trim();
                if (!projectId) throw new Error('projectId is required.');
                const target = appBridgeStateRef.current.projects.find((p) => p.id === projectId);
                if (!target) throw new Error(`Project not found: ${projectId}`);
                await backgroundTaskManager.flushMountedSink();
                appBridgeStateRef.current.handleOpenProject(projectId);
                await canvasBridgeClient.waitForCanvasReady(projectId);
                return { project: target, opened: true };
            },
            'project.close': () => {
                appBridgeStateRef.current.handleBackToProjects();
                return { ok: true, view: 'launcher' };
            },
            'project.rename': async (params) => {
                const projectId = String(params.projectId || '').trim();
                const name = String(params.name || '').trim();
                if (!projectId || !name) throw new Error('projectId and name are required.');
                const target = appBridgeStateRef.current.projects.find((p) => p.id === projectId);
                if (!target) throw new Error(`Project not found: ${projectId}`);
                await appBridgeStateRef.current.handleRenameProject(projectId, name);
                return { projectId, name };
            },
            'project.delete': async (params) => {
                const projectId = String(params.projectId || '').trim();
                if (!projectId) throw new Error('projectId is required.');
                const target = appBridgeStateRef.current.projects.find((p) => p.id === projectId);
                if (!target) throw new Error(`Project not found: ${projectId}`);
                await appBridgeStateRef.current.handleDeleteProject(projectId);
                return { deleted: true, projectId };
            },
        });
        const stopBridge = canvasBridgeClient.start();
        return () => {
            unregister();
            stopBridge();
        };
    }, []);

    return (
        <>
            <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} isDark={isDark} />
            {activeProject ? (
                <CanvasWithSidebar
                    key={activeProject.id}
                    project={activeProject}
                    isDarkTheme={isDark}
                    onToggleTheme={handleToggleTheme}
                    isSettingsOpen={isSettingsOpen}
                    setIsSettingsOpen={setIsSettingsOpen}
                    onBackToProjects={handleBackToProjects}
                    onRenameProject={handleRenameProject}
                    onProjectMetaUpdated={handleProjectMetaUpdated}
                />
            ) : (
                <ProjectLauncher
                    projects={projects}
                    isReady={isProjectsReady}
                    lastOpenedProjectId={lastOpenedProjectId}
                    activeTaskCountsByProject={activeTaskCountsByProject}
                    isDark={isDark}
                    onToggleTheme={handleToggleTheme}
                    onOpenProject={handleOpenProject}
                    onCreateProject={handleCreateProject}
                    onUpdateProject={handleUpdateProject}
                    onDuplicateProject={handleDuplicateProject}
                    onDeleteProject={handleDeleteProject}
                    onImportWorkflowFile={handleImportWorkflowFile}
                    onExportProject={handleExportProject}
                    onSetProjectCover={handleSetProjectCover}
                    onResetProjectCover={handleResetProjectCover}
                    onOpenSettings={() => setIsSettingsOpen(true)}
                />
            )}
        </>
    );
};

const CULL_RENDER_THRESHOLD = 300;

function useStableCallback<T extends (...args: any[]) => any>(callback: T): T {
    const callbackRef = useRef(callback);
    useEffect(() => {
        callbackRef.current = callback;
    }, [callback]);
    return useCallback(((...args: any[]) => callbackRef.current(...args)) as T, []);
}

interface CanvasWithSidebarProps {
    project: ProjectMeta;
    isDarkTheme: boolean;
    onToggleTheme: (dark: boolean) => void;
    isSettingsOpen: boolean;
    setIsSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
    onBackToProjects: () => void;
    onRenameProject: (id: string, name: string) => Promise<void>;
    onProjectMetaUpdated: (meta: ProjectMeta) => void;
}

const CanvasWithSidebar: React.FC<CanvasWithSidebarProps> = ({
    project,
    isDarkTheme,
    onToggleTheme,
    isSettingsOpen,
    setIsSettingsOpen,
    onBackToProjects,
    onRenameProject,
    onProjectMetaUpdated,
}) => {
    // ========== Refs ==========
    const containerRef = useRef<HTMLDivElement>(null);
    const dragStartRef = useRef<{ x: number; y: number; w?: number; h?: number; nodeId?: string; initialNodeX?: number; direction?: string }>({ x: 0, y: 0 });
    const initialTransformRef = useRef<CanvasTransform>({ x: 0, y: 0, k: 1 });
    const initialNodePositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
    const connectionStartRef = useRef<{ nodeId: string; type: 'source' | 'target' } | null>(null);
    const trySelectConnectionRef = useRef<((clientX: number, clientY: number) => boolean) | null>(null);
    const lastMousePosRef = useRef<Point>({ x: 0, y: 0 });
    const workflowInputRef = useRef<HTMLInputElement>(null);
    const assetInputRef = useRef<HTMLInputElement>(null);
    const replaceImageRef = useRef<HTMLInputElement>(null);
    const nodeToReplaceRef = useRef<string | null>(null);
    const importTargetPosRef = useRef<Point | null>(null);
    const draggingNodesRef = useRef<Set<string>>(new Set());
    const touchStartRef = useRef<{ x: number; y: number; dist: number; centerX: number; centerY: number } | null>(null);
    const [assetPickerTargetNodeId, setAssetPickerTargetNodeId] = useState<string | null>(null);
    const [renderModeOverride, setRenderModeOverride] = useState<'AUTO' | 'FULL' | 'CULL'>('AUTO');
    const [draggingNodeIds, setDraggingNodeIds] = useState<Set<string>>(new Set());
    const [bulkConnectSourceIds, setBulkConnectSourceIds] = useState<Set<string> | null>(null);
    const [cropTarget, setCropTarget] = useState<{ nodeId: string; source: string; fallbackSource?: string } | null>(null);
    const [videoToolTarget, setVideoToolTarget] = useState<{ nodeId: string; source: string; title: string; mode: 'clip' | 'frame' } | null>(null);
    const [isReturningToProjects, setIsReturningToProjects] = useState(false);
    const [isEditingProjectName, setIsEditingProjectName] = useState(false);
    const [editingProjectName, setEditingProjectName] = useState(project.name);
    const projectNameInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!isEditingProjectName) {
            setEditingProjectName(project.name);
        }
    }, [project.name, isEditingProjectName]);

    useEffect(() => {
        if (isEditingProjectName) {
            projectNameInputRef.current?.focus();
            projectNameInputRef.current?.select();
        }
    }, [isEditingProjectName]);

    // ========== Canvas State ==========
    const canvasState = useCanvasState({
        projectId: project.id,
        initialIsDark: isDarkTheme,
        onProjectMetaUpdated,
    });
    const {
        nodes, setNodes, connections, setConnections, transform, setTransform,
        canvasBg, setCanvasBg, deletedNodes, setDeletedNodes,
        selectedNodeIds, setSelectedNodeIds, selectedConnectionId, setSelectedConnectionId,
        selectionBox, setSelectionBox, dragMode, setDragMode, dragModeRef,
        viewportSize, setViewportSize, visibleNodes, visibleConnections, nodeById,
        getNodesIntersectingBounds,
        previewMedia, setPreviewMedia, contextMenu, setContextMenu,
        quickAddMenu, setQuickAddMenu, showNewWorkflowDialog, setShowNewWorkflowDialog,
        showMinimap,
        showColorPicker, setShowColorPicker, nextGroupColor, setNextGroupColor,
        desktopPlatform, setDesktopPlatform,
        tempConnection, setTempConnection, suggestedNodes, setSuggestedNodes,
        isDark, isStorageHydrated, saveStatus, screenToWorld, updateNodeData,
        applyBackgroundNodeUpdate, markInteractionActivity, flushPendingPersist,
    } = canvasState;
    const sidebarNodesRef = useRef<NodeData[]>([]);

    const activeTasks = useSyncExternalStore(
        backgroundTaskManager.subscribe,
        backgroundTaskManager.getActiveTasksSnapshot,
        backgroundTaskManager.getActiveTasksSnapshot
    );

    useEffect(() => {
        if (!isStorageHydrated) return;
        return backgroundTaskManager.registerProjectSink({
            projectId: project.id,
            applyNodeUpdate: applyBackgroundNodeUpdate,
            flushPendingPersist,
        });
    }, [project.id, isStorageHydrated, applyBackgroundNodeUpdate, flushPendingPersist]);

    // ========== Hooks ==========
    const connectionManager = useConnectionManager({
        nodes, connections, setConnections, setDragMode, setTempConnection, setSuggestedNodes, setSelectedConnectionId,
    });
    const { getInputImages, createConnection, createConnections, removeConnection } = connectionManager;

    const nodeOps = useNodeOperations({
        projectId: project.id,
        nodes, setNodes, connections, setConnections, deletedNodes, setDeletedNodes,
        selectedNodeIds, setSelectedNodeIds, updateNodeData, markInteractionActivity, screenToWorld, getInputImages, containerRef,
    });
    const { addNode, addAudioNodeFromFile, deleteNode, handleGenerate, handleMaximize, handleDownload, handleAlign, handleToolbarAction, generateId } = nodeOps;

    const handleCrop = useCallback((nodeId: string) => {
        const node = nodes.find(candidate => candidate.id === nodeId);
        const source = node?.originalImageSrc || node?.imageSrc;
        const fallbackSource =
            node?.originalImageSrc && node?.imageSrc && node.originalImageSrc !== node.imageSrc
                ? node.imageSrc
                : undefined;
        if (!node || !source) return;
        setCropTarget({ nodeId, source, fallbackSource });
    }, [nodes]);

    const handleCropComplete = useCallback(async (result: ImageCropResult) => {
        if (!cropTarget) return;
        const sourceNode = nodes.find(candidate => candidate.id === cropTarget.nodeId);
        if (!sourceNode) throw new Error('The source image node no longer exists.');

        const displaySrc = await createDisplayImageSrc(result.dataUrl);
        const ratio = result.width / result.height;
        const maxWidth = sourceNode.width || 320;
        const maxHeight = sourceNode.height || 240;
        const width = ratio >= maxWidth / maxHeight ? maxWidth : Math.max(120, Math.round(maxHeight * ratio));
        const height = ratio >= maxWidth / maxHeight ? Math.max(120, Math.round(maxWidth / ratio)) : maxHeight;
        const gap = 40;

        addNode(NodeType.ORIGINAL_IMAGE, sourceNode.x + sourceNode.width + gap, sourceNode.y, {
            width,
            height,
            title: `${sourceNode.title} - Crop`,
            aspectRatio: `${result.width}:${result.height}`,
            imageSrc: displaySrc,
            originalImageSrc: result.dataUrl,
            outputArtifacts: [displaySrc],
            outputOriginalArtifacts: [result.dataUrl],
        });
        setCropTarget(null);
    }, [addNode, createDisplayImageSrc, cropTarget, nodes]);

    const handleCanvasToolbarAction = useCallback((nodeId: string, action: string) => {
        if (action === 'clip' || action === 'capture_frame') {
            const node = nodes.find(candidate => candidate.id === nodeId);
            if (!node?.videoSrc || node.isLoading) return;
            setVideoToolTarget({
                nodeId,
                source: node.videoSrc,
                title: node.title || '视频节点',
                mode: action === 'clip' ? 'clip' : 'frame',
            });
            return;
        }
        handleToolbarAction(nodeId, action);
    }, [handleToolbarAction, nodes]);

    const handleVideoFrameCaptured = useCallback(async (result: VideoFrameCaptureResult) => {
        if (!videoToolTarget) return;
        const sourceNode = nodes.find(candidate => candidate.id === videoToolTarget.nodeId);
        if (!sourceNode) throw new Error('源视频节点已不存在。');

        const displaySrc = await createDisplayImageSrc(result.dataUrl);
        const ratio = result.width / Math.max(1, result.height);
        const maxWidth = sourceNode.width || 320;
        const maxHeight = sourceNode.height || 240;
        const width = ratio >= maxWidth / maxHeight ? maxWidth : Math.max(120, Math.round(maxHeight * ratio));
        const height = ratio >= maxWidth / maxHeight ? Math.max(120, Math.round(maxWidth / ratio)) : maxHeight;
        const gap = 40;

        addNode(NodeType.ORIGINAL_IMAGE, sourceNode.x + sourceNode.width + gap, sourceNode.y, {
            width,
            height,
            title: `${sourceNode.title}_截帧_${formatCompactSeconds(result.timestamp)}`,
            aspectRatio: `${result.width}:${result.height}`,
            imageSrc: displaySrc,
            originalImageSrc: result.dataUrl,
            outputArtifacts: [displaySrc],
            outputOriginalArtifacts: [result.dataUrl],
        });
        setVideoToolTarget(null);
    }, [addNode, createDisplayImageSrc, nodes, videoToolTarget]);

    const handleVideoClipsExported = useCallback(async (items: VideoClipExportItem[]) => {
        if (!videoToolTarget) return;
        const sourceNode = nodes.find(candidate => candidate.id === videoToolTarget.nodeId);
        if (!sourceNode) throw new Error('源视频节点已不存在。');

        const gapX = 40;
        const gapY = 70;
        const maxWidth = sourceNode.width || 400 * (16 / 9);
        const maxHeight = sourceNode.height || 400;

        items.forEach((clip, idx) => {
            const ratio = clip.width / Math.max(1, clip.height);
            const width = ratio >= maxWidth / maxHeight ? maxWidth : Math.max(160, Math.round(maxHeight * ratio));
            const height = ratio >= maxWidth / maxHeight ? Math.max(120, Math.round(maxWidth / ratio)) : maxHeight;

            addNode(
                NodeType.TEXT_TO_VIDEO,
                sourceNode.x + sourceNode.width + gapX,
                sourceNode.y + idx * (height + gapY),
                {
                    width,
                    height,
                    title: items.length > 1 ? `${sourceNode.title}_片段${idx + 1}` : `${sourceNode.title}_剪辑`,
                    aspectRatio: sourceNode.aspectRatio || '16:9',
                    resolution: sourceNode.resolution || '720p',
                    duration: sourceNode.duration || `${Math.max(1, Math.round(clip.duration))}s`,
                    model: sourceNode.model,
                    videoSrc: clip.dataUrl,
                    outputArtifacts: [clip.dataUrl],
                }
            );
        });
        setVideoToolTarget(null);
    }, [addNode, nodes, videoToolTarget]);

    const grouping = useGrouping({
        nodes, setNodes, selectedNodeIds, setSelectedNodeIds, nextGroupColor, setNextGroupColor, setShowColorPicker,
    });
    const { handleGroupSelection, handleUngroup, handleGroupColorChange, getSelectionCenter } = grouping;

    const clipboard = useClipboard({
        nodes, setNodes, connections, setConnections, selectedNodeIds, setSelectedNodeIds, screenToWorld, addNode, addAudioNodeFromFile, lastMousePosRef,
    });
    const { internalClipboard, performCopy, performPaste, copyImageToClipboard } = clipboard;

    const { spacePressed } = useKeyboardShortcuts({
        nodes, setNodes, connections, setConnections,
        viewportSize, setTransform,
        selectedNodeIds, setSelectedNodeIds, selectedConnectionId, setSelectedConnectionId,
        deletedNodes, setDeletedNodes, previewMedia, setPreviewMedia,
        contextMenu, setContextMenu, quickAddMenu, setQuickAddMenu,
        showNewWorkflowDialog, setShowNewWorkflowDialog, isSettingsOpen, setIsSettingsOpen,
        showColorPicker, setShowColorPicker, performCopy, handleAlign, handleGroupSelection,
        bulkConnectSourceIds, setBulkConnectSourceIds,
        isModalOpen: Boolean(cropTarget || videoToolTarget || assetPickerTargetNodeId),
    });

    const triggerReplaceImage = (nodeId: string) => {
        nodeToReplaceRef.current = nodeId;
        replaceImageRef.current?.click();
    };

    const sidebarNodes = useMemo(() => {
        const nextNodes = [...nodes, ...deletedNodes].filter((node) => (
            !!node.imageSrc ||
            !!node.originalImageSrc ||
            !!node.videoSrc ||
            !!node.audioSrc ||
            !!node.audioFile ||
            !!(node.outputArtifacts && node.outputArtifacts.length > 0) ||
            !!(node.outputOriginalArtifacts && node.outputOriginalArtifacts.length > 0)
        ));

        const prevNodes = sidebarNodesRef.current;
        if (prevNodes.length === nextNodes.length && prevNodes.every((node, index) => node === nextNodes[index])) {
            return prevNodes;
        }

        sidebarNodesRef.current = nextNodes;
        return nextNodes;
    }, [nodes, deletedNodes]);

    const handleSidebarLoadWorkflow = useCallback(() => workflowInputRef.current?.click(), []);
    const handleSidebarNewWorkflow = useCallback(() => setShowNewWorkflowDialog(true), []);
    const handleSidebarImportAsset = useCallback(() => {
        importTargetPosRef.current = null;
        assetInputRef.current?.click();
    }, []);
    const handleContextUploadMedia = useCallback((pos: { x: number; y: number }) => {
        importTargetPosRef.current = pos;
        assetInputRef.current?.click();
    }, []);
    const handleContextAutoLayout = useCallback(() => {
        const layout = computeAutoLayout(nodes, connections);
        if (layout.movedCount > 0 || layout.updatedGroupsCount > 0) {
            setNodes((prev) =>
                prev.map((node) => {
                    const nextPos = layout.positions.get(node.id);
                    if (nextPos) {
                        return { ...node, x: nextPos.x, y: nextPos.y };
                    }
                    const nextGroup = layout.groupUpdates.get(node.id);
                    if (nextGroup) {
                        return { ...node, ...nextGroup };
                    }
                    return node;
                })
            );
        }
    }, [nodes, connections, setNodes]);
    const handleSidebarOpenSettings = useCallback(() => setIsSettingsOpen(true), []);
    const handleSidebarToggleDesktop = useCallback(() => {
        setDesktopPlatform(prev => prev === 'WIN' ? 'MAC' : 'WIN');
    }, [setDesktopPlatform]);

    // ========== Canvas Handlers ==========
    const handlers = useCanvasHandlers({
        refs: {
            containerRef, dragStartRef, initialTransformRef, initialNodePositionsRef,
            connectionStartRef, trySelectConnectionRef, lastMousePosRef,
            replaceImageRef, nodeToReplaceRef, importTargetPosRef, draggingNodesRef, touchStartRef, spacePressed,
        },
        state: {
            nodes, deletedNodes, connections, transform, selectedNodeIds, selectedConnectionId, dragMode,
            contextMenu, quickAddMenu, showColorPicker, desktopPlatform, projectName: project.name,
            setNodes, setConnections, setTransform, setDeletedNodes,
            setSelectedNodeIds, setSelectedConnectionId, setSelectionBox, setDragMode,
            setTempConnection, setSuggestedNodes, setContextMenu, setQuickAddMenu,
            setShowNewWorkflowDialog, setPreviewMedia, setCanvasBg, setShowColorPicker, setNextGroupColor,
            setDraggingNodeIds,
            bulkConnectSourceIds, setBulkConnectSourceIds,
            getNodesIntersectingBounds, screenToWorld, updateNodeData, markInteractionActivity,
        },
        ops: {
            addNode, addAudioNodeFromFile, generateId, createConnection, createConnections,
        },
    });

    const handleSidebarAddNode = useStableCallback(addNode);
    const handleSidebarSaveWorkflow = useStableCallback(handlers.handleSaveWorkflow);
    const handleSidebarPreviewMedia = useStableCallback(handlers.handleHistoryPreview);
    const autoRenderMode = nodes.length > CULL_RENDER_THRESHOLD ? 'CULL' : 'FULL';
    const effectiveRenderMode = renderModeOverride === 'AUTO' ? autoRenderMode : renderModeOverride;

    const renderedNodes = useMemo(
        () => effectiveRenderMode === 'FULL' ? nodes : visibleNodes,
        [effectiveRenderMode, nodes, visibleNodes]
    );
    const renderedConnections = useMemo(
        () => effectiveRenderMode === 'FULL' ? connections : visibleConnections,
        [effectiveRenderMode, connections, visibleConnections]
    );

    // ========== Effects ==========
    useEffect(() => {
        const updateViewportSize = () => {
            if (containerRef.current) {
                const rect = containerRef.current.getBoundingClientRect();
                setViewportSize({ width: rect.width, height: rect.height });
            }
        };
        const timer = setTimeout(updateViewportSize, 0);
        window.addEventListener('resize', updateViewportSize);
        return () => { clearTimeout(timer); window.removeEventListener('resize', updateViewportSize); };
    }, [setViewportSize]);

    useEffect(() => {
        const handleGlobalMouseUp = (e: MouseEvent) => {
            const target = e.target;
            if (containerRef.current && target instanceof Node && containerRef.current.contains(target)) {
                return;
            }
            if (dragModeRef.current !== 'NONE') {
                handlers.handleMouseUp(e as any);
            }
        };
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
    }, [dragModeRef, handlers]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'F9') return;
            const target = e.target as HTMLElement | null;
            const isInput = !!target && (
                target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.isContentEditable
            );
            if (isInput) return;
            e.preventDefault();
            setRenderModeOverride(prev => {
                if (prev === 'AUTO') return 'FULL';
                if (prev === 'FULL') return 'CULL';
                return 'AUTO';
            });
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const handleBackClick = useCallback(async () => {
        if (isReturningToProjects) return;
        setIsReturningToProjects(true);
        try {
            await flushPendingPersist();
        } finally {
            setIsReturningToProjects(false);
            onBackToProjects();
        }
    }, [flushPendingPersist, isReturningToProjects, onBackToProjects]);

    const handleCommitProjectName = useCallback(() => {
        const trimmed = editingProjectName.trim();
        setIsEditingProjectName(false);
        if (trimmed && trimmed !== project.name) {
            onRenameProject(project.id, trimmed).catch((err) => {
                console.warn('Failed to rename project', err);
            });
        } else {
            setEditingProjectName(project.name);
        }
    }, [editingProjectName, onRenameProject, project.id, project.name]);

    const handleThemeToggle = useCallback((dark: boolean) => {
        onToggleTheme(dark);
        handlers.toggleTheme(dark);
    }, [handlers, onToggleTheme]);

    const canvasBridgeRef = useRef({
        nodes,
        setNodes,
        connections,
        deletedNodes,
        transform,
        selectedNodeIds,
        isStorageHydrated,
        saveStatus,
        project,
        getInputImages,
        addNode,
        addAudioNodeFromFile,
        updateNodeData,
        deleteNode,
        createConnection,
        createConnections,
        removeConnection,
        handleGenerate,
        flushPendingPersist,
        handleBackClick,
    });
    canvasBridgeRef.current = {
        nodes,
        setNodes,
        connections,
        deletedNodes,
        transform,
        selectedNodeIds,
        isStorageHydrated,
        saveStatus,
        project,
        getInputImages,
        addNode,
        addAudioNodeFromFile,
        updateNodeData,
        deleteNode,
        createConnection,
        createConnections,
        removeConnection,
        handleGenerate,
        flushPendingPersist,
        handleBackClick,
    };

    useEffect(() => {
        canvasBridgeClient.setCanvasReady(project.id, isStorageHydrated);
        canvasBridgeClient.updateMeta({
            view: 'canvas',
            projectId: project.id,
            projectName: project.name,
            nodeCount: nodes.length,
        });
    }, [isStorageHydrated, nodes.length, project.id, project.name]);

    useEffect(() => {
        const waitForStateCommit = () => new Promise<void>((resolve) => window.setTimeout(resolve, 20));
        const validNodeTypes = new Set<string>(Object.values(NodeType));
        const readFileAsDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read local audio file.'));
            reader.readAsDataURL(file);
        });
        const sanitizePatch = async (rawPatch: Record<string, any>): Promise<Partial<NodeData>> => {
            const patch: Partial<NodeData> = {};
            const stringFields = [
                'title', 'prompt', 'model', 'aspectRatio', 'resolution',
                'quality', 'size', 'duration', 'activeToolbarItem', 'color', 'optimizedPrompt',
            ] as const;
            for (const field of stringFields) {
                if (rawPatch[field] !== undefined) {
                    (patch as any)[field] = String(rawPatch[field]);
                }
            }
            const numberFields = ['x', 'y', 'width', 'height', 'count'] as const;
            for (const field of numberFields) {
                if (rawPatch[field] !== undefined && Number.isFinite(Number(rawPatch[field]))) {
                    (patch as any)[field] = Number(rawPatch[field]);
                }
            }
            if (rawPatch.promptOptimize !== undefined) {
                patch.promptOptimize = Boolean(rawPatch.promptOptimize);
            }
            const rawImage = rawPatch.imageDataUrl || rawPatch.imageUrl;
            if (typeof rawImage === 'string' && rawImage.trim()) {
                const trimmed = rawImage.trim();
                const displaySrc = await createDisplayImageSrc(trimmed);
                patch.imageSrc = displaySrc;
                patch.originalImageSrc = trimmed;
                patch.outputArtifacts = [displaySrc];
                patch.outputOriginalArtifacts = [trimmed];
            }
            return patch;
        };

        const unregister = canvasBridgeClient.registerCanvasHandlers({
            'canvas.get_state': () => {
                const s = canvasBridgeRef.current;
                return {
                    view: 'canvas',
                    project: s.project,
                    isStorageHydrated: s.isStorageHydrated,
                    saveStatus: s.saveStatus,
                    transform: s.transform,
                    nodeCount: s.nodes.length,
                    connectionCount: s.connections.length,
                    selectedNodeIds: Array.from(s.selectedNodeIds),
                    activeBackgroundTasks: backgroundTaskManager.getActiveTasksSnapshot(),
                };
            },
            'canvas.get_graph': (params) => {
                const s = canvasBridgeRef.current;
                const includeMediaData = Boolean(params.includeMediaData);
                return {
                    project: s.project,
                    transform: s.transform,
                    nodes: s.nodes.map((node) => serializeNodeForBridge(node, includeMediaData)),
                    connections: s.connections,
                    selectedNodeIds: Array.from(s.selectedNodeIds),
                };
            },
            'canvas.flush_save': async () => {
                await canvasBridgeRef.current.flushPendingPersist();
                return { ok: true };
            },
            'project.close': async () => {
                await canvasBridgeRef.current.handleBackClick();
                return { ok: true, view: 'launcher' };
            },
            'node.list': (params) => {
                const s = canvasBridgeRef.current;
                const typeFilter = typeof params.type === 'string' ? params.type.trim() : '';
                const includeMediaData = Boolean(params.includeMediaData);
                const filtered = typeFilter ? s.nodes.filter((n) => n.type === typeFilter) : s.nodes;
                return {
                    nodes: filtered.map((node) => serializeNodeForBridge(node, includeMediaData)),
                };
            },
            'node.get': (params) => {
                const s = canvasBridgeRef.current;
                const nodeId = String(params.nodeId || '').trim();
                if (!nodeId) throw new Error('nodeId is required.');
                const node = s.nodes.find((n) => n.id === nodeId);
                if (!node) throw new Error(`Node not found: ${nodeId}`);
                const includeMediaData = Boolean(params.includeMediaData);
                const inputs = s.getInputImages(nodeId).map((input) => ({
                    ...input,
                    audioFile: undefined,
                    src: summarizeMediaValue(input.src, includeMediaData),
                }));
                return {
                    node: serializeNodeForBridge(node, includeMediaData),
                    incomingConnections: s.connections.filter((c) => c.targetId === nodeId),
                    outgoingConnections: s.connections.filter((c) => c.sourceId === nodeId),
                    inputs,
                };
            },
            'node.add': async (params) => {
                const s = canvasBridgeRef.current;
                const type = String(params.type || '').trim() as NodeType;
                if (!validNodeTypes.has(type)) {
                    throw new Error(`Invalid node type: ${String(params.type || '')}. Expected one of: ${Array.from(validNodeTypes).join(', ')}`);
                }
                const x = params.x !== undefined && Number.isFinite(Number(params.x)) ? Number(params.x) : undefined;
                const y = params.y !== undefined && Number.isFinite(Number(params.y)) ? Number(params.y) : undefined;
                const allowOverlap = Boolean(params.allowOverlap);

                if (type === NodeType.AUDIO && typeof params.audioDataUrl === 'string' && params.audioDataUrl.trim()) {
                    const fileName = String(params.audioFileName || 'audio.mp3');
                    const file = dataUrlToFile(
                        params.audioDataUrl.trim(),
                        fileName,
                        typeof params.audioMimeType === 'string' ? params.audioMimeType : undefined,
                    );
                    const createdAudio = await s.addAudioNodeFromFile(file, x, y, { allowOverlap });
                    if (!createdAudio) {
                        throw new Error(`Unsupported audio format for file "${fileName}".`);
                    }
                    if (typeof params.title === 'string' && params.title.trim()) {
                        s.updateNodeData(createdAudio.id, { title: params.title.trim() });
                    }
                    await waitForStateCommit();
                    const latest = canvasBridgeRef.current.nodes.find((n) => n.id === createdAudio.id) || createdAudio;
                    return {
                        node: serializeNodeForBridge(latest, false),
                        positionAdjusted: (x !== undefined && latest.x !== Math.round(x)) || (y !== undefined && latest.y !== Math.round(y)),
                    };
                }

                const dataOverride = await sanitizePatch(params);
                const created = s.addNode(type, x, y, dataOverride, { allowOverlap });

                const extraFields: Partial<NodeData> = {};
                if (dataOverride.count !== undefined && dataOverride.count !== created.count) {
                    extraFields.count = dataOverride.count;
                }
                if (dataOverride.promptOptimize !== undefined) {
                    extraFields.promptOptimize = dataOverride.promptOptimize;
                }
                if (dataOverride.activeToolbarItem !== undefined) {
                    extraFields.activeToolbarItem = dataOverride.activeToolbarItem;
                }
                if (dataOverride.color !== undefined) {
                    extraFields.color = dataOverride.color;
                }
                if (dataOverride.optimizedPrompt !== undefined) {
                    extraFields.optimizedPrompt = dataOverride.optimizedPrompt;
                }
                if (Object.keys(extraFields).length > 0) {
                    s.updateNodeData(created.id, extraFields);
                }

                await waitForStateCommit();
                const latest = canvasBridgeRef.current.nodes.find((n) => n.id === created.id) || { ...created, ...extraFields };
                return {
                    node: serializeNodeForBridge(latest, false),
                    positionAdjusted: (x !== undefined && latest.x !== Math.round(x)) || (y !== undefined && latest.y !== Math.round(y)),
                };
            },
            'canvas.auto_layout': async (params) => {
                const s = canvasBridgeRef.current;
                const direction = String(params.direction || 'LR').toUpperCase() === 'TB' ? 'TB' : 'LR';
                const nodeIds = Array.isArray(params.nodeIds)
                    ? params.nodeIds.map((id: any) => String(id || '').trim()).filter(Boolean)
                    : undefined;
                const gapX = params.gapX !== undefined && Number.isFinite(Number(params.gapX)) ? Number(params.gapX) : undefined;
                const gapY = params.gapY !== undefined && Number.isFinite(Number(params.gapY)) ? Number(params.gapY) : undefined;
                const startX = params.startX !== undefined && Number.isFinite(Number(params.startX)) ? Number(params.startX) : undefined;
                const startY = params.startY !== undefined && Number.isFinite(Number(params.startY)) ? Number(params.startY) : undefined;

                const layout = computeAutoLayout(s.nodes, s.connections, {
                    nodeIds,
                    direction,
                    gapX,
                    gapY,
                    startX,
                    startY,
                });

                if (layout.movedCount > 0 || layout.updatedGroupsCount > 0) {
                    s.setNodes((prev) =>
                        prev.map((node) => {
                            const nextPos = layout.positions.get(node.id);
                            if (nextPos) {
                                return { ...node, x: nextPos.x, y: nextPos.y };
                            }
                            const nextGroup = layout.groupUpdates.get(node.id);
                            if (nextGroup) {
                                return { ...node, ...nextGroup };
                            }
                            return node;
                        }),
                    );
                    await waitForStateCommit();
                }

                const movedNodes = canvasBridgeRef.current.nodes
                    .filter((node) => layout.positions.has(node.id))
                    .map((node) => ({
                        id: node.id,
                        title: node.title,
                        type: node.type,
                        x: node.x,
                        y: node.y,
                    }));

                return {
                    movedCount: layout.movedCount,
                    updatedGroupsCount: layout.updatedGroupsCount,
                    layers: layout.layers,
                    direction,
                    nodes: movedNodes,
                };
            },
            'node.update': async (params) => {
                const s = canvasBridgeRef.current;
                const nodeId = String(params.nodeId || '').trim();
                if (!nodeId) throw new Error('nodeId is required.');
                const existing = s.nodes.find((n) => n.id === nodeId);
                if (!existing) throw new Error(`Node not found: ${nodeId}`);
                const rawPatch = params.patch && typeof params.patch === 'object' ? params.patch : {};
                const patch = await sanitizePatch(rawPatch);
                if (Object.keys(patch).length === 0) {
                    throw new Error('No valid fields provided in patch.');
                }
                s.updateNodeData(nodeId, patch);
                await waitForStateCommit();
                const latest = canvasBridgeRef.current.nodes.find((n) => n.id === nodeId) || { ...existing, ...patch };
                return { node: serializeNodeForBridge(latest, false) };
            },
            'node.delete': async (params) => {
                const s = canvasBridgeRef.current;
                const nodeId = String(params.nodeId || '').trim();
                if (!nodeId) throw new Error('nodeId is required.');
                const existing = s.nodes.find((n) => n.id === nodeId);
                if (!existing) throw new Error(`Node not found: ${nodeId}`);
                s.deleteNode(nodeId);
                await waitForStateCommit();
                return { deleted: true, nodeId };
            },
            'node.connect': async (params) => {
                const s = canvasBridgeRef.current;
                const targetId = String(params.targetId || '').trim();
                if (!targetId) throw new Error('targetId is required.');
                const target = s.nodes.find((n) => n.id === targetId);
                if (!target) throw new Error(`Target node not found: ${targetId}`);

                const rawSources: string[] = Array.isArray(params.sourceIds)
                    ? params.sourceIds.map((id: any) => String(id || '').trim()).filter(Boolean)
                    : (params.sourceId ? [String(params.sourceId).trim()] : []);
                if (rawSources.length === 0) {
                    throw new Error('sourceId or sourceIds is required.');
                }

                for (const sourceId of rawSources) {
                    const source = s.nodes.find((n) => n.id === sourceId);
                    if (!source) throw new Error(`Source node not found: ${sourceId}`);
                    if (!canConnectNodes(source, target)) {
                        throw new Error(`Cannot connect ${source.type} (${sourceId}) to ${target.type} (${targetId}).`);
                    }
                }

                if (rawSources.length === 1) {
                    s.createConnection(rawSources[0], targetId);
                } else {
                    s.createConnections(rawSources, targetId);
                }
                await waitForStateCommit();
                return { targetId, sourceIds: rawSources, connected: true };
            },
            'node.disconnect': async (params) => {
                const s = canvasBridgeRef.current;
                const connectionId = typeof params.connectionId === 'string' ? params.connectionId.trim() : '';
                const sourceId = typeof params.sourceId === 'string' ? params.sourceId.trim() : '';
                const targetId = typeof params.targetId === 'string' ? params.targetId.trim() : '';

                const matches = s.connections.filter((conn) => {
                    if (connectionId) return conn.id === connectionId;
                    if (sourceId && targetId) return conn.sourceId === sourceId && conn.targetId === targetId;
                    if (sourceId) return conn.sourceId === sourceId;
                    if (targetId) return conn.targetId === targetId;
                    return false;
                });

                if (matches.length === 0) {
                    throw new Error('No matching connection found.');
                }

                for (const conn of matches) {
                    s.removeConnection(conn.id);
                }
                await waitForStateCommit();
                return { removedIds: matches.map((c) => c.id) };
            },
            'node.run': async (params) => {
                const s = canvasBridgeRef.current;
                const nodeId = String(params.nodeId || '').trim();
                if (!nodeId) throw new Error('nodeId is required.');
                const node = s.nodes.find((n) => n.id === nodeId);
                if (!node) throw new Error(`Node not found: ${nodeId}`);
                if (
                    node.type !== NodeType.TEXT_TO_IMAGE &&
                    node.type !== NodeType.TEXT_TO_VIDEO &&
                    node.type !== NodeType.CREATIVE_DESC
                ) {
                    throw new Error(`Node type ${node.type} cannot be executed.`);
                }

                const rawOverrides = params.overrides && typeof params.overrides === 'object' ? params.overrides : undefined;
                const overrides = rawOverrides ? await sanitizePatch(rawOverrides) : undefined;
                const wait = params.wait !== false;

                if (!wait) {
                    void s.handleGenerate(nodeId, overrides, { silent: true, throwOnError: false });
                    return { nodeId, status: 'started' };
                }

                const genResult = await s.handleGenerate(nodeId, overrides, { silent: true, throwOnError: true });
                const rawResults = genResult?.results || [];
                return {
                    nodeId,
                    status: 'completed',
                    results: rawResults.map((item) => summarizeMediaValue(item, false)),
                    artifactUrls: rawResults.filter((item) => /^https?:\/\//i.test(item)),
                    ...(genResult?.optimizedPrompt !== undefined ? { optimizedPrompt: genResult.optimizedPrompt } : {}),
                };
            },
            'node.get_media': async (params) => {
                const s = canvasBridgeRef.current;
                const nodeId = String(params.nodeId || '').trim();
                if (!nodeId) throw new Error('nodeId is required.');
                const node = s.nodes.find((n) => n.id === nodeId);
                if (!node) throw new Error(`Node not found: ${nodeId}`);

                const artifactIndex = params.artifactIndex !== undefined ? Number(params.artifactIndex) : 0;

                if (node.type === NodeType.AUDIO) {
                    if (node.audioSrc) {
                        return { nodeId, kind: 'audio', src: node.audioSrc, fileName: node.audioFileName };
                    }
                    if (node.audioFile instanceof File) {
                        const dataUrl = await readFileAsDataUrl(node.audioFile);
                        return { nodeId, kind: 'audio', src: dataUrl, fileName: node.audioFile.name };
                    }
                    throw new Error(`Audio node ${nodeId} has no audio content.`);
                }

                if (node.type === NodeType.TEXT_TO_VIDEO || node.videoSrc) {
                    const artifacts = node.outputArtifacts || [];
                    const selected = Number.isInteger(artifactIndex) && artifactIndex >= 0 && artifacts[artifactIndex]
                        ? artifacts[artifactIndex]
                        : node.videoSrc;
                    if (!selected) throw new Error(`Video node ${nodeId} has no video output.`);
                    return { nodeId, kind: 'video', src: selected };
                }

                const originalArtifacts = node.outputOriginalArtifacts || node.outputArtifacts || [];
                const selected = Number.isInteger(artifactIndex) && artifactIndex >= 0 && originalArtifacts[artifactIndex]
                    ? originalArtifacts[artifactIndex]
                    : (node.originalImageSrc || node.imageSrc);
                if (!selected) throw new Error(`Node ${nodeId} has no media content.`);
                return { nodeId, kind: 'image', src: selected };
            },
            'workflow.export': () => {
                const s = canvasBridgeRef.current;
                const mediaData = createWorkflowMediaSerializer(s.nodes, s.deletedNodes);
                return {
                    nodes: mediaData.nodes,
                    connections: s.connections,
                    transform: s.transform,
                    deletedNodes: mediaData.deletedNodes,
                    media: mediaData.media,
                    version: '1.2',
                };
            },
        });

        return () => {
            unregister();
        };
    }, []);

    // ========== Render ==========
    return (
        <div className="w-full h-screen overflow-hidden overscroll-none touch-none flex relative font-sans text-gray-800">
            <ThemeSwitcher isDark={isDark} onToggle={handleThemeToggle} />

            {/* Top-left floating Project Header Pill */}
            <div
                className={`fixed top-5 left-5 z-[180] flex items-center gap-2 px-2.5 py-1.5 rounded-2xl border backdrop-blur-md shadow-xl transition-colors ${
                    isDark
                        ? 'bg-[#1A1D21]/90 border-zinc-700/60 text-zinc-100'
                        : 'bg-white/95 border-gray-200 text-gray-800'
                }`}
            >
                <button
                    type="button"
                    disabled={isReturningToProjects}
                    onClick={handleBackClick}
                    className={`h-7 px-2.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        isDark
                            ? 'hover:bg-zinc-800 text-zinc-300 hover:text-white'
                            : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'
                    }`}
                    title="保存并返回项目管理"
                >
                    {isReturningToProjects ? (
                        <Icons.Loader2 size={13} className="animate-spin text-lime-500" />
                    ) : (
                        <Icons.ArrowLeft size={13} />
                    )}
                    <span>项目</span>
                </button>

                <div className={`w-px h-4 ${isDark ? 'bg-zinc-700/80' : 'bg-gray-200'}`} />

                {isEditingProjectName ? (
                    <input
                        ref={projectNameInputRef}
                        type="text"
                        value={editingProjectName}
                        onChange={(e) => setEditingProjectName(e.target.value)}
                        onBlur={handleCommitProjectName}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                handleCommitProjectName();
                            } else if (e.key === 'Escape') {
                                setEditingProjectName(project.name);
                                setIsEditingProjectName(false);
                            }
                        }}
                        maxLength={80}
                        className={`h-7 px-2 rounded-lg text-xs font-semibold outline-none border w-40 sm:w-52 ${
                            isDark
                                ? 'bg-zinc-900 border-lime-500/70 text-zinc-100'
                                : 'bg-gray-50 border-lime-500 text-gray-900'
                        }`}
                    />
                ) : (
                    <button
                        type="button"
                        onClick={() => setIsEditingProjectName(true)}
                        className={`h-7 px-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 max-w-[160px] sm:max-w-[220px] group transition-colors ${
                            isDark ? 'hover:bg-zinc-800/80' : 'hover:bg-gray-100'
                        }`}
                        title="点击重命名项目"
                    >
                        <span className="truncate">{project.name}</span>
                        <Icons.Pencil size={11} className="opacity-0 group-hover:opacity-70 shrink-0 transition-opacity" />
                    </button>
                )}

                <div
                    className={`hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        saveStatus === 'saving'
                            ? isDark
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-amber-50 text-amber-700'
                            : isDark
                                ? 'bg-zinc-800/80 text-zinc-400'
                                : 'bg-gray-100 text-gray-500'
                    }`}
                >
                    <span
                        className={`w-1.5 h-1.5 rounded-full ${
                            saveStatus === 'saving' ? 'bg-amber-400 animate-pulse' : 'bg-lime-500'
                        }`}
                    />
                    <span>{saveStatus === 'saving' ? '保存中' : '已保存'}</span>
                </div>

                {activeTasks.length > 0 && (
                    <div
                        className={`hidden md:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium border ${
                            isDark
                                ? 'bg-lime-500/10 border-lime-500/30 text-lime-300'
                                : 'bg-lime-50 border-lime-200 text-lime-700'
                        }`}
                        title={activeTasks
                            .map((t) => `${t.model || t.kind}${t.taskId ? ` (${t.taskId})` : ''}${t.resumed ? ' [已恢复]' : ''}`)
                            .join('\n')}
                    >
                        <Icons.Loader2 size={11} className="animate-spin shrink-0" />
                        <span>{activeTasks.length} 任务轮询中</span>
                    </div>
                )}
            </div>

            <Sidebar
                onAddNode={handleSidebarAddNode}
                onSaveWorkflow={handleSidebarSaveWorkflow}
                onLoadWorkflow={handleSidebarLoadWorkflow}
                onNewWorkflow={handleSidebarNewWorkflow}
                onBackToProjects={handleBackClick}
                onImportAsset={handleSidebarImportAsset}
                onOpenSettings={handleSidebarOpenSettings}
                onUpdateCanvasBg={setCanvasBg}
                desktopPlatform={desktopPlatform}
                onToggleDesktopPlatform={handleSidebarToggleDesktop}
                nodes={sidebarNodes}
                onPreviewMedia={handleSidebarPreviewMedia}
                isDark={isDark}
            />

            {!isStorageHydrated && (
                <div
                    className={`fixed inset-0 z-[160] flex items-center justify-center backdrop-blur-sm ${
                        isDark ? 'bg-[#0B0C0E]/80 text-zinc-200' : 'bg-[#F5F7FA]/85 text-gray-700'
                    }`}
                >
                    <div
                        className={`px-5 py-3.5 rounded-2xl border shadow-xl flex items-center gap-3 text-xs font-medium ${
                            isDark ? 'bg-[#1A1D21] border-zinc-800' : 'bg-white border-gray-200'
                        }`}
                    >
                        <Icons.Loader2 size={16} className="animate-spin text-lime-500" />
                        <span>正在加载项目「{project.name}」...</span>
                    </div>
                </div>
            )}

            <input type="file" ref={workflowInputRef} hidden accept=".aistudio-flow,.json" onChange={handlers.handleLoadWorkflow} />
            <input type="file" ref={assetInputRef} hidden accept="image/*,video/*,audio/*" multiple onChange={handlers.handleImportAsset} />
            <input type="file" ref={replaceImageRef} hidden accept="image/*" onChange={handlers.handleReplaceImage} />

            <ErrorBoundary
                label="Canvas"
                fallback={(error, reset) => (
                    <div className={`flex-1 flex items-center justify-center p-8 ${isDark ? 'bg-[#0B0C0E]' : 'bg-gray-50'}`}>
                        <div className={`max-w-md w-full rounded-2xl border p-6 shadow-xl ${isDark ? 'bg-[#1A1D21] border-zinc-700 text-gray-200' : 'bg-white border-gray-200 text-gray-800'}`}>
                            <h2 className="text-lg font-semibold mb-1">画布渲染出错</h2>
                            <p className="text-sm opacity-70 mb-3">画布遇到意外错误。你的工作已自动保存，可尝试恢复或刷新页面。</p>
                            <pre className={`text-xs rounded-lg p-3 mb-4 overflow-auto max-h-32 whitespace-pre-wrap break-words ${isDark ? 'bg-black/40 text-red-300' : 'bg-red-50 text-red-600'}`}>{error.message}</pre>
                            <div className="flex gap-2">
                                <button onClick={reset} className="px-4 py-2 rounded-lg text-sm font-medium transition-colors bg-lime-600 hover:bg-lime-500 text-white">重试</button>
                                <button onClick={() => window.location.reload()} className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${isDark ? 'border-zinc-700 hover:bg-zinc-800 text-gray-300' : 'border-gray-300 hover:bg-gray-100 text-gray-700'}`}>刷新页面</button>
                            </div>
                        </div>
                    </div>
                )}
            >
            <CanvasArea
                containerRef={containerRef}
                connectionStartRef={connectionStartRef}
                trySelectConnectionRef={trySelectConnectionRef}
                nodes={nodes}
                visibleNodes={renderedNodes}
                visibleConnections={renderedConnections}
                nodeById={nodeById}
                transform={transform}
                canvasBg={canvasBg}
                selectedNodeIds={selectedNodeIds}
                selectedConnectionId={selectedConnectionId}
                selectionBox={selectionBox}
                dragMode={dragMode}
                bulkConnectSourceIds={bulkConnectSourceIds}
                draggingNodeIds={draggingNodeIds}
                tempConnection={tempConnection}
                alignmentGuides={handlers.alignmentGuides}
                suggestedNodes={suggestedNodes}
                showMinimap={showMinimap}
                showColorPicker={showColorPicker}
                nextGroupColor={nextGroupColor}
                viewportSize={viewportSize}
                isDark={isDark}
                getInputImages={getInputImages}
                updateNodeData={updateNodeData}
                handleGenerate={handleGenerate}
                handleCrop={handleCrop}
                handleMaximize={handleMaximize}
                handleDownload={handleDownload}
                handleToolbarAction={handleCanvasToolbarAction}
                handleUpload={triggerReplaceImage}
                deleteNode={deleteNode}
                setPreviewMedia={setPreviewMedia}
                setSelectedConnectionId={setSelectedConnectionId}
                setShowColorPicker={setShowColorPicker}
                handleGroupSelection={handleGroupSelection}
                handleUngroup={handleUngroup}
                handleGroupColorChange={handleGroupColorChange}
                setBulkConnectSourceIds={setBulkConnectSourceIds}
                getSelectionCenter={getSelectionCenter}
                handleMouseDownCapture={handlers.handleMouseDownCapture}
                handleMouseDown={handlers.handleMouseDown}
                handleMouseMove={handlers.handleMouseMove}
                handleMouseUp={handlers.handleMouseUp}
                handleWheel={handlers.handleWheel}
                handleCanvasContextMenu={handlers.handleCanvasContextMenu}
                handleCanvasDoubleClick={handlers.handleCanvasDoubleClick}
                handleDragOver={handlers.handleDragOver}
                handleDrop={handlers.handleDrop}
                handleTouchStart={handlers.handleTouchStart}
                handleTouchMove={handlers.handleTouchMove}
                handleTouchEnd={handlers.handleTouchEnd}
                handleNodeMouseDown={handlers.handleNodeMouseDown}
                handleNodeTouchStart={handlers.handleNodeTouchStart}
                handleNodeTouchEnd={handlers.handleNodeTouchEnd}
                handleNodeClick={handlers.handleNodeClick}
                handleNodeContextMenu={handlers.handleNodeContextMenu}
                handleResizeStart={handlers.handleResizeStart}
                handleConnectStart={handlers.handleConnectStart}
                handleConnectTouchStart={handlers.handleConnectTouchStart}
                handlePortMouseUp={handlers.handlePortMouseUp}
                handleResetZoom={handlers.handleResetZoom}
                handleZoom={handlers.handleZoom}
                removeConnection={removeConnection}
                onOpenAssetPicker={setAssetPickerTargetNodeId}
                setShowMinimap={canvasState.setShowMinimap}
                handleNavigate={handlers.handleNavigate}
            />
            </ErrorBoundary>

            {/* Overlays */}
            {contextMenu && (
                <ContextMenu
                    contextMenu={contextMenu}
                    isDark={isDark}
                    onClose={() => setContextMenu(null)}
                    onCopy={performCopy}
                    onPaste={performPaste}
                    onDelete={deleteNode}
                    onUngroup={handleUngroup}
                    onReplaceImage={triggerReplaceImage}
                    onCopyImageData={copyImageToClipboard}
                    onAddNode={addNode}
                    onUploadMedia={handleContextUploadMedia}
                    onAutoLayout={handleContextAutoLayout}
                    hasCopiedData={!!internalClipboard}
                />
            )}

            {quickAddMenu && (
                <QuickAddMenu
                    quickAddMenu={quickAddMenu}
                    isDark={isDark}
                    onAddNode={handlers.handleQuickAddNode}
                    sourceType={nodeById.get(quickAddMenu.sourceId)?.type}
                />
            )}

            {showNewWorkflowDialog && (
                <NewWorkflowDialog
                    isDark={isDark}
                    onClose={() => setShowNewWorkflowDialog(false)}
                    onConfirmNew={handlers.handleConfirmNew}
                />
            )}

            {previewMedia && (
                <PreviewModal
                    previewMedia={previewMedia}
                    onClose={() => setPreviewMedia(null)}
                />
            )}

            {cropTarget && (
                <ImageCropModal
                    source={cropTarget.source}
                    fallbackSource={cropTarget.fallbackSource}
                    isDark={isDark}
                    onCancel={() => setCropTarget(null)}
                    onConfirm={handleCropComplete}
                />
            )}

            {videoToolTarget && (
                <VideoToolsModal
                    source={videoToolTarget.source}
                    title={videoToolTarget.title}
                    initialMode={videoToolTarget.mode}
                    isDark={isDark}
                    onCancel={() => setVideoToolTarget(null)}
                    onConfirmFrame={handleVideoFrameCaptured}
                    onConfirmClips={handleVideoClipsExported}
                />
            )}

            <CanvasAssetPickerModal
                isOpen={!!assetPickerTargetNodeId}
                targetNode={assetPickerTargetNodeId ? (nodeById.get(assetPickerTargetNodeId) || null) : null}
                nodes={nodes}
                connections={connections}
                isDark={isDark}
                onClose={() => setAssetPickerTargetNodeId(null)}
                onConnect={createConnection}
                onDisconnect={removeConnection}
                onPreview={(media) => setPreviewMedia(media)}
            />
        </div>
    );
};

export default App;
