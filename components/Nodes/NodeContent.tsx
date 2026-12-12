
import React, { memo } from 'react';
import { NodeData, NodeInputMedia, NodeType } from '../../types';
import { TextToImageNode } from './TextToImageNode';
import { TextToVideoNode } from './TextToVideoNode';
import { OriginalImageNode } from './OriginalImageNode';
import { CreativeDescNode } from './CreativeDescNode';
import { GroupNode } from './GroupNode';
import { AudioNode } from './AudioNode';

interface NodeContentProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onGenerate: (id: string, overrides?: Partial<NodeData>) => void;
  selected?: boolean;
  showControls?: boolean;
  inputs?: NodeInputMedia[];
  onRemoveInput?: (connectionId: string) => void;
  onOpenAssetPicker?: (nodeId: string) => void;
  onCrop?: (id: string) => void;
  onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void;
  onDownload?: (id: string) => void;
  onUploadToAssetLibrary?: (id: string) => void;
  onToolbarAction?: (nodeId: string, action: string) => void;
  onUpload?: (nodeId: string) => void;
  isSelecting?: boolean;
  onDelete?: (id: string) => void;
  isDark?: boolean;
}

const NodeContentComponent: React.FC<NodeContentProps> = (props) => {
    const { data } = props;

    switch (data.type) {
        case NodeType.TEXT_TO_IMAGE:
            return <TextToImageNode {...props} />;
        case NodeType.TEXT_TO_VIDEO:
            return <TextToVideoNode {...props} />;
        case NodeType.AUDIO:
            return <AudioNode {...props} />;
        case NodeType.ORIGINAL_IMAGE:
            return <OriginalImageNode {...props} />;
        case NodeType.CREATIVE_DESC:
            return <CreativeDescNode {...props} />;
        case NodeType.GROUP:
            return <GroupNode {...props} />;
        default:
            return null;
    }
};

export const NodeContent = memo(NodeContentComponent, (prev, next) => {
    if (prev.isSelecting !== next.isSelecting) return false;
    if (prev.isDark !== next.isDark) return false;
    
    // Check Inputs
    if (prev.inputs !== next.inputs) {
         if (prev.inputs?.length !== next.inputs?.length) return false;
         if (prev.inputs && next.inputs) { 
             for (let i = 0; i < prev.inputs.length; i++) { 
                if (prev.inputs[i].src !== next.inputs[i].src ||
                    prev.inputs[i].isVideo !== next.inputs[i].isVideo ||
                    prev.inputs[i].isAudio !== next.inputs[i].isAudio ||
                    prev.inputs[i].sourceNodeId !== next.inputs[i].sourceNodeId ||
                    prev.inputs[i].connectionId !== next.inputs[i].connectionId ||
                    prev.inputs[i].audioFile !== next.inputs[i].audioFile ||
                    prev.inputs[i].audioUrlExpiresAt !== next.inputs[i].audioUrlExpiresAt) return false;
             } 
         }
    }
    
    // Check Selection/Visibility State
    if (prev.selected !== next.selected || prev.showControls !== next.showControls) return false;

    // Check Data *Excluding* X/Y to prevent re-renders on drag
    if (prev.data === next.data) return true;
    
    const keys = Object.keys(prev.data) as (keyof NodeData)[];
    // Check if keys length changed (rare but possible)
    if (keys.length !== Object.keys(next.data).length) return false;

    for (const key of keys) {
        if (key === 'x' || key === 'y') continue;
        if (prev.data[key] !== next.data[key]) return false;
    }
    
    return true;
});
