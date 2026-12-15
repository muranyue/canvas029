import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ProjectMeta } from '../types';
import { Icons } from './Icons';
import { LocalBridgeDocsModal } from './LocalBridgeDocsModal';
import { listProjectCanvasMedia, ProjectCoverCandidate } from '../services/projectStorage';

interface ProjectLauncherProps {
    projects: ProjectMeta[];
    isReady: boolean;
    lastOpenedProjectId: string | null;
    activeTaskCountsByProject?: Record<string, number>;
    isDark: boolean;
    onToggleTheme: (dark: boolean) => void;
    onOpenProject: (projectId: string) => void;
    onCreateProject: (name: string, description?: string) => Promise<void>;
    onUpdateProject: (id: string, patch: { name?: string; description?: string; pinned?: boolean }) => Promise<void>;
    onDuplicateProject: (id: string) => Promise<void>;
    onDeleteProject: (id: string) => Promise<void>;
    onImportWorkflowFile: (file: File) => Promise<void>;
    onExportProject: (project: ProjectMeta) => Promise<boolean>;
    onSetProjectCover: (id: string, input: { type: 'image' | 'video'; src?: string; file?: File }) => Promise<void>;
    onResetProjectCover: (id: string) => Promise<void>;
    onOpenSettings: () => void;
}

type SortKey = 'updatedAt' | 'createdAt' | 'name';
type FilterMode = 'ALL' | 'PINNED';
type ViewMode = 'GRID' | 'LIST';

const FOX_SCENE_VIDEO =
    'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261107_145142_a39216fc-13cf-4ce3-baf8-d9bdbfd5f955.mp4';
const FOX_STORY_STILL =
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261107_005547_a3e2027b-0bcb-455d-bef4-6c0c6d722cb1.png&w=1600&q=85';

const formatRelativeTime = (timestamp: number): string => {
    if (!timestamp) return '未知时间';
    const now = Date.now();
    const diff = now - timestamp;
    if (diff < 60_000) return '刚刚';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;

    const date = new Date(timestamp);
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const startOfYesterday = startOfToday - 86_400_000;
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');

    if (timestamp >= startOfToday) return `今天 ${hh}:${mm}`;
    if (timestamp >= startOfYesterday) return `昨天 ${hh}:${mm}`;

    const yyyy = date.getFullYear();
    const mon = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${yyyy}/${mon}/${day}`;
};

const DarkBlueprintCover: React.FC<{ nodeCount: number }> = ({ nodeCount }) => (
    <div className="w-full h-full relative overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#121419] via-[#151820] to-[#0d0f13]">
        <svg className="absolute inset-0 w-full h-full opacity-20 pointer-events-none" aria-hidden="true">
            <defs>
                <pattern id="fox-dark-blueprint" width="28" height="28" patternUnits="userSpaceOnUse">
                    <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#52525b" strokeWidth="0.6" />
                </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#fox-dark-blueprint)" />
        </svg>

        <svg viewBox="0 0 240 140" className="w-4/5 h-4/5 relative z-10 opacity-90" fill="none" aria-hidden="true">
            <path
                d="M72 48 C 106 48, 108 92, 146 92"
                stroke="#ff5a1f"
                strokeOpacity="0.72"
                strokeWidth="1.8"
                strokeDasharray="4 4"
            />
            <path
                d="M72 92 C 106 92, 110 50, 146 50"
                stroke="#71717a"
                strokeOpacity="0.65"
                strokeWidth="1.4"
            />
            <rect
                x="18"
                y="32"
                width="54"
                height="32"
                rx="8"
                fill="rgba(24, 27, 34, 0.9)"
                stroke="rgba(255,255,255,0.16)"
            />
            <rect
                x="18"
                y="76"
                width="54"
                height="32"
                rx="8"
                fill="rgba(24, 27, 34, 0.9)"
                stroke="rgba(255,255,255,0.16)"
            />
            <rect
                x="146"
                y="34"
                width="74"
                height="74"
                rx="12"
                fill="rgba(24, 27, 34, 0.92)"
                stroke="#ff5a1f"
                strokeOpacity="0.5"
            />
            <circle cx="72" cy="48" r="3" fill="#ff5a1f" />
            <circle cx="146" cy="92" r="3" fill="#ff5a1f" />
        </svg>

        <div className="absolute bottom-3 right-3 text-[10px] font-medium px-2.5 py-0.5 rounded-full border border-white/10 bg-black/55 text-zinc-300 backdrop-blur-md">
            {nodeCount > 0 ? `${nodeCount} 个节点` : '空白画布'}
        </div>
    </div>
);

export const ProjectLauncher: React.FC<ProjectLauncherProps> = ({
    projects,
    isReady,
    lastOpenedProjectId,
    activeTaskCountsByProject,
    isDark,
    onToggleTheme,
    onOpenProject,
    onCreateProject,
    onUpdateProject,
    onDuplicateProject,
    onDeleteProject,
    onImportWorkflowFile,
    onExportProject,
    onSetProjectCover,
    onResetProjectCover,
    onOpenSettings,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
    const [sortKey, setSortKey] = useState<SortKey>('updatedAt');
    const [viewMode, setViewMode] = useState<ViewMode>('GRID');
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);

    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [indexMenuOpen, setIndexMenuOpen] = useState(false);
    const [spacePressedVisual, setSpacePressedVisual] = useState(false);
    const [videoFailed, setVideoFailed] = useState(false);

    const [modalState, setModalState] = useState<
        | { mode: 'create' }
        | { mode: 'edit'; project: ProjectMeta }
        | null
    >(null);
    const [formName, setFormName] = useState('');
    const [formDesc, setFormDesc] = useState('');
    const [isSubmittingForm, setIsSubmittingForm] = useState(false);

    const [deleteTarget, setDeleteTarget] = useState<ProjectMeta | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isBridgeDocsOpen, setIsBridgeDocsOpen] = useState(false);

    const [coverModalProject, setCoverModalProject] = useState<ProjectMeta | null>(null);
    const [coverTab, setCoverTab] = useState<'CANVAS' | 'LOCAL'>('CANVAS');
    const [coverCandidates, setCoverCandidates] = useState<ProjectCoverCandidate[]>([]);
    const [isLoadingCoverCandidates, setIsLoadingCoverCandidates] = useState(false);
    const [coverMediaFilter, setCoverMediaFilter] = useState<'ALL' | 'IMAGE' | 'VIDEO'>('ALL');
    const [selectedCanvasCandidate, setSelectedCanvasCandidate] = useState<ProjectCoverCandidate | null>(null);
    const [selectedLocalFile, setSelectedLocalFile] = useState<File | null>(null);
    const [selectedLocalPreviewUrl, setSelectedLocalPreviewUrl] = useState<string | null>(null);
    const [isDraggingCoverFile, setIsDraggingCoverFile] = useState(false);
    const [isSavingCover, setIsSavingCover] = useState(false);

    const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

    const sheetScrollRef = useRef<HTMLDivElement>(null);
    const wheelCooldownRef = useRef(0);
    const importInputRef = useRef<HTMLInputElement>(null);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const coverFileInputRef = useRef<HTMLInputElement>(null);
    const coverRequestIdRef = useRef(0);

    const showToast = (type: 'success' | 'error', message: string) => {
        setToast({ type, message });
    };

    useEffect(() => {
        if (!toast) return;
        const timer = window.setTimeout(() => setToast(null), 3200);
        return () => window.clearTimeout(timer);
    }, [toast]);

    useEffect(() => {
        if (!openMenuId) return;
        const handleOutside = () => setOpenMenuId(null);
        window.addEventListener('click', handleOutside);
        return () => window.removeEventListener('click', handleOutside);
    }, [openMenuId]);

    useEffect(() => {
        if (modalState) {
            const timer = window.setTimeout(() => {
                nameInputRef.current?.focus();
                nameInputRef.current?.select();
            }, 20);
            return () => window.clearTimeout(timer);
        }
    }, [modalState]);

    useEffect(() => {
        if (!selectedLocalPreviewUrl) return;
        return () => {
            URL.revokeObjectURL(selectedLocalPreviewUrl);
        };
    }, [selectedLocalPreviewUrl]);

    // Global Space / Escape keyboard shortcuts for NOVUBAR & overlays
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (openMenuId) {
                    setOpenMenuId(null);
                    return;
                }
                if (coverModalProject && !isSavingCover) {
                    coverRequestIdRef.current += 1;
                    setCoverModalProject(null);
                    setSelectedCanvasCandidate(null);
                    setSelectedLocalFile(null);
                    setSelectedLocalPreviewUrl(null);
                    setIsDraggingCoverFile(false);
                    return;
                }
                if (modalState && !isSubmittingForm) {
                    setModalState(null);
                    return;
                }
                if (deleteTarget && !isDeleting) {
                    setDeleteTarget(null);
                    return;
                }
                if (isBridgeDocsOpen) {
                    setIsBridgeDocsOpen(false);
                    return;
                }
                if (indexMenuOpen) {
                    setIndexMenuOpen(false);
                    return;
                }
                if (isSheetOpen) {
                    setIsSheetOpen(false);
                }
                return;
            }

            if (e.code === 'Space' && !e.repeat) {
                const target = e.target as HTMLElement | null;
                const isEditable =
                    !!target &&
                    (target.tagName === 'INPUT' ||
                        target.tagName === 'TEXTAREA' ||
                        target.tagName === 'SELECT' ||
                        target.isContentEditable);
                if (isEditable || modalState || coverModalProject || deleteTarget || isBridgeDocsOpen || indexMenuOpen) return;

                e.preventDefault();
                setSpacePressedVisual(true);
                window.setTimeout(() => setSpacePressedVisual(false), 180);
                setIsSheetOpen((prev) => !prev);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [openMenuId, modalState, coverModalProject, deleteTarget, isBridgeDocsOpen, indexMenuOpen, isSheetOpen, isSubmittingForm, isDeleting, isSavingCover]);

    const openWorkspaceSheet = (mode?: FilterMode) => {
        if (mode) setFilterMode(mode);
        setIndexMenuOpen(false);
        setIsSheetOpen(true);
    };

    const triggerNovubarToggle = () => {
        setSpacePressedVisual(true);
        window.setTimeout(() => setSpacePressedVisual(false), 160);
        setIsSheetOpen((prev) => !prev);
    };

    const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
        if (modalState || coverModalProject || deleteTarget || isBridgeDocsOpen || indexMenuOpen || isSheetOpen) return;
        const now = Date.now();
        if (now - wheelCooldownRef.current < 420) return;
        if (e.deltaY > 28) {
            wheelCooldownRef.current = now;
            setIsSheetOpen(true);
        }
    };

    const handleSheetWheel = (e: React.WheelEvent<HTMLDivElement>) => {
        if (!isSheetOpen || modalState || coverModalProject || deleteTarget || isBridgeDocsOpen || indexMenuOpen) return;
        const el = sheetScrollRef.current;
        if (!el) return;
        const now = Date.now();
        if (now - wheelCooldownRef.current < 420) return;
        if (el.scrollTop <= 2 && e.deltaY < -52) {
            wheelCooldownRef.current = now;
            setIsSheetOpen(false);
        }
    };

    const openCreateModal = () => {
        setIndexMenuOpen(false);
        setFormName(`未命名项目 ${projects.length + 1}`);
        setFormDesc('');
        setModalState({ mode: 'create' });
    };

    const openEditModal = (project: ProjectMeta) => {
        setFormName(project.name);
        setFormDesc(project.description || '');
        setModalState({ mode: 'edit', project });
        setOpenMenuId(null);
    };

    const closeCoverModal = () => {
        if (isSavingCover) return;
        coverRequestIdRef.current += 1;
        setCoverModalProject(null);
        setSelectedCanvasCandidate(null);
        setSelectedLocalFile(null);
        setSelectedLocalPreviewUrl(null);
        setIsDraggingCoverFile(false);
    };

    const openCoverModal = async (project: ProjectMeta) => {
        setOpenMenuId(null);
        const reqId = ++coverRequestIdRef.current;
        setCoverModalProject(project);
        setCoverTab('CANVAS');
        setCoverMediaFilter('ALL');
        setSelectedCanvasCandidate(null);
        setSelectedLocalFile(null);
        setSelectedLocalPreviewUrl(null);
        setIsDraggingCoverFile(false);
        setCoverCandidates([]);
        setIsLoadingCoverCandidates(true);
        try {
            const list = await listProjectCanvasMedia(project.id);
            if (coverRequestIdRef.current !== reqId) return;
            setCoverCandidates(list);
        } catch (err) {
            if (coverRequestIdRef.current !== reqId) return;
            showToast('error', err instanceof Error ? err.message : '读取画布素材失败');
        } finally {
            if (coverRequestIdRef.current === reqId) {
                setIsLoadingCoverCandidates(false);
            }
        }
    };

    const handleSelectLocalCoverFile = (file: File | undefined) => {
        if (!file) return;
        const isImageMime = file.type.startsWith('image/');
        const isImageExt = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name || '');
        if (!isImageMime && !isImageExt) {
            showToast('error', '请选择有效的图片文件（JPG / PNG / WebP / GIF）');
            return;
        }
        const previewUrl = URL.createObjectURL(file);
        setSelectedLocalFile(file);
        setSelectedLocalPreviewUrl(previewUrl);
        setSelectedCanvasCandidate(null);
        setCoverTab('LOCAL');
    };

    const handleSaveCover = async () => {
        if (!coverModalProject || isSavingCover) return;
        if (!selectedLocalFile && !selectedCanvasCandidate) return;

        setIsSavingCover(true);
        try {
            if (selectedLocalFile) {
                await onSetProjectCover(coverModalProject.id, { type: 'image', file: selectedLocalFile });
            } else if (selectedCanvasCandidate) {
                await onSetProjectCover(coverModalProject.id, {
                    type: selectedCanvasCandidate.type,
                    src: selectedCanvasCandidate.src,
                });
            }
            const projectName = coverModalProject.name;
            coverRequestIdRef.current += 1;
            setCoverModalProject(null);
            setSelectedCanvasCandidate(null);
            setSelectedLocalFile(null);
            setSelectedLocalPreviewUrl(null);
            setIsDraggingCoverFile(false);
            showToast('success', `已更新「${projectName}」的封面`);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '保存封面失败');
        } finally {
            setIsSavingCover(false);
        }
    };

    const handleSaveCanvasCandidateDirect = async (candidate: ProjectCoverCandidate) => {
        if (!coverModalProject || isSavingCover) return;
        setSelectedCanvasCandidate(candidate);
        setSelectedLocalFile(null);
        setSelectedLocalPreviewUrl(null);
        setIsSavingCover(true);
        try {
            await onSetProjectCover(coverModalProject.id, {
                type: candidate.type,
                src: candidate.src,
            });
            const projectName = coverModalProject.name;
            coverRequestIdRef.current += 1;
            setCoverModalProject(null);
            setSelectedCanvasCandidate(null);
            showToast('success', `已更新「${projectName}」的封面`);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '保存封面失败');
        } finally {
            setIsSavingCover(false);
        }
    };

    const handleResetCover = async () => {
        if (!coverModalProject || isSavingCover) return;
        setIsSavingCover(true);
        try {
            await onResetProjectCover(coverModalProject.id);
            const projectName = coverModalProject.name;
            coverRequestIdRef.current += 1;
            setCoverModalProject(null);
            setSelectedCanvasCandidate(null);
            setSelectedLocalFile(null);
            setSelectedLocalPreviewUrl(null);
            showToast('success', `已恢复「${projectName}」的自动封面`);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '恢复自动封面失败');
        } finally {
            setIsSavingCover(false);
        }
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmittingForm) return;
        const trimmedName = formName.trim() || '未命名项目';
        setIsSubmittingForm(true);
        try {
            if (modalState?.mode === 'create') {
                setModalState(null);
                await onCreateProject(trimmedName, formDesc.trim());
            } else if (modalState?.mode === 'edit') {
                await onUpdateProject(modalState.project.id, {
                    name: trimmedName,
                    description: formDesc.trim(),
                });
                setModalState(null);
                showToast('success', '项目信息已更新');
            }
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '操作失败');
        } finally {
            setIsSubmittingForm(false);
        }
    };

    const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            await onImportWorkflowFile(file);
            showToast('success', `已导入项目「${file.name.replace(/\.(aistudio-flow|json)$/i, '')}」`);
            setIsSheetOpen(true);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '导入工作流失败，请检查文件格式');
        }
    };

    const handleDuplicate = async (project: ProjectMeta) => {
        setOpenMenuId(null);
        try {
            await onDuplicateProject(project.id);
            showToast('success', `已复制「${project.name}」`);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '复制项目失败');
        }
    };

    const handleExport = async (project: ProjectMeta) => {
        setOpenMenuId(null);
        const ok = await onExportProject(project);
        if (ok) {
            showToast('success', `已导出「${project.name}」`);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget || isDeleting) return;
        setIsDeleting(true);
        try {
            const name = deleteTarget.name;
            await onDeleteProject(deleteTarget.id);
            setDeleteTarget(null);
            showToast('success', `已删除项目「${name}」`);
        } catch (err) {
            showToast('error', err instanceof Error ? err.message : '删除项目失败');
        } finally {
            setIsDeleting(false);
        }
    };

    const pinnedCount = useMemo(() => projects.filter((p) => !!p.pinned).length, [projects]);

    const totalStats = useMemo(() => {
        let totalNodes = 0;
        let totalMedia = 0;
        for (const p of projects) {
            totalNodes += p.nodeCount || 0;
            totalMedia += (p.imageCount || 0) + (p.videoCount || 0) + (p.audioCount || 0);
        }
        return { totalNodes, totalMedia };
    }, [projects]);

    const lastOpenedProject = useMemo(() => {
        if (projects.length === 0) return null;
        if (lastOpenedProjectId) {
            const found = projects.find((p) => p.id === lastOpenedProjectId);
            if (found) return found;
        }
        return projects[0];
    }, [projects, lastOpenedProjectId]);

    const filteredProjects = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const list = projects.filter((p) => {
            if (filterMode === 'PINNED' && !p.pinned) return false;
            if (!q) return true;
            return (
                p.name.toLowerCase().includes(q) ||
                (p.description || '').toLowerCase().includes(q)
            );
        });

        return [...list].sort((a, b) => {
            const pinDiff = Number(!!b.pinned) - Number(!!a.pinned);
            if (pinDiff !== 0) return pinDiff;
            if (sortKey === 'name') {
                return a.name.localeCompare(b.name, 'zh-CN');
            }
            if (sortKey === 'createdAt') {
                return (b.createdAt || 0) - (a.createdAt || 0);
            }
            return (b.updatedAt || 0) - (a.updatedAt || 0);
        });
    }, [projects, searchQuery, filterMode, sortKey]);

    const cycleSortKey = () => {
        setSortKey((prev) => {
            if (prev === 'updatedAt') return 'createdAt';
            if (prev === 'createdAt') return 'name';
            return 'updatedAt';
        });
    };

    const sortLabel = sortKey === 'updatedAt' ? '最近更新' : sortKey === 'createdAt' ? '创建时间' : '名称排序';

    const hasCanvasImages = useMemo(
        () => coverCandidates.some((item) => item.type === 'image'),
        [coverCandidates],
    );
    const hasCanvasVideos = useMemo(
        () => coverCandidates.some((item) => item.type === 'video'),
        [coverCandidates],
    );
    const filteredCoverCandidates = useMemo(() => {
        if (coverMediaFilter === 'IMAGE') return coverCandidates.filter((item) => item.type === 'image');
        if (coverMediaFilter === 'VIDEO') return coverCandidates.filter((item) => item.type === 'video');
        return coverCandidates;
    }, [coverCandidates, coverMediaFilter]);

    const stagedCoverPreview = useMemo(() => {
        if (selectedLocalPreviewUrl) {
            return {
                src: selectedLocalPreviewUrl,
                type: 'image' as const,
                badge: '本地文件预览',
                caption: selectedLocalFile?.name || '本地图片',
            };
        }
        if (selectedCanvasCandidate) {
            return {
                src: selectedCanvasCandidate.src,
                type: selectedCanvasCandidate.type,
                badge: '画布素材预览',
                caption: selectedCanvasCandidate.title,
            };
        }
        if (coverModalProject?.coverThumb) {
            return {
                src: coverModalProject.coverThumb,
                type: coverModalProject.coverType || 'image',
                badge: coverModalProject.coverCustom ? '当前自定义封面' : '当前自动封面',
                caption: coverModalProject.name,
            };
        }
        return null;
    }, [selectedLocalPreviewUrl, selectedLocalFile, selectedCanvasCandidate, coverModalProject]);

    return (
        <div
            onWheel={handleStageWheel}
            className="h-screen w-full overflow-hidden relative bg-[#e9e6e1] text-[#0b0b0b] font-fox-body select-none"
        >
            <input
                ref={importInputRef}
                type="file"
                hidden
                accept=".aistudio-flow,.json"
                onChange={handleImportChange}
            />

            {/* Global Fox Couture Studio Atmosphere: Vignette + Animated Film Grain */}
            <div className="fox-vignette" />
            <div className="fox-film-grain" />

            {/* =================================================================
                Right / Center-Right 3D Fennec Fox Studio Layer
               ================================================================= */}
            <div className="absolute inset-0 lg:left-[36%] z-10 pointer-events-none overflow-hidden">
                <div className="w-full h-full fox-video-feather">
                    {!videoFailed ? (
                        <video
                            src={FOX_SCENE_VIDEO}
                            poster={FOX_STORY_STILL}
                            autoPlay
                            loop
                            muted
                            playsInline
                            onError={() => setVideoFailed(true)}
                            className="w-full h-full object-cover object-center"
                        />
                    ) : (
                        <img
                            src={FOX_STORY_STILL}
                            alt="3D Studio Character"
                            className="w-full h-full object-cover object-center"
                        />
                    )}
                </div>

                {/* Soft studio gradient scrim on left side so stacked white pills stay crystal clear */}
                <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                        background:
                            'linear-gradient(90deg, #e9e6e1 0%, rgba(233,230,225,0.88) 22%, rgba(233,230,225,0.22) 52%, rgba(233,230,225,0) 76%)',
                    }}
                />

                {/* Editorial micro tag beside character (matching Fox Couture NVU0023.) */}
                <div className="hidden lg:flex items-center gap-2.5 absolute right-14 top-[34%] text-[11px] font-medium tracking-[0.26em] text-[#77736d]">
                    <span>AI·029</span>
                    <span className="w-8 h-px bg-[#0b0b0b]/25 relative overflow-hidden">
                        <span className="absolute inset-y-0 left-0 w-4 bg-[#ff5a1f] animate-pulse" />
                    </span>
                </div>
            </div>

            {/* =================================================================
                Fixed Top Fox Couture Studio Header
               ================================================================= */}
            <header className="absolute top-0 inset-x-0 z-30 px-5 sm:px-9 pt-5 sm:pt-7 flex items-center justify-between gap-4 pointer-events-none">
                <div className="flex items-baseline gap-3 pointer-events-auto">
                    <span className="font-fox-outfit font-semibold text-xl sm:text-2xl tracking-tight text-[#0b0b0b]">
                        AI Studio<sup className="text-[10px] ml-0.5 font-medium">®</sup>
                    </span>
                    <span className="hidden sm:inline text-[10px] font-semibold tracking-[0.28em] text-[#77736d] uppercase">
                        INFINITE FLOW
                    </span>
                </div>

                <div className="flex items-center gap-2.5 pointer-events-auto">
                    <button
                        type="button"
                        onClick={() => setIsBridgeDocsOpen(true)}
                        className="fox-pill h-10 pl-4 pr-2 rounded-full flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.16em] uppercase text-[#0b0b0b]"
                        title="查看本地 MCP 与 CLI 连接文档"
                    >
                        <span>MCP / CLI</span>
                        <span className="fox-pill-dot w-6 h-6 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center">
                            <Icons.Terminal size={11} />
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={onOpenSettings}
                        className="fox-pill h-10 pl-4 pr-2 rounded-full flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.16em] uppercase text-[#0b0b0b]"
                    >
                        <span>模型与线路</span>
                        <span className="fox-pill-dot w-6 h-6 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center">
                            <Icons.Sliders size={11} />
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => onToggleTheme(!isDark)}
                        className="fox-pill hidden sm:flex h-10 pl-4 pr-2 rounded-full items-center gap-2.5 text-[11px] font-semibold tracking-[0.16em] uppercase text-[#0b0b0b]"
                        title="切换进入画布后的默认背景明暗"
                    >
                        <span>{isDark ? '画布: 暗黑' : '画布: 浅色'}</span>
                        <span className="fox-pill-dot w-6 h-6 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center">
                            {isDark ? <Icons.Moon size={11} /> : <Icons.Sun size={11} />}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIndexMenuOpen(true)}
                        aria-label="打开索引导航"
                        className="w-10 h-10 rounded-full bg-white/85 hover:bg-white shadow-sm border border-[#0b0b0b]/10 flex flex-col items-center justify-center gap-[4px] transition-transform hover:scale-105"
                    >
                        <span className="w-4 h-[1.5px] bg-[#0b0b0b] rounded-full" />
                        <span className="w-4 h-[1.5px] bg-[#0b0b0b] rounded-full" />
                    </button>
                </div>
            </header>

            {/* =================================================================
                Left Hero Typography + Pulse 3D Stacked Spring White Pills
               ================================================================= */}
            <main className="relative z-20 h-full max-w-7xl mx-auto px-6 sm:px-10 lg:px-12 pt-20 pb-24 flex flex-col justify-center">
                <div className="max-w-[490px]">
                    <div className="text-[11px] font-semibold tracking-[0.32em] text-[#77736d] uppercase">
                        01 / INFINITE CANVAS WORKSPACE
                    </div>

                    <h1 className="font-fox-heading text-[2.35rem] sm:text-[3.1rem] lg:text-[3.45rem] leading-[0.94] uppercase text-[#0b0b0b] mt-3.5">
                        <span className="block overflow-hidden pb-0.5">
                            <span className="fox-line-reveal">CREATE WITHOUT</span>
                        </span>
                        <span className="block overflow-hidden pb-0.5">
                            <span
                                className="fox-line-reveal text-[#ff5a1f]"
                                style={{ animationDelay: '90ms' }}
                            >
                                BOUNDARIES
                            </span>
                        </span>
                    </h1>

                    <p className="text-xs sm:text-[13.5px] leading-relaxed text-[#55514b] mt-3.5 max-w-md font-normal">
                        管理多套独立无限画布与{' '}
                        <span className="text-[#ff5a1f] font-semibold">AI 生成流水线</span>
                        ，每一份创意随时接续。
                    </p>

                    {/* Pulse 3D Stacked White Pills with Horizontal Spring Stretch */}
                    <div className="mt-6 flex flex-col gap-2.5 max-w-[430px]">
                        {isReady && lastOpenedProject && (
                            <button
                                type="button"
                                onClick={() => onOpenProject(lastOpenedProject.id)}
                                className="pulse-spring-pill w-full rounded-[22px] pl-5 pr-4 py-3.5 flex items-center justify-between gap-3 text-left"
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-[#ff5a1f] shrink-0" />
                                        <span className="text-sm font-semibold text-[#0b0b0b] truncate">
                                            继续 · {lastOpenedProject.name}
                                        </span>
                                    </div>
                                    <div className="text-[11px] text-[#77736d] mt-0.5 pl-4 truncate">
                                        {formatRelativeTime(lastOpenedProject.updatedAt)} · {lastOpenedProject.nodeCount} 节点
                                    </div>
                                </div>
                                <span className="pulse-pill-badge w-8 h-8 rounded-full bg-[#0b0b0b] text-white flex items-center justify-center shrink-0">
                                    <Icons.ChevronRight size={15} />
                                </span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={openCreateModal}
                            className="pulse-spring-pill w-full rounded-[22px] pl-5 pr-4 py-3.5 flex items-center justify-between gap-3 text-left"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-[#0b0b0b]">新建空白画布项目</div>
                                <div className="text-[11px] text-[#77736d] mt-0.5 truncate">
                                    独立本地存储 · 支持图/视频/音频多节点编排
                                </div>
                            </div>
                            <span className="pulse-pill-badge w-8 h-8 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center shrink-0">
                                <Icons.Plus size={15} />
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => openWorkspaceSheet('ALL')}
                            className="pulse-spring-pill w-full rounded-[22px] pl-5 pr-4 py-3.5 flex items-center justify-between gap-3 text-left"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-semibold text-[#0b0b0b]">
                                        打开全部项目工作台
                                    </span>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#ff5a1f]/12 text-[#ff5a1f]">
                                        {projects.length}
                                    </span>
                                </div>
                                <div className="text-[11px] text-[#77736d] mt-0.5 truncate">
                                    {pinnedCount > 0 ? `${pinnedCount} 个已置顶 · ` : ''}
                                    {totalStats.totalNodes} 节点 · {totalStats.totalMedia} 媒体资产
                                </div>
                            </div>
                            <span className="pulse-pill-badge w-8 h-8 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center shrink-0">
                                <Icons.LayoutGrid size={14} />
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={() => importInputRef.current?.click()}
                            className="pulse-spring-pill w-full rounded-[22px] pl-5 pr-4 py-3 flex items-center justify-between gap-3 text-left"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-[#0b0b0b]">导入工作流 (.aistudio-flow)</div>
                                <div className="text-[11px] text-[#77736d] mt-0.5 truncate">
                                    一键还原节点连线与本地缓存媒体
                                </div>
                            </div>
                            <span className="pulse-pill-badge w-8 h-8 rounded-full bg-[#0b0b0b]/10 text-[#0b0b0b] flex items-center justify-center shrink-0">
                                <Icons.Upload size={14} />
                            </span>
                        </button>
                    </div>
                </div>
            </main>

            {/* =================================================================
                Fixed Bottom Fox Couture Tactile NOVUBAR Dock
               ================================================================= */}
            <footer className="absolute bottom-0 inset-x-0 z-30 px-5 sm:px-9 pb-5 sm:pb-7 flex items-center justify-between gap-4 pointer-events-none">
                <div className="hidden sm:flex items-center gap-2 pointer-events-auto">
                    <button
                        type="button"
                        onClick={() => openWorkspaceSheet('ALL')}
                        className="fox-pill h-9 pl-4 pr-2 rounded-full flex items-center gap-2.5 text-[10px] font-semibold tracking-[0.2em] uppercase text-[#0b0b0b]"
                    >
                        <span>{projects.length} PROJECTS</span>
                        <span className="fox-pill-dot w-5 h-5 rounded-full bg-[#0b0b0b] text-white flex items-center justify-center">
                            <Icons.Folder size={10} />
                        </span>
                    </button>
                </div>

                {/* Center: Tactile Black NOVUBAR / Space Switcher */}
                <div className="flex items-center gap-2.5 mx-auto sm:mx-0 pointer-events-auto">
                    <span className="hidden md:inline text-[10px] font-semibold tracking-[0.26em] text-[#77736d] uppercase">
                        PRESS
                    </span>
                    <button
                        type="button"
                        onClick={triggerNovubarToggle}
                        className={`fox-novubar h-9 px-5 rounded-full text-[11px] font-bold tracking-[0.2em] uppercase flex items-center gap-2 ${
                            spacePressedVisual ? 'is-pressed' : ''
                        }`}
                        title="点击或按空格键 (Space) 展开/收起暗黑项目工作台"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#ff5a1f]" />
                        <span>PROJECTS · SPACE</span>
                    </button>
                    <span className="hidden md:inline text-[10px] font-semibold tracking-[0.26em] text-[#77736d] uppercase">
                        {isSheetOpen ? 'TO CLOSE' : 'TO OPEN'}
                    </span>
                </div>

                <div className="hidden sm:flex items-center gap-4 pointer-events-auto">
                    <button
                        type="button"
                        onClick={() => openWorkspaceSheet('ALL')}
                        className="fox-index-link text-[11px] font-bold tracking-[0.18em] uppercase text-[#0b0b0b]"
                    >
                        PROJECT INDEX ↗
                    </button>
                    <div className="flex items-center gap-1" aria-hidden="true">
                        {[0, 1, 2, 3, 4].map((dot) => (
                            <span
                                key={dot}
                                className="fox-blink-dot w-1 h-1 rounded-full bg-[#0b0b0b]"
                                style={{ animationDelay: `${dot * 240}ms` }}
                            />
                        ))}
                    </div>
                </div>
            </footer>

            {/* =================================================================
                Pulse 3D Slide-Up Pitch-Dark Rounded Project Workspace Sheet
               ================================================================= */}
            <div
                onClick={() => setIsSheetOpen(false)}
                className={`fixed inset-0 z-40 transition-opacity duration-500 ${
                    isSheetOpen
                        ? 'bg-black/30 opacity-100 pointer-events-auto'
                        : 'bg-black/0 opacity-0 pointer-events-none'
                }`}
            >
                <div
                    onClick={(e) => e.stopPropagation()}
                    onWheel={handleSheetWheel}
                    className={`pulse-sheet absolute inset-x-0 bottom-0 top-[22px] sm:top-[28px] bg-[#08090B] text-zinc-100 rounded-t-[28px] sm:rounded-t-[36px] border-t border-white/10 shadow-[0_-24px_80px_rgba(0,0,0,0.48)] flex flex-col overflow-hidden ${
                        isSheetOpen ? 'translate-y-0 opacity-100' : 'translate-y-[104%] opacity-0'
                    }`}
                >
                    {/* Sheet Sticky Top Bar & Drag Handle */}
                    <div className="px-5 sm:px-9 pt-3 pb-4 border-b border-white/[0.08] bg-[#08090B]/95 backdrop-blur-xl shrink-0">
                        <div className="flex justify-center pb-2.5">
                            <button
                                type="button"
                                onClick={() => setIsSheetOpen(false)}
                                aria-label="收起项目工作台"
                                title="点击收起回到开场影棚（或按 Space / Esc）"
                                className="group py-1 px-6 flex items-center justify-center"
                            >
                                <span className="w-12 h-1.5 rounded-full bg-white/25 group-hover:bg-[#ff5a1f] transition-colors" />
                            </button>
                        </div>

                        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div>
                                <div className="text-[10px] font-semibold tracking-[0.28em] text-[#ff5a1f] uppercase">
                                    02 / PROJECT WORKSPACE
                                </div>
                                <div className="flex flex-wrap items-baseline gap-3 mt-1">
                                    <h2 className="font-fox-heading text-2xl sm:text-3xl text-white uppercase">
                                        全部项目工作台
                                    </h2>
                                    <span className="text-xs text-zinc-400">
                                        {projects.length} 个项目 · {totalStats.totalNodes} 个节点 · {totalStats.totalMedia} 个媒体资产
                                    </span>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => importInputRef.current?.click()}
                                    className="h-9 px-3.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors"
                                >
                                    <Icons.Upload size={13} />
                                    <span>导入工作流</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={openCreateModal}
                                    className="h-9 px-4 rounded-full bg-[#ff5a1f] hover:bg-[#ff6d38] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-[#ff5a1f]/25 transition-all active:scale-[0.98]"
                                >
                                    <Icons.Plus size={14} />
                                    <span>新建项目</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setIsSheetOpen(false)}
                                    className="h-9 px-3.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition-colors"
                                    title="返回开场影棚（快捷键 Space / Esc）"
                                >
                                    <Icons.ChevronRight size={13} className="rotate-90" />
                                    <span>返回开场页</span>
                                </button>
                            </div>
                        </div>

                        {/* Search / Filter / Sort Controls */}
                        <div className="max-w-7xl mx-auto mt-4 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                            <div className="flex flex-wrap items-center gap-2 flex-1">
                                <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                                    <Icons.Search
                                        size={14}
                                        className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-zinc-500"
                                    />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="搜索项目名称或备注..."
                                        className="w-full h-9 pl-9 pr-8 rounded-full text-xs border border-white/10 bg-white/[0.04] text-white placeholder-zinc-500 outline-none focus:border-[#ff5a1f]/70 transition-colors"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                                            title="清空搜索"
                                        >
                                            <Icons.X size={13} />
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center p-0.5 rounded-full border border-white/10 bg-white/[0.03]">
                                    <button
                                        type="button"
                                        onClick={() => setFilterMode('ALL')}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${
                                            filterMode === 'ALL'
                                                ? 'bg-white/15 text-white'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                    >
                                        全部 ({projects.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterMode('PINNED')}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 ${
                                            filterMode === 'PINNED'
                                                ? 'bg-white/15 text-[#ff5a1f]'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                    >
                                        <Icons.Pin size={12} />
                                        <span>已置顶 ({pinnedCount})</span>
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center justify-between md:justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={cycleSortKey}
                                    className="h-9 px-3.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition-colors"
                                    title="点击切换排序方式"
                                >
                                    <Icons.ArrowUpDown size={13} />
                                    <span>{sortLabel}</span>
                                </button>

                                <div className="flex items-center p-0.5 rounded-full border border-white/10 bg-white/[0.03]">
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('GRID')}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                                            viewMode === 'GRID'
                                                ? 'bg-white/15 text-[#ff5a1f]'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                        title="网格视图"
                                    >
                                        <Icons.LayoutGrid size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('LIST')}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                                            viewMode === 'LIST'
                                                ? 'bg-white/15 text-[#ff5a1f]'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                        title="列表视图"
                                    >
                                        <Icons.List size={14} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Scrollable Gallery Content */}
                    <div
                        ref={sheetScrollRef}
                        className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-9 py-7"
                        style={{ touchAction: 'pan-y' }}
                    >
                        <div className="max-w-7xl mx-auto">
                            {!isReady ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                                    {Array.from({ length: 3 }).map((_, idx) => (
                                        <div
                                            key={idx}
                                            className="rounded-[22px] bg-[#111317] border border-white/[0.08] overflow-hidden animate-pulse"
                                        >
                                            <div className="aspect-[16/10] bg-white/[0.04]" />
                                            <div className="p-5 space-y-2.5">
                                                <div className="h-4 w-2/3 rounded bg-white/10" />
                                                <div className="h-3 w-1/2 rounded bg-white/5" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : projects.length === 0 ? (
                                <div className="rounded-[26px] border border-dashed border-white/15 bg-[#111317]/60 p-12 sm:p-16 text-center flex flex-col items-center justify-center gap-4">
                                    <div className="w-16 h-16 rounded-2xl bg-white/[0.04] border border-white/10 text-[#ff5a1f] flex items-center justify-center">
                                        <Icons.FolderPlus size={28} />
                                    </div>
                                    <div className="max-w-md space-y-2">
                                        <h3 className="text-xl font-semibold text-white">开启你的第一个画布项目</h3>
                                        <p className="text-xs leading-relaxed text-zinc-400">
                                            创建独立的多媒体无限画布空间，或直接导入已有的 `.aistudio-flow` 工作流文件。
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
                                        <button
                                            type="button"
                                            onClick={openCreateModal}
                                            className="h-10 px-6 rounded-full bg-[#ff5a1f] hover:bg-[#ff6d38] text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-[#ff5a1f]/25"
                                        >
                                            <Icons.Plus size={15} />
                                            <span>创建第一个项目</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => importInputRef.current?.click()}
                                            className="h-10 px-5 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 text-xs font-medium flex items-center gap-2"
                                        >
                                            <Icons.Upload size={14} />
                                            <span>导入工作流 (.aistudio-flow)</span>
                                        </button>
                                    </div>
                                </div>
                            ) : filteredProjects.length === 0 ? (
                                <div className="rounded-[24px] border border-white/10 bg-[#111317] p-12 text-center flex flex-col items-center gap-3">
                                    <Icons.Search size={26} className="text-zinc-500" />
                                    <div className="text-sm font-semibold text-white">没有匹配的项目</div>
                                    <p className="text-xs text-zinc-400">试试修改搜索关键词或切换筛选条件。</p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSearchQuery('');
                                            setFilterMode('ALL');
                                        }}
                                        className="mt-1 h-9 px-4 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-zinc-200"
                                    >
                                        清除筛选条件
                                    </button>
                                </div>
                            ) : viewMode === 'GRID' ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 pb-8">
                                    {filteredProjects.map((project) => {
                                        const isMenuOpen = openMenuId === project.id;
                                        return (
                                            <div
                                                key={project.id}
                                                onClick={() => onOpenProject(project.id)}
                                                className="rounded-[22px] bg-[#111317] border border-white/[0.08] hover:border-[#ff5a1f]/55 hover:-translate-y-0.5 transition-all duration-200 group cursor-pointer flex flex-col relative shadow-xl"
                                            >
                                                {/* Cover Preview (overflow-hidden kept strictly inside cover so dropdown menu is never clipped) */}
                                                <div className="aspect-[16/10] w-full overflow-hidden rounded-t-[22px] relative bg-black/40">
                                                    {project.coverThumb ? (
                                                        project.coverType === 'video' ? (
                                                            <div className="w-full h-full relative bg-black">
                                                                <video
                                                                    src={project.coverThumb}
                                                                    muted
                                                                    preload="metadata"
                                                                    className="w-full h-full object-cover saturate-[0.86] group-hover:saturate-100 group-hover:scale-[1.05] transition-all duration-500"
                                                                />
                                                                <div className="absolute bottom-3 left-3 px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 text-[10px] font-semibold text-white flex items-center gap-1">
                                                                    <Icons.Film size={10} className="text-[#ff5a1f]" />
                                                                    <span>VIDEO</span>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <img
                                                                src={project.coverThumb}
                                                                alt={project.name}
                                                                className="w-full h-full object-cover saturate-[0.86] group-hover:saturate-100 group-hover:scale-[1.05] transition-all duration-500"
                                                                loading="lazy"
                                                            />
                                                        )
                                                    ) : (
                                                        <DarkBlueprintCover nodeCount={project.nodeCount} />
                                                    )}

                                                    {project.pinned && (
                                                        <div className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-[#ff5a1f] text-white text-[10px] font-bold flex items-center gap-1 shadow-md">
                                                            <Icons.Pin size={10} />
                                                            <span>已置顶</span>
                                                        </div>
                                                    )}

                                                    {/* Quick Card Actions */}
                                                    <div
                                                        className="absolute top-3 right-3 flex items-center gap-1.5 z-20"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => onUpdateProject(project.id, { pinned: !project.pinned })}
                                                            title={project.pinned ? '取消置顶' : '置顶项目'}
                                                            className={`w-8 h-8 rounded-full backdrop-blur-md border flex items-center justify-center transition-all ${
                                                                project.pinned
                                                                    ? 'bg-[#ff5a1f] border-[#ff5a1f] text-white opacity-100'
                                                                    : 'bg-black/55 border-white/15 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black/80'
                                                            }`}
                                                        >
                                                            {project.pinned ? <Icons.PinOff size={13} /> : <Icons.Pin size={13} />}
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setOpenMenuId((prev) => (prev === project.id ? null : project.id))
                                                            }
                                                            title="更多操作"
                                                            className={`w-8 h-8 rounded-full backdrop-blur-md border flex items-center justify-center text-white transition-all ${
                                                                isMenuOpen
                                                                    ? 'bg-[#ff5a1f] border-[#ff5a1f] opacity-100'
                                                                    : 'bg-black/55 border-white/15 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-black/80'
                                                            }`}
                                                        >
                                                            <Icons.MoreHorizontal size={14} />
                                                        </button>
                                                    </div>

                                                    {/* Fox Couture Slide-Up Hover Enter Bar */}
                                                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none flex items-end justify-end p-3.5">
                                                        <span className="translate-y-2 group-hover:translate-y-0 transition-transform duration-300 px-3 py-1 rounded-full bg-white text-[#0b0b0b] text-[11px] font-bold flex items-center gap-1.5 shadow-lg">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-[#ff5a1f]" />
                                                            <span>进入画布 ↗</span>
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Card Body */}
                                                <div className="p-5 flex flex-col gap-2.5 flex-1">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <h3
                                                            className="text-base font-semibold text-white tracking-tight truncate"
                                                            title={project.name}
                                                        >
                                                            {project.name}
                                                        </h3>
                                                        <span className="text-[11px] text-zinc-400 shrink-0 pt-0.5">
                                                            {formatRelativeTime(project.updatedAt)}
                                                        </span>
                                                    </div>

                                                    <p className="text-xs text-zinc-400 truncate min-h-[1rem]">
                                                        {project.description || '暂无项目备注'}
                                                    </p>

                                                    <div className="h-px w-full bg-white/[0.07] my-0.5" />

                                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                                        {(activeTaskCountsByProject?.[project.id] || 0) > 0 && (
                                                            <span className="px-2.5 py-0.5 rounded-full font-semibold border border-lime-400/40 bg-lime-500/15 text-lime-300 flex items-center gap-1">
                                                                <Icons.Loader2 size={10} className="animate-spin" />
                                                                <span>{activeTaskCountsByProject![project.id]} 生成中</span>
                                                            </span>
                                                        )}
                                                        <span className="px-2.5 py-0.5 rounded-full font-medium border border-white/10 bg-white/[0.04] text-zinc-200">
                                                            {project.nodeCount} 节点
                                                        </span>
                                                        {project.imageCount > 0 && (
                                                            <span className="px-2.5 py-0.5 rounded-full font-medium border border-white/10 bg-white/[0.04] text-zinc-200">
                                                                {project.imageCount} 图
                                                            </span>
                                                        )}
                                                        {project.videoCount > 0 && (
                                                            <span className="px-2.5 py-0.5 rounded-full font-medium border border-white/10 bg-white/[0.04] text-zinc-200">
                                                                {project.videoCount} 视频
                                                            </span>
                                                        )}
                                                        {project.audioCount > 0 && (
                                                            <span className="px-2.5 py-0.5 rounded-full font-medium border border-white/10 bg-white/[0.04] text-zinc-200">
                                                                {project.audioCount} 音频
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Context Dropdown */}
                                                {isMenuOpen && (
                                                    <div
                                                        onClick={(e) => e.stopPropagation()}
                                                        className="absolute top-12 right-3 w-44 rounded-2xl border border-white/15 bg-[#161920]/95 backdrop-blur-xl p-1.5 shadow-2xl z-30 text-white animate-in fade-in zoom-in-95 duration-150"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setOpenMenuId(null);
                                                                onOpenProject(project.id);
                                                            }}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            <Icons.ExternalLink size={13} className="text-[#ff5a1f]" />
                                                            <span>打开画布</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => openEditModal(project)}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            <Icons.Pencil size={13} />
                                                            <span>重命名 / 编辑</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => openCoverModal(project)}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            <Icons.Image size={13} />
                                                            <span>修改封面</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setOpenMenuId(null);
                                                                onUpdateProject(project.id, { pinned: !project.pinned });
                                                            }}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            {project.pinned ? <Icons.PinOff size={13} /> : <Icons.Pin size={13} />}
                                                            <span>{project.pinned ? '取消置顶' : '置顶项目'}</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDuplicate(project)}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            <Icons.Copy size={13} />
                                                            <span>复制项目</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleExport(project)}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-white/10 transition-colors"
                                                        >
                                                            <Icons.Download size={13} />
                                                            <span>导出工作流</span>
                                                        </button>
                                                        <div className="my-1 h-px bg-white/10" />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setOpenMenuId(null);
                                                                setDeleteTarget(project);
                                                            }}
                                                            className="w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 text-red-400 hover:bg-red-500/15 transition-colors"
                                                        >
                                                            <Icons.Trash2 size={13} />
                                                            <span>删除项目</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3 pb-8">
                                    {filteredProjects.map((project) => (
                                        <div
                                            key={project.id}
                                            onClick={() => onOpenProject(project.id)}
                                            className="rounded-2xl bg-[#111317] border border-white/[0.08] hover:border-[#ff5a1f]/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors"
                                        >
                                            <div className="flex items-center gap-4 min-w-0">
                                                <div className="w-24 aspect-[16/10] rounded-xl overflow-hidden shrink-0 border border-white/10">
                                                    {project.coverThumb ? (
                                                        project.coverType === 'video' ? (
                                                            <video
                                                                src={project.coverThumb}
                                                                muted
                                                                preload="metadata"
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <img
                                                                src={project.coverThumb}
                                                                alt={project.name}
                                                                className="w-full h-full object-cover"
                                                                loading="lazy"
                                                            />
                                                        )
                                                    ) : (
                                                        <DarkBlueprintCover nodeCount={project.nodeCount} />
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-2">
                                                        {project.pinned && (
                                                            <span className="px-2 py-0.5 rounded-full bg-[#ff5a1f]/15 text-[#ff5a1f] text-[10px] font-semibold flex items-center gap-1 shrink-0">
                                                                <Icons.Pin size={10} />置顶
                                                            </span>
                                                        )}
                                                        {(activeTaskCountsByProject?.[project.id] || 0) > 0 && (
                                                            <span className="px-2 py-0.5 rounded-full bg-lime-500/15 text-lime-300 border border-lime-400/30 text-[10px] font-semibold flex items-center gap-1 shrink-0">
                                                                <Icons.Loader2 size={10} className="animate-spin" />
                                                                <span>{activeTaskCountsByProject![project.id]} 生成中</span>
                                                            </span>
                                                        )}
                                                        <h3 className="text-sm font-semibold text-white truncate">
                                                            {project.name}
                                                        </h3>
                                                    </div>
                                                    <div className="text-xs text-zinc-400 truncate mt-0.5">
                                                        {project.description || '暂无项目备注'}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-zinc-400">
                                                        <span>{project.nodeCount} 节点</span>
                                                        {project.imageCount > 0 && <span>· {project.imageCount} 图</span>}
                                                        {project.videoCount > 0 && <span>· {project.videoCount} 视频</span>}
                                                        {project.audioCount > 0 && <span>· {project.audioCount} 音频</span>}
                                                        <span>· 更新于 {formatRelativeTime(project.updatedAt)}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div
                                                className="flex items-center justify-end gap-1.5 shrink-0"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => onUpdateProject(project.id, { pinned: !project.pinned })}
                                                    title={project.pinned ? '取消置顶' : '置顶'}
                                                    className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                                                        project.pinned
                                                            ? 'border-[#ff5a1f]/60 bg-[#ff5a1f]/15 text-[#ff5a1f]'
                                                            : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                                                    }`}
                                                >
                                                    {project.pinned ? <Icons.PinOff size={14} /> : <Icons.Pin size={14} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(project)}
                                                    title="重命名 / 编辑"
                                                    className="w-8 h-8 rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white flex items-center justify-center transition-colors"
                                                >
                                                    <Icons.Pencil size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openCoverModal(project)}
                                                    title="修改封面"
                                                    className="w-8 h-8 rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white flex items-center justify-center transition-colors"
                                                >
                                                    <Icons.Image size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDuplicate(project)}
                                                    title="复制项目"
                                                    className="w-8 h-8 rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white flex items-center justify-center transition-colors"
                                                >
                                                    <Icons.Copy size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleExport(project)}
                                                    title="导出工作流"
                                                    className="w-8 h-8 rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white flex items-center justify-center transition-colors"
                                                >
                                                    <Icons.Download size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setDeleteTarget(project)}
                                                    title="删除项目"
                                                    className="w-8 h-8 rounded-full border border-white/10 bg-white/[0.04] text-red-400 hover:bg-red-500/15 flex items-center justify-center transition-colors"
                                                >
                                                    <Icons.Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* =================================================================
                Fox Couture Fullscreen Frosted Index Overlay (triggered by [≡])
               ================================================================= */}
            {indexMenuOpen && (
                <div className="fixed inset-0 z-[60] bg-[#e9e6e1]/90 backdrop-blur-2xl text-[#0b0b0b] flex flex-col justify-between p-6 sm:p-10 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between">
                        <span className="font-fox-outfit font-semibold text-xl tracking-tight">
                            AI Studio<sup className="text-[10px] ml-0.5">®</sup>
                        </span>
                        <button
                            type="button"
                            onClick={() => setIndexMenuOpen(false)}
                            aria-label="关闭索引"
                            className="w-10 h-10 rounded-full bg-[#0b0b0b] text-white flex items-center justify-center hover:bg-[#ff5a1f] transition-colors"
                        >
                            <Icons.X size={16} />
                        </button>
                    </div>

                    <div className="max-w-3xl mx-auto w-full flex flex-col gap-3 sm:gap-4 my-auto">
                        {[
                            { num: '01', label: '开场影棚首页', action: () => { setIsSheetOpen(false); setIndexMenuOpen(false); } },
                            { num: '02', label: `全部项目工作台 (${projects.length})`, action: () => openWorkspaceSheet('ALL') },
                            { num: '03', label: '新建空白画布项目', action: openCreateModal },
                            { num: '04', label: '导入本地工作流 (.aistudio-flow)', action: () => { setIndexMenuOpen(false); importInputRef.current?.click(); } },
                            { num: '05', label: '模型与线路设置', action: () => { setIndexMenuOpen(false); onOpenSettings(); } },
                            { num: '06', label: 'MCP / CLI 本地连接文档', action: () => { setIndexMenuOpen(false); setIsBridgeDocsOpen(true); } },
                        ].map((item) => (
                            <button
                                key={item.num}
                                type="button"
                                onClick={item.action}
                                className="group flex items-baseline gap-5 py-3 border-b border-[#0b0b0b]/12 text-left transition-colors hover:border-[#ff5a1f]"
                            >
                                <span className="text-xs font-semibold tracking-[0.25em] text-[#77736d] group-hover:text-[#ff5a1f]">
                                    {item.num} /
                                </span>
                                <span className="font-fox-heading text-2xl sm:text-4xl uppercase text-[#0b0b0b] group-hover:translate-x-2 transition-transform">
                                    {item.label}
                                </span>
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-medium tracking-[0.18em] text-[#77736d] uppercase">
                        <span>{projects.length} PROJECTS · {totalStats.totalNodes} NODES</span>
                        <button
                            type="button"
                            onClick={() => onToggleTheme(!isDark)}
                            className="text-[#0b0b0b] hover:text-[#ff5a1f] transition-colors"
                        >
                            默认画布主题：{isDark ? '暗黑' : '浅色'}
                        </button>
                    </div>
                </div>
            )}

            {/* =================================================================
                Create / Edit Modal
               ================================================================= */}
            {modalState && (
                <div
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
                    onClick={() => !isSubmittingForm && setModalState(null)}
                >
                    <form
                        onSubmit={handleFormSubmit}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md rounded-3xl border border-white/15 bg-[#111317] text-white p-6 shadow-2xl flex flex-col gap-4"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-semibold flex items-center gap-2.5">
                                <span className="w-2 h-2 rounded-full bg-[#ff5a1f]" />
                                <span>{modalState.mode === 'create' ? '新建画布项目' : '编辑项目信息'}</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => !isSubmittingForm && setModalState(null)}
                                className="w-8 h-8 rounded-full hover:bg-white/10 text-zinc-400 flex items-center justify-center"
                            >
                                <Icons.X size={15} />
                            </button>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-medium text-zinc-400 mb-1.5">项目名称</label>
                                <input
                                    ref={nameInputRef}
                                    type="text"
                                    value={formName}
                                    onChange={(e) => setFormName(e.target.value)}
                                    maxLength={80}
                                    placeholder="例如：角色三视图分镜 01"
                                    className="w-full h-10 px-3.5 rounded-xl text-sm border border-white/15 bg-white/[0.04] text-white outline-none focus:border-[#ff5a1f] transition-colors"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-zinc-400 mb-1.5">项目备注（可选）</label>
                                <textarea
                                    value={formDesc}
                                    onChange={(e) => setFormDesc(e.target.value)}
                                    rows={3}
                                    maxLength={240}
                                    placeholder="记录画布用途、风格锚点或版本说明..."
                                    className="w-full px-3.5 py-2.5 rounded-xl text-xs border border-white/15 bg-white/[0.04] text-white outline-none resize-none focus:border-[#ff5a1f] transition-colors"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                            <button
                                type="button"
                                disabled={isSubmittingForm}
                                onClick={() => setModalState(null)}
                                className="h-9 px-4 rounded-full text-xs font-medium text-zinc-400 hover:bg-white/10"
                            >
                                取消
                            </button>
                            <button
                                type="submit"
                                disabled={isSubmittingForm}
                                className="h-9 px-5 rounded-full bg-[#ff5a1f] hover:bg-[#ff6d38] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-[#ff5a1f]/25"
                            >
                                {isSubmittingForm && <Icons.Loader2 size={13} className="animate-spin" />}
                                <span>{modalState.mode === 'create' ? '创建并进入画布' : '保存修改'}</span>
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* =================================================================
                Delete Confirmation Modal
               ================================================================= */}
            {deleteTarget && (
                <div
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
                    onClick={() => !isDeleting && setDeleteTarget(null)}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md rounded-3xl border border-white/15 bg-[#111317] text-white p-6 shadow-2xl flex flex-col gap-4"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center shrink-0 border border-red-500/20">
                                <Icons.AlertTriangle size={20} />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-base font-semibold">确认删除项目？</h3>
                                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                                    即将永久删除项目 <span className="font-semibold text-white">「{deleteTarget.name}」</span>
                                    （包含 {deleteTarget.nodeCount} 个节点及本地媒体缓存），此操作不可恢复。
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleExport(deleteTarget)}
                                className="h-9 px-3.5 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 text-xs font-medium flex items-center gap-1.5"
                            >
                                <Icons.Download size={13} />
                                <span>先导出备份</span>
                            </button>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setDeleteTarget(null)}
                                    className="h-9 px-4 rounded-full text-xs font-medium text-zinc-400 hover:bg-white/10"
                                >
                                    取消
                                </button>
                                <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={handleConfirmDelete}
                                    className="h-9 px-4 rounded-full bg-red-500 hover:bg-red-400 disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1.5"
                                >
                                    {isDeleting && <Icons.Loader2 size={13} className="animate-spin" />}
                                    <span>确认删除</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* =================================================================
                Change Cover Modal (Pick from Canvas or Local File)
               ================================================================= */}
            {coverModalProject && (
                <div
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/70 backdrop-blur-md p-4 animate-in fade-in duration-150"
                    onClick={closeCoverModal}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-2xl max-h-[88vh] rounded-3xl border border-white/15 bg-[#111317] text-white p-6 shadow-2xl flex flex-col gap-4 overflow-hidden"
                    >
                        <input
                            ref={coverFileInputRef}
                            type="file"
                            hidden
                            accept="image/*"
                            onChange={(e) => {
                                handleSelectLocalCoverFile(e.target.files?.[0]);
                                e.target.value = '';
                            }}
                        />

                        {/* Modal Header */}
                        <div className="flex items-center justify-between shrink-0">
                            <h3 className="text-base font-semibold flex items-center gap-2.5 min-w-0">
                                <span className="w-2 h-2 rounded-full bg-[#ff5a1f] shrink-0" />
                                <span className="truncate">修改封面 · {coverModalProject.name}</span>
                            </h3>
                            <button
                                type="button"
                                disabled={isSavingCover}
                                onClick={closeCoverModal}
                                className="w-8 h-8 rounded-full hover:bg-white/10 text-zinc-400 flex items-center justify-center shrink-0"
                            >
                                <Icons.X size={15} />
                            </button>
                        </div>

                        {/* Live 16:10 Cover Preview */}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 p-3 rounded-2xl border border-white/10 bg-white/[0.02] shrink-0">
                            <div className="w-full sm:w-52 aspect-[16/10] rounded-xl overflow-hidden bg-black/50 border border-white/10 relative shrink-0">
                                {stagedCoverPreview ? (
                                    stagedCoverPreview.type === 'video' ? (
                                        <video
                                            key={stagedCoverPreview.src}
                                            src={stagedCoverPreview.src}
                                            muted
                                            autoPlay
                                            loop
                                            playsInline
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <img
                                            src={stagedCoverPreview.src}
                                            alt={stagedCoverPreview.caption}
                                            className="w-full h-full object-cover"
                                        />
                                    )
                                ) : (
                                    <DarkBlueprintCover nodeCount={coverModalProject.nodeCount} />
                                )}
                                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 text-[10px] font-medium text-white">
                                    {stagedCoverPreview ? stagedCoverPreview.badge : '默认空白封面'}
                                </span>
                            </div>

                            <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                                <div>
                                    <div className="text-xs font-medium text-zinc-200 truncate">
                                        {stagedCoverPreview ? stagedCoverPreview.caption : '暂无封面'}
                                    </div>
                                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                                        {selectedLocalFile || selectedCanvasCandidate
                                            ? '已预览新封面，点击右下角「保存封面」立即生效；自定义封面不会被画布自动保存覆盖。'
                                            : '可以从当前项目的画布生成图/视频中挑选，或上传任意本地图片作为项目卡片封面。'}
                                    </p>
                                </div>

                                <div className="flex items-center p-0.5 rounded-full border border-white/10 bg-white/[0.03] self-start">
                                    <button
                                        type="button"
                                        onClick={() => setCoverTab('CANVAS')}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 ${
                                            coverTab === 'CANVAS'
                                                ? 'bg-[#ff5a1f] text-white shadow-sm'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                    >
                                        <Icons.LayoutGrid size={12} />
                                        <span>从画布中选择 ({coverCandidates.length})</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCoverTab('LOCAL')}
                                        className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 ${
                                            coverTab === 'LOCAL'
                                                ? 'bg-[#ff5a1f] text-white shadow-sm'
                                                : 'text-zinc-400 hover:text-zinc-200'
                                        }`}
                                    >
                                        <Icons.Upload size={12} />
                                        <span>选择本地文件</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Tab Body */}
                        {coverTab === 'CANVAS' ? (
                            <div className="flex-1 min-h-0 flex flex-col gap-3">
                                {hasCanvasImages && hasCanvasVideos && (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {[
                                            { key: 'ALL' as const, label: `全部 (${coverCandidates.length})` },
                                            {
                                                key: 'IMAGE' as const,
                                                label: `图片 (${coverCandidates.filter((i) => i.type === 'image').length})`,
                                            },
                                            {
                                                key: 'VIDEO' as const,
                                                label: `视频 (${coverCandidates.filter((i) => i.type === 'video').length})`,
                                            },
                                        ].map((item) => (
                                            <button
                                                key={item.key}
                                                type="button"
                                                onClick={() => setCoverMediaFilter(item.key)}
                                                className={`h-7 px-3 rounded-full text-[11px] font-medium border transition-colors ${
                                                    coverMediaFilter === item.key
                                                        ? 'border-[#ff5a1f]/70 bg-[#ff5a1f]/15 text-[#ff5a1f]'
                                                        : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                                                }`}
                                            >
                                                {item.label}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                <div
                                    className="flex-1 min-h-[180px] overflow-y-auto custom-scrollbar pr-1"
                                    style={{ touchAction: 'pan-y' }}
                                >
                                    {isLoadingCoverCandidates ? (
                                        <div className="h-48 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                                            <Icons.Loader2 size={20} className="animate-spin text-[#ff5a1f]" />
                                            <span>正在读取画布媒体...</span>
                                        </div>
                                    ) : coverCandidates.length === 0 ? (
                                        <div className="h-48 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] flex flex-col items-center justify-center gap-3 p-6 text-center">
                                            <Icons.Image size={26} className="text-zinc-500" />
                                            <div className="text-xs font-medium text-zinc-300">当前画布暂无可用的图片或视频</div>
                                            <button
                                                type="button"
                                                onClick={() => setCoverTab('LOCAL')}
                                                className="h-8 px-4 rounded-full bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
                                            >
                                                <Icons.Upload size={12} />
                                                <span>改用本地图片上传</span>
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 pb-1">
                                            {filteredCoverCandidates.map((item) => {
                                                const isSelected = selectedCanvasCandidate?.id === item.id;
                                                return (
                                                    <button
                                                        key={item.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedCanvasCandidate(item);
                                                            setSelectedLocalFile(null);
                                                            setSelectedLocalPreviewUrl(null);
                                                        }}
                                                        onDoubleClick={() => handleSaveCanvasCandidateDirect(item)}
                                                        title={`${item.title}（双击直接保存）`}
                                                        className={`group relative aspect-[16/10] rounded-xl overflow-hidden border bg-black/40 text-left transition-all ${
                                                            isSelected
                                                                ? 'border-[#ff5a1f] ring-2 ring-[#ff5a1f]/70'
                                                                : 'border-white/10 hover:border-white/35'
                                                        }`}
                                                    >
                                                        {item.type === 'video' ? (
                                                            <video
                                                                src={item.src}
                                                                muted
                                                                preload="metadata"
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <img
                                                                src={item.src}
                                                                alt={item.title}
                                                                loading="lazy"
                                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                            />
                                                        )}

                                                        {item.type === 'video' && (
                                                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/75 border border-white/10 text-[9px] font-semibold text-white flex items-center gap-0.5">
                                                                <Icons.Film size={9} className="text-[#ff5a1f]" />
                                                                VIDEO
                                                            </span>
                                                        )}

                                                        {isSelected && (
                                                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#ff5a1f] text-white flex items-center justify-center shadow-md">
                                                                <Icons.Check size={11} />
                                                            </span>
                                                        )}

                                                        <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                                                            <div className="text-[10px] text-white truncate font-medium">
                                                                {item.title}
                                                            </div>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 min-h-[180px] flex flex-col justify-center">
                                <div
                                    onClick={() => coverFileInputRef.current?.click()}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDraggingCoverFile(true);
                                    }}
                                    onDragLeave={() => setIsDraggingCoverFile(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        setIsDraggingCoverFile(false);
                                        handleSelectLocalCoverFile(e.dataTransfer.files?.[0]);
                                    }}
                                    className={`h-48 rounded-2xl border-2 border-dashed cursor-pointer flex flex-col items-center justify-center gap-2.5 p-6 text-center transition-colors ${
                                        isDraggingCoverFile
                                            ? 'border-[#ff5a1f] bg-[#ff5a1f]/10'
                                            : 'border-white/15 bg-white/[0.02] hover:border-white/35 hover:bg-white/[0.04]'
                                    }`}
                                >
                                    <div className="w-11 h-11 rounded-2xl bg-white/[0.06] border border-white/10 text-[#ff5a1f] flex items-center justify-center">
                                        <Icons.Upload size={20} />
                                    </div>
                                    {selectedLocalFile ? (
                                        <>
                                            <div className="text-xs font-semibold text-white truncate max-w-full">
                                                已选择：{selectedLocalFile.name}
                                            </div>
                                            <div className="text-[11px] text-zinc-400">
                                                {(selectedLocalFile.size / 1024).toFixed(0)} KB · 点击或拖拽新图片可替换
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div className="text-xs font-semibold text-zinc-200">
                                                点击选择本地图片，或将图片拖放到此处
                                            </div>
                                            <div className="text-[11px] text-zinc-400">
                                                支持 JPG / PNG / WebP / GIF，自动压缩为轻量 16:10 封面缩略图
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Modal Footer */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10 shrink-0">
                            <div>
                                {coverModalProject.coverCustom && (
                                    <button
                                        type="button"
                                        disabled={isSavingCover}
                                        onClick={handleResetCover}
                                        className="h-9 px-3.5 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-60 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
                                    >
                                        <Icons.Sparkles size={13} className="text-[#ff5a1f]" />
                                        <span>恢复自动封面</span>
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={isSavingCover}
                                    onClick={closeCoverModal}
                                    className="h-9 px-4 rounded-full text-xs font-medium text-zinc-400 hover:bg-white/10"
                                >
                                    取消
                                </button>
                                <button
                                    type="button"
                                    disabled={isSavingCover || (!selectedLocalFile && !selectedCanvasCandidate)}
                                    onClick={handleSaveCover}
                                    className="h-9 px-5 rounded-full bg-[#ff5a1f] hover:bg-[#ff6d38] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-[#ff5a1f]/25 transition-all"
                                >
                                    {isSavingCover && <Icons.Loader2 size={13} className="animate-spin" />}
                                    <span>保存封面</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* =================================================================
                Local MCP & CLI Connection Docs Modal
               ================================================================= */}
            <LocalBridgeDocsModal
                isOpen={isBridgeDocsOpen}
                onClose={() => setIsBridgeDocsOpen(false)}
            />

            {/* =================================================================
                Toast Notification
               ================================================================= */}
            {toast && (
                <div className="fixed bottom-6 right-6 z-[240] animate-in fade-in slide-in-from-bottom-2 duration-200">
                    <div
                        className={`px-4 py-2.5 rounded-full border shadow-2xl backdrop-blur-xl text-xs font-medium flex items-center gap-2 ${
                            toast.type === 'error'
                                ? 'bg-red-950/95 border-red-500/40 text-red-200'
                                : 'bg-[#111317]/95 border-white/15 text-white'
                        }`}
                    >
                        {toast.type === 'error' ? (
                            <Icons.AlertTriangle size={14} className="text-red-400 shrink-0" />
                        ) : (
                            <span className="w-2 h-2 rounded-full bg-[#ff5a1f] shrink-0" />
                        )}
                        <span>{toast.message}</span>
                    </div>
                </div>
            )}
        </div>
    );
};
