import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeData, NodeInputMedia, CanvasTransform, Point, NodeType } from '../types';
import BaseNode from './Nodes/BaseNode';
import { NodeContent } from './Nodes/NodeContent';
import { Minimap } from './Minimap';
import { GroupToolbar } from './GroupToolbar';
import { ConnectionsLayer } from './ConnectionsLayer';
import { NodeSpawnRippleLayer } from './NodeSpawnRippleLayer';
import { Icons } from './Icons';
import { ErrorBoundary } from './ErrorBoundary';
import type { AlignmentGuides } from '../hooks/useCanvasHandlers';

function useStableCallback<T extends (...args: any[]) => any>(callback: T): T {
    const callbackRef = useRef(callback);

    useEffect(() => {
        callbackRef.current = callback;
    }, [callback]);

    return useCallback(((...args: any[]) => callbackRef.current(...args)) as T, []);
}

interface CanvasNodeItemProps {
    node: NodeData;
    selected: boolean;
    bulkConnectTarget: boolean;
    connectHoverTarget: boolean;
    showControls: boolean;
    inputs: NodeInputMedia[];
    isDark: boolean;
    isSelecting: boolean;
    updateNodeData: (id: string, updates: Partial<NodeData>) => void;
    handleGenerate: (id: string, overrides?: Partial<NodeData>) => void;
    handleCrop: (id: string) => void;
    handleMaximize: (id: string, setPreviewMedia: any, media?: { url: string; type: 'image' | 'video' }) => void;
    handleDownload: (id: string) => void;
    handleToolbarAction: (nodeId: string, action: string) => void;
    handleUpload: (id: string) => void;
    deleteNode: (id: string) => void;
    removeConnection: (id: string) => void;
    onOpenAssetPicker: (nodeId: string) => void;
    setPreviewMedia: React.Dispatch<React.SetStateAction<{ url: string; type: 'image' | 'video' } | null>>;
    handleNodeMouseDown: (e: React.MouseEvent, id: string) => void;
    handleNodeTouchStart: (e: React.TouchEvent, id: string) => void;
    handleNodeTouchEnd: (e: React.TouchEvent, id: string) => void;
    handleNodeClick: (e: React.MouseEvent, id: string) => void;
    handleNodeContextMenu: (e: React.MouseEvent, id: string, type: NodeType) => void;
    handleResizeStart: (e: React.MouseEvent, nodeId: string, direction: string) => void;
    handleConnectStart: (e: React.MouseEvent, nodeId: string, type: 'source' | 'target') => void;
    handleConnectTouchStart: (e: React.TouchEvent, nodeId: string, type: 'source' | 'target') => void;
    handlePortMouseUp: (e: React.MouseEvent, nodeId: string, type: 'source' | 'target') => void;
    handleUpdatePortY: (nodeId: string, type: 'source' | 'target', ratio: number) => void;
    scale: number;
}

const CanvasNodeItem = React.memo(({
    node,
    selected,
    bulkConnectTarget,
    connectHoverTarget,
    showControls,
    inputs,
    isDark,
    isSelecting,
    updateNodeData,
    handleGenerate,
    handleCrop,
    handleMaximize,
    handleDownload,
    handleToolbarAction,
    handleUpload,
    deleteNode,
    removeConnection,
    onOpenAssetPicker,
    setPreviewMedia,
    handleNodeMouseDown,
    handleNodeTouchStart,
    handleNodeTouchEnd,
    handleNodeClick,
    handleNodeContextMenu,
    handleResizeStart,
    handleConnectStart,
    handleConnectTouchStart,
    handlePortMouseUp,
    handleUpdatePortY,
    scale,
}: CanvasNodeItemProps) => (
    <ErrorBoundary
        label={`Node:${node.id}`}
        resetKeys={[node]}
        fallback={(error, reset) => (
            <div
                className={`absolute rounded-xl border-2 border-red-500/60 flex flex-col p-3 overflow-hidden ${isDark ? 'bg-[#1A1D21] text-red-300' : 'bg-white text-red-600'}`}
                style={{ left: node.x, top: node.y, width: node.width, height: node.height, zIndex: 100 }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="text-xs font-semibold mb-1">节点渲染出错</div>
                <div className="text-[10px] opacity-70 mb-2 flex-1 overflow-auto whitespace-pre-wrap break-words">{error.message}</div>
                <div className="flex gap-1.5">
                    <button onClick={reset} className="px-2 py-1 rounded text-[11px] font-medium bg-lime-600 hover:bg-lime-500 text-white">重试</button>
                    <button onClick={() => deleteNode(node.id)} className={`px-2 py-1 rounded text-[11px] font-medium border ${isDark ? 'border-zinc-600 hover:bg-zinc-800 text-gray-300' : 'border-gray-300 hover:bg-gray-100 text-gray-700'}`}>删除节点</button>
                </div>
            </div>
        )}
    >
    <BaseNode
        data={node}
        selected={selected}
        bulkConnectTarget={bulkConnectTarget}
        connectHoverTarget={connectHoverTarget}
        onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
        onTouchStart={(e) => handleNodeTouchStart(e, node.id)}
        onTouchEnd={(e) => handleNodeTouchEnd(e, node.id)}
        onClick={(e) => handleNodeClick(e, node.id)}
        onContextMenu={(e) => handleNodeContextMenu(e, node.id, node.type)}
        onResizeStart={(e, dir) => handleResizeStart(e, node.id, dir)}
        onConnectStart={(e, type) => handleConnectStart(e, node.id, type)}
        onConnectTouchStart={(e, type) => handleConnectTouchStart(e, node.id, type)}
        onPortMouseUp={(e, nodeId, type) => handlePortMouseUp(e, nodeId, type)}
        onUpdatePortY={handleUpdatePortY}
        isDark={isDark}
        scale={scale}
    >
        <NodeContent
            data={node}
            updateData={updateNodeData}
            onGenerate={handleGenerate}
            selected={selected}
            showControls={showControls}
            inputs={inputs}
            onRemoveInput={removeConnection}
            onOpenAssetPicker={onOpenAssetPicker}
            onCrop={handleCrop}
            onMaximize={(id, media) => handleMaximize(id, setPreviewMedia, media)}
            onDownload={handleDownload}
            onDelete={deleteNode}
            onToolbarAction={handleToolbarAction}
            onUpload={handleUpload}
            isDark={isDark}
            isSelecting={isSelecting}
        />
    </BaseNode>
    </ErrorBoundary>
), (prev, next) => {
    return prev.node === next.node &&
        prev.selected === next.selected &&
        prev.bulkConnectTarget === next.bulkConnectTarget &&
        prev.connectHoverTarget === next.connectHoverTarget &&
        prev.showControls === next.showControls &&
        prev.inputs === next.inputs &&
        prev.isDark === next.isDark &&
        prev.isSelecting === next.isSelecting &&
        prev.scale === next.scale;
});

interface CanvasAreaProps {
    // Refs
    containerRef: React.RefObject<HTMLDivElement | null>;
    connectionStartRef: React.MutableRefObject<{ nodeId: string; type: 'source' | 'target' } | null>;
    trySelectConnectionRef?: React.MutableRefObject<((clientX: number, clientY: number) => boolean) | null>;
    // State
    nodes: NodeData[];
    visibleNodes: NodeData[];
    visibleConnections: { id: string; sourceId: string; targetId: string }[];
    nodeById: Map<string, NodeData>;
    transform: CanvasTransform;
    canvasBg: string;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    selectionBox: { x: number; y: number; w: number; h: number } | null;
    dragMode: string;
    bulkConnectSourceIds: Set<string> | null;
    draggingNodeIds: Set<string>;
    tempConnection: Point | null;
    alignmentGuides: AlignmentGuides | null;
    suggestedNodes: NodeData[];
    showMinimap: boolean;
    showColorPicker: boolean;
    nextGroupColor: string;
    viewportSize: { width: number; height: number };
    isDark: boolean;
    // Node operations
    getInputImages: (nodeId: string) => NodeInputMedia[];
    updateNodeData: (id: string, updates: Partial<NodeData>) => void;
    handleGenerate: (id: string, overrides?: Partial<NodeData>) => void;
    handleCrop: (id: string) => void;
    handleMaximize: (id: string, setPreviewMedia: any) => void;
    handleDownload: (id: string) => void;
    handleToolbarAction: (nodeId: string, action: string) => void;
    handleUpload: (id: string) => void;
    deleteNode: (id: string) => void;
    setPreviewMedia: React.Dispatch<React.SetStateAction<{ url: string; type: 'image' | 'video' } | null>>;
    setSelectedConnectionId: React.Dispatch<React.SetStateAction<string | null>>;
    setShowColorPicker: React.Dispatch<React.SetStateAction<boolean>>;
    removeConnection: (id: string) => void;
    onOpenAssetPicker: (nodeId: string) => void;
    setShowMinimap: React.Dispatch<React.SetStateAction<boolean>>;
    // Grouping
    handleGroupSelection: () => void;
    handleUngroup: () => void;
    handleGroupColorChange: (color: string) => void;
    setBulkConnectSourceIds: React.Dispatch<React.SetStateAction<Set<string> | null>>;
    getSelectionCenter: (transform: CanvasTransform) => { x: number; y: number } | null;
    // Canvas handlers
    handleMouseDownCapture: (e: React.MouseEvent) => void;
    handleMouseDown: (e: React.MouseEvent) => void;
    handleMouseMove: (e: React.MouseEvent) => void;
    handleMouseUp: (e: React.MouseEvent) => void;
    handleWheel: (e: React.WheelEvent) => void;
    handleCanvasContextMenu: (e: React.MouseEvent) => void;
    handleCanvasDoubleClick: (e: React.MouseEvent) => void;
    handleDragOver: (e: React.DragEvent) => void;
    handleDrop: (e: React.DragEvent) => void;
    handleTouchStart: (e: React.TouchEvent) => void;
    handleTouchMove: (e: React.TouchEvent) => void;
    handleTouchEnd: (e: React.TouchEvent) => void;
    // Node handlers
    handleNodeMouseDown: (e: React.MouseEvent, id: string) => void;
    handleNodeTouchStart: (e: React.TouchEvent, id: string) => void;
    handleNodeTouchEnd: (e: React.TouchEvent, id: string) => void;
    handleNodeClick: (e: React.MouseEvent, id: string) => void;
    handleNodeContextMenu: (e: React.MouseEvent, id: string, type: NodeType) => void;
    handleResizeStart: (e: React.MouseEvent, nodeId: string, direction: string) => void;
    handleConnectStart: (e: React.MouseEvent, nodeId: string, type: 'source' | 'target') => void;
    handleConnectTouchStart: (e: React.TouchEvent, nodeId: string, type: 'source' | 'target') => void;
    handlePortMouseUp: (e: React.MouseEvent, nodeId: string, type: 'source' | 'target') => void;
    // Zoom
    handleResetZoom: () => void;
    handleZoom: (e: React.ChangeEvent<HTMLInputElement>) => void;
    handleNavigate: (x: number, y: number) => void;
}

const CanvasAreaComponent: React.FC<CanvasAreaProps> = ({
    containerRef, connectionStartRef, trySelectConnectionRef,
    nodes, visibleNodes, visibleConnections, nodeById, transform, canvasBg,
    selectedNodeIds, selectedConnectionId, selectionBox, dragMode, bulkConnectSourceIds,
    draggingNodeIds, tempConnection, suggestedNodes, showMinimap, showColorPicker, nextGroupColor,
    alignmentGuides,
    viewportSize, isDark, onOpenAssetPicker,
    getInputImages, updateNodeData, handleGenerate, handleCrop, handleMaximize, handleDownload,
    handleToolbarAction, handleUpload, deleteNode, setPreviewMedia, setSelectedConnectionId, setShowColorPicker,
    removeConnection, setShowMinimap,
    handleGroupSelection, handleUngroup, handleGroupColorChange, setBulkConnectSourceIds, getSelectionCenter,
    handleMouseDownCapture, handleMouseDown, handleMouseMove, handleMouseUp, handleWheel,
    handleCanvasContextMenu, handleCanvasDoubleClick, handleDragOver, handleDrop,
    handleTouchStart, handleTouchMove, handleTouchEnd,
    handleNodeMouseDown, handleNodeTouchStart, handleNodeTouchEnd, handleNodeClick,
    handleNodeContextMenu, handleResizeStart, handleConnectStart, handleConnectTouchStart, handlePortMouseUp,
    handleResetZoom, handleZoom, handleNavigate,
}) => {
    // Group Toolbar logic
    const isMultiSelect = selectedNodeIds.size > 1;
    const singleSelectedNodeId = selectedNodeIds.size === 1
        ? selectedNodeIds.values().next().value ?? null
        : null;
    const singleGroupSelected = singleSelectedNodeId
        ? nodeById.get(singleSelectedNodeId)?.type === NodeType.GROUP
        : false;
    const showGroupToolbar = (isMultiSelect || singleGroupSelected) && dragMode === 'NONE';
    const groupToolbarPos = showGroupToolbar ? getSelectionCenter(transform) : null;
    const bulkConnectSourceCount = useMemo(
        () => Array.from(selectedNodeIds).filter(id => {
            const node = nodeById.get(id);
            return !!node && node.type !== NodeType.GROUP;
        }).length,
        [selectedNodeIds, nodeById]
    );
    const isBulkConnectMode = !!bulkConnectSourceIds && bulkConnectSourceIds.size > 0;
    const bulkHasAudioSource = useMemo(() => {
        if (!bulkConnectSourceIds) return false;
        return Array.from(bulkConnectSourceIds).some(id => nodeById.get(id)?.type === NodeType.AUDIO);
    }, [bulkConnectSourceIds, nodeById]);
    const isSelecting = dragMode === 'SELECT' || dragMode === 'DRAG_NODE';
    const [activeControlNodeId, setActiveControlNodeId] = useState<string | null>(null);
    const renderedNodeList = useMemo(() => {
        if (draggingNodeIds.size === 0) return visibleNodes;

        const dragging: NodeData[] = [];
        const others: NodeData[] = [];
        for (const node of visibleNodes) {
            if (draggingNodeIds.has(node.id)) dragging.push(node);
            else others.push(node);
        }
        if (dragging.length === 0) return visibleNodes;

        dragging.sort((a, b) => {
            if (a.type === NodeType.GROUP && b.type !== NodeType.GROUP) return -1;
            if (a.type !== NodeType.GROUP && b.type === NodeType.GROUP) return 1;
            return 0;
        });

        return [...others, ...dragging];
    }, [visibleNodes, draggingNodeIds]);

    useEffect(() => {
        if (!singleSelectedNodeId) {
            setActiveControlNodeId(null);
            return;
        }
        if (dragMode === 'PAN') {
            // Keep already-mounted controls stable during PAN (avoid unmount/remount hitch),
            // and cancel any pending mount timer so controls never mount mid-pan.
            setActiveControlNodeId(prev => (prev === singleSelectedNodeId ? prev : null));
            return;
        }
        if (dragMode !== 'NONE') {
            setActiveControlNodeId(null);
            return;
        }

        setActiveControlNodeId(prev => (prev === singleSelectedNodeId ? prev : null));

        const timer = window.setTimeout(() => {
            setActiveControlNodeId(singleSelectedNodeId);
        }, 120);

        return () => window.clearTimeout(timer);
    }, [singleSelectedNodeId, dragMode]);
    const stableUpdateNodeData = useStableCallback(updateNodeData);
    const stableHandleGenerate = useStableCallback(handleGenerate);
    const stableHandleCrop = useStableCallback(handleCrop);
    const stableHandleMaximize = useStableCallback(handleMaximize);
    const stableHandleDownload = useStableCallback(handleDownload);
    const stableHandleToolbarAction = useStableCallback(handleToolbarAction);
    const stableHandleUpload = useStableCallback(handleUpload);
    const stableDeleteNode = useStableCallback(deleteNode);
    const stableHandleNodeMouseDown = useStableCallback(handleNodeMouseDown);
    const stableHandleNodeTouchStart = useStableCallback(handleNodeTouchStart);
    const stableHandleNodeTouchEnd = useStableCallback(handleNodeTouchEnd);
    const stableHandleNodeClick = useStableCallback(handleNodeClick);
    const stableHandleNodeContextMenu = useStableCallback(handleNodeContextMenu);
    const stableHandleResizeStart = useStableCallback(handleResizeStart);
    const stableHandleConnectStart = useStableCallback(handleConnectStart);
    const stableHandleConnectTouchStart = useStableCallback(handleConnectTouchStart);
    const stableHandlePortMouseUp = useStableCallback(handlePortMouseUp);
    const stableHandleUpdatePortY = useCallback((nodeId: string, type: 'source' | 'target', ratio: number) => {
        stableUpdateNodeData(nodeId, type === 'source' ? { outputPortY: ratio } : { inputPortY: ratio });
    }, [stableUpdateNodeData]);
    const stableRemoveConnection = useStableCallback(removeConnection);
    const stableOnOpenAssetPicker = useStableCallback(onOpenAssetPicker);

    const connectHoverTargetId = useMemo(() => {
        if (dragMode !== 'CONNECT' || !tempConnection || connectionStartRef.current?.type !== 'source') {
            return null;
        }
        const sourceId = connectionStartRef.current.nodeId;
        const sourceNode = nodeById.get(sourceId);
        const droppedOnSource = !!(
            sourceNode &&
            tempConnection.x >= sourceNode.x &&
            tempConnection.x <= sourceNode.x + sourceNode.width &&
            tempConnection.y >= sourceNode.y &&
            tempConnection.y <= sourceNode.y + sourceNode.height
        );
        if (droppedOnSource) return null;

        for (let i = nodes.length - 1; i >= 0; i--) {
            const n = nodes[i];
            if (n.id === sourceId) continue;
            if (n.type === NodeType.GROUP || n.type === NodeType.ORIGINAL_IMAGE || n.type === NodeType.AUDIO) continue;
            if (sourceNode?.type === NodeType.AUDIO && n.type !== NodeType.TEXT_TO_VIDEO) continue;
            if (
                tempConnection.x >= n.x - 48 &&
                tempConnection.x <= n.x + n.width &&
                tempConnection.y >= n.y &&
                tempConnection.y <= n.y + n.height
            ) {
                const alreadyConnected = visibleConnections.some(c => c.sourceId === sourceId && c.targetId === n.id);
                return alreadyConnected ? null : n.id;
            }
        }
        return null;
    }, [dragMode, tempConnection, connectionStartRef, nodeById, nodes, visibleConnections]);

    return (
        <div
            ref={containerRef}
            className={`flex-1 relative overflow-hidden overscroll-none touch-none grid-pattern ${dragMode === 'PAN' ? 'cursor-grabbing' : 'cursor-grab'}`}
            style={{ backgroundColor: canvasBg, '--grid-color': isDark ? '#27272a' : '#E4E4E7' } as React.CSSProperties}
            onMouseDownCapture={handleMouseDownCapture}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onWheel={handleWheel}
            onContextMenu={handleCanvasContextMenu}
            onDoubleClick={handleCanvasDoubleClick}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
        >
            <NodeSpawnRippleLayer
                transform={transform}
                viewportSize={viewportSize}
                isDark={isDark}
                containerRef={containerRef}
            />

            <ConnectionsLayer
                connections={visibleConnections}
                nodeById={nodeById}
                transform={transform}
                selectedConnectionId={selectedConnectionId}
                selectedNodeIds={selectedNodeIds}
                isDark={isDark}
                dragMode={dragMode}
                connectionStartNodeId={connectionStartRef.current?.nodeId || null}
                tempConnection={tempConnection}
                containerRef={containerRef}
                viewportSize={viewportSize}
                trySelectConnectionRef={trySelectConnectionRef}
                onSelectConnection={setSelectedConnectionId}
                onRemoveConnection={removeConnection}
            />

            {alignmentGuides && (
                <div className="absolute inset-0 pointer-events-none z-[80]">
                    {alignmentGuides.vertical.map((x) => (
                        <div
                            key={`alignment-v-${x}`}
                            className={`absolute top-0 bottom-0 border-l border-dashed ${isDark ? 'border-lime-300/80' : 'border-lime-600/75'}`}
                            style={{ left: transform.x + x * transform.k }}
                        />
                    ))}
                    {alignmentGuides.horizontal.map((y) => (
                        <div
                            key={`alignment-h-${y}`}
                            className={`absolute left-0 right-0 border-t border-dashed ${isDark ? 'border-lime-300/80' : 'border-lime-600/75'}`}
                            style={{ top: transform.y + y * transform.k }}
                        />
                    ))}
                </div>
            )}

            {/* Canvas Content - Nodes */}
            <div
                className="absolute origin-top-left"
                style={{
                    transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.k})`,
                }}
            >
                {/* Nodes */}
                {renderedNodeList.map(node => {
                    const isNodeSelected = selectedNodeIds.has(node.id);
                    const isBulkTarget =
                        isBulkConnectMode &&
                        !selectedNodeIds.has(node.id) &&
                        node.type !== NodeType.ORIGINAL_IMAGE &&
                        node.type !== NodeType.GROUP &&
                        node.type !== NodeType.AUDIO &&
                        (!bulkHasAudioSource || node.type === NodeType.TEXT_TO_VIDEO);
                    return (
                        <CanvasNodeItem
                            key={node.id}
                            node={node}
                            selected={isNodeSelected}
                            bulkConnectTarget={isBulkTarget}
                            connectHoverTarget={connectHoverTargetId === node.id}
                            showControls={activeControlNodeId === node.id}
                            inputs={getInputImages(node.id)}
                            isDark={isDark}
                            isSelecting={isSelecting && isNodeSelected}
                            updateNodeData={stableUpdateNodeData}
                            handleGenerate={stableHandleGenerate}
                            handleCrop={stableHandleCrop}
                            handleMaximize={stableHandleMaximize}
                            handleDownload={stableHandleDownload}
                            handleToolbarAction={stableHandleToolbarAction}
                            handleUpload={stableHandleUpload}
                            deleteNode={stableDeleteNode}
                            removeConnection={stableRemoveConnection}
                            onOpenAssetPicker={stableOnOpenAssetPicker}
                            setPreviewMedia={setPreviewMedia}
                            handleNodeMouseDown={stableHandleNodeMouseDown}
                            handleNodeTouchStart={stableHandleNodeTouchStart}
                            handleNodeTouchEnd={stableHandleNodeTouchEnd}
                            handleNodeClick={stableHandleNodeClick}
                            handleNodeContextMenu={stableHandleNodeContextMenu}
                            handleResizeStart={stableHandleResizeStart}
                            handleConnectStart={stableHandleConnectStart}
                            handleConnectTouchStart={stableHandleConnectTouchStart}
                            handlePortMouseUp={stableHandlePortMouseUp}
                            handleUpdatePortY={stableHandleUpdatePortY}
                            scale={transform.k}
                        />
                    );
                })}

                {/* Suggested Nodes */}
                {suggestedNodes
                    .filter(node => node.id !== connectHoverTargetId)
                    .map(node => (
                    <div
                        key={`suggest-${node.id}`}
                        className="absolute border-2 border-dashed border-lime-500/50 rounded-xl pointer-events-none"
                        style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                    />
                ))}
            </div>

            {/* Selection Box */}
            {selectionBox && (
                <div
                    className="absolute border border-lime-500 bg-lime-500/10 pointer-events-none"
                    style={{ left: selectionBox.x, top: selectionBox.y, width: selectionBox.w, height: selectionBox.h }}
                />
            )}

            {/* Zoom Controls + Minimap */}
            <div className="absolute bottom-24 right-6 md:bottom-6 flex flex-col-reverse items-end gap-3 z-[100] pointer-events-none transition-all duration-300">
                <div className={`flex items-center gap-3 px-3 py-1.5 rounded-full shadow-lg pointer-events-auto border backdrop-blur-md ${isDark ? 'bg-[#1A1D21]/90 border-zinc-700 text-gray-300' : 'bg-white/90 border-gray-200 text-gray-600'}`}>
                    <button
                        onClick={() => setShowMinimap(!showMinimap)}
                        onTouchEnd={(e: React.TouchEvent) => { e.preventDefault(); e.stopPropagation(); setShowMinimap(!showMinimap); }}
                        className={`hidden md:block p-1 rounded-full transition-colors ${isDark ? 'hover:bg-zinc-700 text-gray-400 hover:text-white' : 'hover:bg-gray-100 text-gray-500 hover:text-black'} ${showMinimap ? (isDark ? 'text-lime-400' : 'text-lime-600') : ''}`}
                        title={showMinimap ? "Hide Minimap" : "Show Minimap"}
                    >
                        <Icons.Map size={16} />
                    </button>
                    <div className={`hidden md:block w-px h-4 ${isDark ? 'bg-zinc-700' : 'bg-gray-200'}`}></div>
                    <button
                        onClick={handleResetZoom}
                        onTouchEnd={(e: React.TouchEvent) => { e.preventDefault(); e.stopPropagation(); handleResetZoom(); }}
                        className={`p-1 rounded-full transition-colors ${isDark ? 'hover:bg-zinc-700 text-gray-400 hover:text-white' : 'hover:bg-gray-100 text-gray-500 hover:text-black'}`}
                        title="Reset Zoom (100%)"
                    >
                        <Icons.Maximize2 size={16} />
                    </button>
                    <input
                        type="range"
                        min="0.2"
                        max="2.5"
                        step="0.05"
                        value={transform.k}
                        onChange={handleZoom}
                        className={`w-20 cursor-pointer canvas-zoom-slider ${isDark ? 'canvas-zoom-slider-dark' : 'canvas-zoom-slider-light'}`}
                        style={{
                            touchAction: 'auto',
                            '--slider-progress': `${Math.min(100, Math.max(0, ((transform.k - 0.2) / 2.3) * 100))}%`,
                        } as React.CSSProperties}
                    />
                    <span className={`text-xs font-mono w-8 text-right ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{Math.round(transform.k * 100)}%</span>
                </div>

                {showMinimap && (
                    <div className="pointer-events-auto hidden md:block">
                        <Minimap nodes={nodes} transform={transform} viewportSize={viewportSize} isDark={isDark} onNavigate={handleNavigate} />
                    </div>
                )}
            </div>

            {/* Group Toolbar */}
            {showGroupToolbar && groupToolbarPos && (
                <GroupToolbar
                    position={groupToolbarPos}
                    isDark={isDark}
                    currentColor={nextGroupColor}
                    showColorPicker={showColorPicker}
                    singleGroupSelected={!!singleGroupSelected}
                    canBulkConnect={isMultiSelect && bulkConnectSourceCount > 0}
                    isBulkConnectMode={isBulkConnectMode}
                    onToggleColorPicker={() => setShowColorPicker(!showColorPicker)}
                    onColorChange={handleGroupColorChange}
                    onGroup={handleGroupSelection}
                    onUngroup={handleUngroup}
                    onBulkConnect={() => {
                        if (bulkConnectSourceCount <= 0) return;
                        setBulkConnectSourceIds(prev => (
                            prev && prev.size > 0
                                ? null
                                : new Set(
                                    Array.from(selectedNodeIds).filter(id => {
                                        const node = nodeById.get(id);
                                        return !!node && node.type !== NodeType.GROUP;
                                    })
                                )
                        ));
                    }}
                />
            )}

            {isBulkConnectMode && groupToolbarPos && (
                <div
                    className="absolute z-[160] pointer-events-none"
                    style={{ left: groupToolbarPos.x, top: groupToolbarPos.y - 18, transform: 'translate(-50%, -100%)' }}
                >
                    <div className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shadow-lg border backdrop-blur-md whitespace-nowrap ${
                        isDark ? 'bg-[#1A1D21]/95 border-lime-500/35 text-lime-100' : 'bg-white/95 border-lime-200 text-lime-700'
                    }`}>
                        点目标节点，连接 {bulkConnectSourceIds?.size || 0} 个已选节点。按 Esc 或点空白取消。
                    </div>
                </div>
            )}
        </div>
    );
};

export const CanvasArea = React.memo(CanvasAreaComponent, (prev, next) => {
    if (prev.transform !== next.transform) return false;
    if (prev.visibleNodes !== next.visibleNodes) return false;
    if (prev.visibleConnections !== next.visibleConnections) return false;
    if (prev.selectedNodeIds !== next.selectedNodeIds) return false;
    if (prev.bulkConnectSourceIds !== next.bulkConnectSourceIds) return false;
    if (prev.draggingNodeIds !== next.draggingNodeIds) return false;
    if (prev.selectedConnectionId !== next.selectedConnectionId) return false;
    if (prev.dragMode !== next.dragMode) return false;
    if (prev.tempConnection !== next.tempConnection) return false;
    if (prev.alignmentGuides !== next.alignmentGuides) return false;
    if (prev.suggestedNodes !== next.suggestedNodes) return false;
    if (prev.selectionBox !== next.selectionBox) return false;
    if (prev.showMinimap !== next.showMinimap) return false;
    if (prev.showColorPicker !== next.showColorPicker) return false;
    if (prev.nextGroupColor !== next.nextGroupColor) return false;
    if (prev.viewportSize !== next.viewportSize) return false;
    if (prev.canvasBg !== next.canvasBg) return false;
    if (prev.isDark !== next.isDark) return false;
    if (prev.nodeById !== next.nodeById) return false;
    return true;
});
