import { Connection, NodeData, NodeType } from '../types';

export const DEFAULT_NODE_GAP = 40;
export const DEFAULT_LAYOUT_GAP_X = 120;
export const DEFAULT_LAYOUT_GAP_Y = 60;
export const GROUP_PADDING = 40;

export interface LayoutRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const rectsOverlap = (a: LayoutRect, b: LayoutRect, gap = DEFAULT_NODE_GAP): boolean => {
    return (
        a.x < b.x + b.width + gap &&
        a.x + a.width + gap > b.x &&
        a.y < b.y + b.height + gap &&
        a.y + a.height + gap > b.y
    );
};

export interface FindPositionOptions {
    gap?: number;
    excludeNodeId?: string;
    allowOverlap?: boolean;
}

export const findNonOverlappingPosition = (
    existingNodes: NodeData[],
    candidate: { x: number; y: number; width: number; height: number; type: NodeType },
    options?: FindPositionOptions,
): { x: number; y: number; adjusted: boolean } => {
    const startX = Math.round(candidate.x);
    const startY = Math.round(candidate.y);

    if (options?.allowOverlap) {
        return { x: startX, y: startY, adjusted: false };
    }

    const gap = Number.isFinite(options?.gap) ? Math.max(0, Number(options?.gap)) : DEFAULT_NODE_GAP;
    const isGroup = candidate.type === NodeType.GROUP;
    const obstacles = existingNodes.filter((node) => {
        if (options?.excludeNodeId && node.id === options.excludeNodeId) return false;
        return isGroup ? node.type === NodeType.GROUP : node.type !== NodeType.GROUP;
    });

    if (obstacles.length === 0) {
        return { x: startX, y: startY, adjusted: false };
    }

    const hasCollision = (x: number, y: number): NodeData[] => {
        const rect: LayoutRect = { x, y, width: candidate.width, height: candidate.height };
        return obstacles.filter((obs) => rectsOverlap(rect, obs, gap));
    };

    if (hasCollision(startX, startY).length === 0) {
        return { x: startX, y: startY, adjusted: false };
    }

    let curX = startX;
    let curY = startY;
    const maxRowX = startX + 4 * (Math.max(candidate.width, 320) + gap);
    let rowMinBottom = Infinity;

    for (let step = 0; step < 200; step++) {
        const hits = hasCollision(curX, curY);
        if (hits.length === 0) {
            return { x: Math.round(curX), y: Math.round(curY), adjusted: true };
        }

        const maxRight = Math.max(...hits.map((obs) => obs.x + obs.width));
        const minBottom = Math.min(...hits.map((obs) => obs.y + obs.height));
        rowMinBottom = Math.min(rowMinBottom, minBottom);

        const nextX = maxRight + gap;
        if (nextX <= maxRowX) {
            curX = nextX;
        } else {
            curX = startX;
            curY = (Number.isFinite(rowMinBottom) ? rowMinBottom : curY + candidate.height) + gap;
            rowMinBottom = Infinity;
        }
    }

    const maxAllRight = Math.max(...obstacles.map((obs) => obs.x + obs.width));
    return { x: Math.round(maxAllRight + gap), y: startY, adjusted: true };
};

export interface AutoLayoutOptions {
    nodeIds?: string[];
    direction?: 'LR' | 'TB';
    gapX?: number;
    gapY?: number;
    startX?: number;
    startY?: number;
}

export interface AutoLayoutResult {
    positions: Map<string, { x: number; y: number }>;
    groupUpdates: Map<string, LayoutRect>;
    movedCount: number;
    updatedGroupsCount: number;
    layers: number;
}

const ROLE_ORDER: Record<string, number> = {
    [NodeType.ORIGINAL_IMAGE]: 0,
    [NodeType.AUDIO]: 1,
    [NodeType.CREATIVE_DESC]: 2,
    [NodeType.TEXT_TO_IMAGE]: 3,
    [NodeType.TEXT_TO_VIDEO]: 4,
    [NodeType.GROUP]: 5,
};

const compareByOriginalPos = (a: NodeData, b: NodeData): number => {
    if (a.y !== b.y) return a.y - b.y;
    if (a.x !== b.x) return a.x - b.x;
    return a.id.localeCompare(b.id);
};

export const computeAutoLayout = (
    nodes: NodeData[],
    connections: Connection[],
    options?: AutoLayoutOptions,
): AutoLayoutResult => {
    const direction = options?.direction === 'TB' ? 'TB' : 'LR';
    const gapX = Number.isFinite(options?.gapX) ? Math.max(20, Number(options?.gapX)) : DEFAULT_LAYOUT_GAP_X;
    const gapY = Number.isFinite(options?.gapY) ? Math.max(20, Number(options?.gapY)) : DEFAULT_LAYOUT_GAP_Y;

    const nonGroupNodes = nodes.filter((n) => n.type !== NodeType.GROUP);
    const requestedSet = Array.isArray(options?.nodeIds) && options.nodeIds.length > 0
        ? new Set(options.nodeIds.map((id) => String(id)))
        : null;
    const targets = requestedSet
        ? nonGroupNodes.filter((n) => requestedSet.has(n.id))
        : nonGroupNodes;

    const positions = new Map<string, { x: number; y: number }>();
    const groupUpdates = new Map<string, LayoutRect>();

    if (targets.length === 0) {
        return { positions, groupUpdates, movedCount: 0, updatedGroupsCount: 0, layers: 0 };
    }

    const targetById = new Map(targets.map((n) => [n.id, n]));
    const baseX = Number.isFinite(options?.startX)
        ? Math.round(Number(options?.startX))
        : Math.round(Math.min(...targets.map((n) => n.x)));
    const baseY = Number.isFinite(options?.startY)
        ? Math.round(Number(options?.startY))
        : Math.round(Math.min(...targets.map((n) => n.y)));

    // Capture pre-layout group membership for all non-group nodes.
    const groups = nodes.filter((n) => n.type === NodeType.GROUP);
    const groupMembers = new Map<string, string[]>();
    for (const group of groups) {
        const members: string[] = [];
        for (const node of nonGroupNodes) {
            const cx = node.x + node.width / 2;
            const cy = node.y + node.height / 2;
            if (
                cx >= group.x &&
                cx <= group.x + group.width &&
                cy >= group.y &&
                cy <= group.y + group.height
            ) {
                members.push(node.id);
            }
        }
        if (members.length > 0) {
            groupMembers.set(group.id, members);
        }
    }

    // Build undirected + directed adjacency among target nodes.
    const undirected = new Map<string, Set<string>>();
    const outgoing = new Map<string, string[]>();
    const incoming = new Map<string, string[]>();
    for (const node of targets) {
        undirected.set(node.id, new Set());
        outgoing.set(node.id, []);
        incoming.set(node.id, []);
    }

    const seenEdges = new Set<string>();
    for (const conn of connections) {
        if (!targetById.has(conn.sourceId) || !targetById.has(conn.targetId)) continue;
        if (conn.sourceId === conn.targetId) continue;
        const edgeKey = `${conn.sourceId}::${conn.targetId}`;
        if (seenEdges.has(edgeKey)) continue;
        seenEdges.add(edgeKey);
        undirected.get(conn.sourceId)!.add(conn.targetId);
        undirected.get(conn.targetId)!.add(conn.sourceId);
        outgoing.get(conn.sourceId)!.push(conn.targetId);
        incoming.get(conn.targetId)!.push(conn.sourceId);
    }

    // Partition into weakly connected components.
    const visited = new Set<string>();
    const components: NodeData[][] = [];
    const isolated: NodeData[] = [];

    for (const node of targets) {
        if (visited.has(node.id)) continue;
        const comp: NodeData[] = [];
        const queue = [node.id];
        visited.add(node.id);

        while (queue.length > 0) {
            const curId = queue.shift()!;
            comp.push(targetById.get(curId)!);
            for (const neighborId of undirected.get(curId)!) {
                if (!visited.has(neighborId)) {
                    visited.add(neighborId);
                    queue.push(neighborId);
                }
            }
        }

        if (comp.length >= 2) {
            components.push(comp);
        } else {
            isolated.push(comp[0]);
        }
    }

    // Order components consistently by their top-left origin.
    components.sort((a, b) => {
        const aMinY = Math.min(...a.map((n) => n.y));
        const bMinY = Math.min(...b.map((n) => n.y));
        if (aMinY !== bMinY) return aMinY - bMinY;
        const aMinX = Math.min(...a.map((n) => n.x));
        const bMinX = Math.min(...b.map((n) => n.x));
        return aMinX - bMinX;
    });

    let maxLayerCount = isolated.length > 0 ? 1 : 0;
    let cursorX = baseX;
    let cursorY = baseY;
    let maxUsedBottom = baseY;

    for (const comp of components) {
        const compSet = new Set(comp.map((n) => n.id));
        const inDegree = new Map<string, number>();
        const layerOf = new Map<string, number>();

        for (const node of comp) {
            const parents = (incoming.get(node.id) || []).filter((p) => compSet.has(p));
            inDegree.set(node.id, parents.length);
            layerOf.set(node.id, 0);
        }

        // Kahn topological sort with longest-path layering.
        const topoQueue = comp
            .filter((n) => (inDegree.get(n.id) || 0) === 0)
            .sort(compareByOriginalPos)
            .map((n) => n.id);
        const processed = new Set<string>();

        while (topoQueue.length > 0) {
            const u = topoQueue.shift()!;
            processed.add(u);
            const uLayer = layerOf.get(u) || 0;
            for (const v of outgoing.get(u) || []) {
                if (!compSet.has(v)) continue;
                layerOf.set(v, Math.max(layerOf.get(v) || 0, uLayer + 1));
                const nextDeg = (inDegree.get(v) || 0) - 1;
                inDegree.set(v, nextDeg);
                if (nextDeg === 0) {
                    topoQueue.push(v);
                }
            }
        }

        // Place any cycle nodes cleanly in a layer after acyclic layers.
        const remaining = comp.filter((n) => !processed.has(n.id)).sort(compareByOriginalPos);
        if (remaining.length > 0) {
            const acyclicMax = processed.size > 0
                ? Math.max(...Array.from(processed).map((id) => layerOf.get(id) || 0))
                : -1;
            for (const node of remaining) {
                layerOf.set(node.id, acyclicMax + 1);
            }
        }

        const compMaxLayer = Math.max(...comp.map((n) => layerOf.get(n.id) || 0));
        maxLayerCount = Math.max(maxLayerCount, compMaxLayer + 1);

        const layersList: NodeData[][] = Array.from({ length: compMaxLayer + 1 }, () => []);
        for (const node of comp) {
            layersList[layerOf.get(node.id) || 0].push(node);
        }

        if (direction === 'LR') {
            const colWidths = layersList.map((layerNodes) =>
                Math.max(...layerNodes.map((n) => n.width)),
            );
            const colXs: number[] = [];
            let xAcc = baseX;
            for (let l = 0; l < layersList.length; l++) {
                colXs.push(xAcc);
                xAcc += colWidths[l] + gapX;
            }

            let compMaxBottom = cursorY;
            for (let l = 0; l < layersList.length; l++) {
                const layerNodes = layersList[l];
                layerNodes.sort((a, b) => {
                    const baryA = getParentBarycenter(a, incoming.get(a.id) || [], positions, targetById, 'y');
                    const baryB = getParentBarycenter(b, incoming.get(b.id) || [], positions, targetById, 'y');
                    if (baryA !== baryB) return baryA - baryB;
                    return compareByOriginalPos(a, b);
                });

                let yAcc = cursorY;
                for (const node of layerNodes) {
                    const x = Math.round(colXs[l]);
                    const y = Math.round(yAcc);
                    positions.set(node.id, { x, y });
                    yAcc += node.height + gapY;
                    compMaxBottom = Math.max(compMaxBottom, y + node.height);
                }
            }

            cursorY = Math.round(compMaxBottom + gapY * 1.5);
            maxUsedBottom = Math.max(maxUsedBottom, compMaxBottom);
        } else {
            const rowHeights = layersList.map((layerNodes) =>
                Math.max(...layerNodes.map((n) => n.height)),
            );
            const rowYs: number[] = [];
            let yAcc = baseY;
            for (let l = 0; l < layersList.length; l++) {
                rowYs.push(yAcc);
                yAcc += rowHeights[l] + gapY;
            }

            let compMaxRight = cursorX;
            for (let l = 0; l < layersList.length; l++) {
                const layerNodes = layersList[l];
                layerNodes.sort((a, b) => {
                    const baryA = getParentBarycenter(a, incoming.get(a.id) || [], positions, targetById, 'x');
                    const baryB = getParentBarycenter(b, incoming.get(b.id) || [], positions, targetById, 'x');
                    if (baryA !== baryB) return baryA - baryB;
                    return compareByOriginalPos(a, b);
                });

                let xAcc = cursorX;
                for (const node of layerNodes) {
                    const x = Math.round(xAcc);
                    const y = Math.round(rowYs[l]);
                    positions.set(node.id, { x, y });
                    xAcc += node.width + gapX;
                    compMaxRight = Math.max(compMaxRight, x + node.width);
                    maxUsedBottom = Math.max(maxUsedBottom, y + node.height);
                }
            }

            cursorX = Math.round(compMaxRight + gapX * 1.5);
        }
    }

    // Place isolated nodes in a neat 4-column grid below connected components.
    if (isolated.length > 0) {
        isolated.sort((a, b) => {
            const roleA = ROLE_ORDER[a.type] ?? 5;
            const roleB = ROLE_ORDER[b.type] ?? 5;
            if (roleA !== roleB) return roleA - roleB;
            return compareByOriginalPos(a, b);
        });

        const cols = Math.min(4, isolated.length);
        const rows = Math.ceil(isolated.length / cols);
        const colWidths = Array.from({ length: cols }, () => 0);
        const rowHeights = Array.from({ length: rows }, () => 0);

        isolated.forEach((node, idx) => {
            const r = Math.floor(idx / cols);
            const c = idx % cols;
            colWidths[c] = Math.max(colWidths[c], node.width);
            rowHeights[r] = Math.max(rowHeights[r], node.height);
        });

        const gridStartY = components.length > 0
            ? (direction === 'LR' ? cursorY : Math.round(maxUsedBottom + gapY * 1.5))
            : baseY;

        const colXs: number[] = [];
        let xAcc = baseX;
        for (let c = 0; c < cols; c++) {
            colXs.push(xAcc);
            xAcc += colWidths[c] + gapX;
        }

        const rowYs: number[] = [];
        let yAcc = gridStartY;
        for (let r = 0; r < rows; r++) {
            rowYs.push(yAcc);
            yAcc += rowHeights[r] + gapY;
        }

        isolated.forEach((node, idx) => {
            const r = Math.floor(idx / cols);
            const c = idx % cols;
            positions.set(node.id, {
                x: Math.round(colXs[c]),
                y: Math.round(rowYs[r]),
            });
        });
    }

    // Refit any groups whose members moved.
    const allNonGroupById = new Map(nonGroupNodes.map((n) => [n.id, n]));
    for (const [groupId, memberIds] of groupMembers.entries()) {
        const hasMovedMember = memberIds.some((id) => positions.has(id));
        if (!hasMovedMember) continue;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (const memberId of memberIds) {
            const node = allNonGroupById.get(memberId);
            if (!node) continue;
            const pos = positions.get(memberId);
            const nx = pos ? pos.x : node.x;
            const ny = pos ? pos.y : node.y;
            minX = Math.min(minX, nx);
            minY = Math.min(minY, ny);
            maxX = Math.max(maxX, nx + node.width);
            maxY = Math.max(maxY, ny + node.height);
        }

        if (Number.isFinite(minX)) {
            groupUpdates.set(groupId, {
                x: Math.round(minX - GROUP_PADDING),
                y: Math.round(minY - GROUP_PADDING),
                width: Math.round(maxX - minX + GROUP_PADDING * 2),
                height: Math.round(maxY - minY + GROUP_PADDING * 2),
            });
        }
    }

    return {
        positions,
        groupUpdates,
        movedCount: positions.size,
        updatedGroupsCount: groupUpdates.size,
        layers: maxLayerCount,
    };
};

function getParentBarycenter(
    node: NodeData,
    parentIds: string[],
    positions: Map<string, { x: number; y: number }>,
    targetById: Map<string, NodeData>,
    axis: 'x' | 'y',
): number {
    const coords: number[] = [];
    for (const parentId of parentIds) {
        const pos = positions.get(parentId);
        const parentNode = targetById.get(parentId);
        if (!pos || !parentNode) continue;
        coords.push(
            axis === 'y'
                ? pos.y + parentNode.height / 2
                : pos.x + parentNode.width / 2,
        );
    }
    if (coords.length === 0) {
        return axis === 'y' ? node.y + node.height / 2 : node.x + node.width / 2;
    }
    return coords.reduce((sum, val) => sum + val, 0) / coords.length;
}
