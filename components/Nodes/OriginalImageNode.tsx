import React from 'react';
import { NodeData } from '../../types';
import { Icons } from '../Icons';
import { EditableTitle } from './Shared/NodeComponents';
import { MediaStack } from './Shared/MediaStack';

interface OriginalImageNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onCrop?: (id: string) => void;
  onMaximize?: (id: string, media?: { url: string; type: 'image' | 'video' }) => void;
  onDownload?: (id: string) => void;
  onUploadToAssetLibrary?: (id: string) => void;
  onDelete?: (id: string) => void;
  onUpload?: (id: string) => void;
  isDark?: boolean;
  selected?: boolean;
}

export const OriginalImageNode: React.FC<OriginalImageNodeProps> = ({
    data, updateData, onCrop, onMaximize, onDownload, onUploadToAssetLibrary, onDelete, onUpload, isDark = true, selected
}) => {
    const overlayToolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/50 border-black/5 text-gray-600';
    const canUploadToAssetLibrary = !!(data.videoSrc || data.imageSrc || data.originalImageSrc);
    const isUploadingAsset = !!data.isUploadingAsset;

    return (
        <>
          <div className="absolute bottom-full left-0 w-full mb-2 flex items-center justify-between pointer-events-auto" onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
              <EditableTitle title={data.title} onUpdate={(t) => updateData(data.id, { title: t })} isDark={isDark} />
              <div className={`flex gap-1 backdrop-blur-md rounded-lg p-1 border ${overlayToolbarBg}`} data-interactive="true">
                      <button title="Crop" className={`p-1 rounded transition-colors ${!data.imageSrc && !data.originalImageSrc ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-gray-300 cursor-not-allowed') : (isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black')}`} onClick={(e) => { e.stopPropagation(); if (data.imageSrc || data.originalImageSrc) onCrop?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); if (data.imageSrc || data.originalImageSrc) onCrop?.(data.id); }} disabled={!data.imageSrc && !data.originalImageSrc} data-interactive="true"><Icons.Crop size={12} className="cursor-pointer"/></button>
                      <button title="Maximize" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onMaximize?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onMaximize?.(data.id); }} data-interactive="true"><Icons.Maximize2 size={12} className="cursor-pointer"/></button>
                      <button title="Download" className={`p-1 rounded transition-colors ${isDark ? 'hover:bg-zinc-800 hover:text-white' : 'hover:bg-gray-200 hover:text-black'}`} onClick={(e) => { e.stopPropagation(); onDownload?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDownload?.(data.id); }} data-interactive="true"><Icons.Download size={12} className="cursor-pointer"/></button>
                      <button title={isUploadingAsset ? "Uploading..." : "Upload Asset"} className={`p-1 rounded transition-colors ${(isUploadingAsset || !canUploadToAssetLibrary) ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-gray-300 cursor-not-allowed') : (isDark ? 'hover:bg-zinc-800 hover:text-cyan-300 text-zinc-300' : 'hover:bg-gray-200 hover:text-cyan-600 text-gray-500')}`} onClick={(e) => { e.stopPropagation(); if (!isUploadingAsset && canUploadToAssetLibrary) onUploadToAssetLibrary?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); if (!isUploadingAsset && canUploadToAssetLibrary) onUploadToAssetLibrary?.(data.id); }} disabled={isUploadingAsset || !canUploadToAssetLibrary} data-interactive="true">{isUploadingAsset ? <Icons.Loader2 size={12} className="cursor-pointer animate-spin"/> : <Icons.Album size={12} className="cursor-pointer"/>}</button>
                      <button title="Delete" className={`p-1 rounded transition-colors text-red-400 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-200'}`} onClick={(e) => { e.stopPropagation(); onDelete?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDelete?.(data.id); }} data-interactive="true"><Icons.Trash2 size={12} className="cursor-pointer"/></button>
              </div>
          </div>
          
          <div className={`w-full h-full relative group rounded-xl border ${isDark ? 'border-zinc-800 bg-black' : 'border-gray-200 bg-white'} shadow-lg ${data.isStackOpen ? 'overflow-visible' : 'overflow-hidden'}`}>
              {(data.imageSrc || data.videoSrc) ? (
                  <MediaStack 
                      data={data} 
                      updateData={updateData} 
                      currentSrc={data.videoSrc || data.imageSrc} 
                      type={data.videoSrc ? 'video' : 'image'} 
                      onMaximize={onMaximize} 
                      isDark={isDark}
                      selected={selected}
                  />
              ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-zinc-600 gap-3">
                      <div className={`w-16 h-16 rounded-full border flex items-center justify-center cursor-pointer transition-all shadow-lg group/icon ${isDark ? 'bg-zinc-900 border-zinc-700 hover:bg-zinc-800' : 'bg-gray-50 border-gray-200 hover:bg-gray-100'} hover:text-cyan-400 hover:border-cyan-500/50`} onClick={(e) => { e.stopPropagation(); if (onUpload) onUpload(data.id); }} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); if (onUpload) onUpload(data.id); }} data-interactive="true">
                          <Icons.Upload size={28} className={`transition-colors ${isDark ? 'text-zinc-500 group-hover/icon:text-cyan-400' : 'text-gray-400 group-hover/icon:text-cyan-500'}`}/>
                      </div>
                      <span className={`text-[11px] font-medium select-none ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Click icon to Upload</span>
                  </div>
              )}
          </div>
        </>
    );
};
