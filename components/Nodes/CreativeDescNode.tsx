import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NodeData } from '../../types';
import { Icons } from '../Icons';
import { EditableTitle } from './Shared/NodeComponents';

const normalizePromptInput = (value: string): string =>
    String(value || '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');

interface CreativeDescNodeProps {
  data: NodeData;
  updateData: (id: string, updates: Partial<NodeData>) => void;
  onGenerate: (id: string, overrides?: Partial<NodeData>) => void;
  onDelete?: (id: string) => void;
  selected?: boolean;
  showControls?: boolean;
  isDark?: boolean;
}

export const CreativeDescNode: React.FC<CreativeDescNodeProps> = ({
    data, updateData, onGenerate, onDelete, selected, showControls, isDark = true
}) => {
    const isSelectedAndStable = selected;

    const containerBg = isDark ? 'bg-[#18181B]' : 'bg-white';
    const overlayToolbarBg = isDark ? 'bg-black/50 border-white/5 text-gray-400' : 'bg-white/50 border-black/5 text-gray-600';
    const containerBorder = selected 
        ? 'border-lime-500 shadow-[0_0_0_1px_rgba(132,204,22,1)]' 
        : (isDark ? 'border-zinc-800' : 'border-gray-200');
    const controlPanelBg = isDark ? 'bg-[#18181B] border-zinc-700/80' : 'bg-white border-gray-200';
    const inputBg = isDark ? 'bg-zinc-900/50 hover:bg-zinc-900 border-transparent focus:border-zinc-700/50 text-zinc-200 placeholder-zinc-600' : 'bg-gray-50 hover:bg-gray-100 border-gray-200 focus:border-gray-300 text-gray-900 placeholder-gray-400';
    const [promptDraft, setPromptDraft] = useState(() => normalizePromptInput(data.prompt || ''));
    const promptDraftRef = useRef(promptDraft);

    const commitPromptToNode = useCallback((nextPrompt?: string) => {
        const normalizedValue = normalizePromptInput(nextPrompt ?? promptDraftRef.current);
        promptDraftRef.current = normalizedValue;
        setPromptDraft(prev => (prev === normalizedValue ? prev : normalizedValue));
        updateData(data.id, { prompt: normalizedValue });
        return normalizedValue;
    }, [data.id, updateData]);

    useEffect(() => {
        promptDraftRef.current = promptDraft;
    }, [promptDraft]);

    useEffect(() => {
        const normalizedExternalPrompt = normalizePromptInput(data.prompt || '');
        if (normalizedExternalPrompt === promptDraftRef.current) {
            return;
        }
        setPromptDraft(normalizedExternalPrompt);
        promptDraftRef.current = normalizedExternalPrompt;
    }, [data.prompt]);

    useEffect(() => {
        if (!selected || !showControls) {
            commitPromptToNode();
        }
    }, [commitPromptToNode, selected, showControls]);

    const handlePromptChange = useCallback((value: string) => {
        const normalizedValue = normalizePromptInput(value);
        setPromptDraft(normalizedValue);
        promptDraftRef.current = normalizedValue;
    }, []);

    const triggerGenerate = useCallback(() => {
        if (data.isLoading) return;
        commitPromptToNode();
        window.setTimeout(() => onGenerate(data.id), 0);
    }, [commitPromptToNode, data.id, data.isLoading, onGenerate]);

    return (
        <>
          <div className="absolute bottom-full left-0 w-full mb-2 flex items-center justify-between pointer-events-auto" onMouseDown={(e) => e.stopPropagation()} data-interactive="true">
              <EditableTitle title={data.title} onUpdate={(t) => updateData(data.id, { title: t })} isDark={isDark} />
              <div className={`flex gap-1 backdrop-blur-md rounded-lg p-1 border xl:hidden ${overlayToolbarBg}`}>
                  <button title="Delete" className={`p-1 rounded transition-colors text-red-400 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-200'}`} onClick={(e) => { e.stopPropagation(); onDelete?.(data.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); onDelete?.(data.id); }} data-interactive="true"><Icons.Trash2 size={12} /></button>
              </div>
          </div>
          <div className={`w-full h-full border rounded-xl p-4 flex flex-col shadow-xl ${containerBg} ${containerBorder}`}>
              <div className={`flex items-center gap-2 text-xs mb-3 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}><div className="p-1.5 bg-lime-500/10 rounded-md"><Icons.Wand2 size={14} className="text-lime-400"/></div><span className="uppercase font-bold tracking-wider text-[10px]">Creative Assistant</span></div>
              <textarea 
                  className={`w-full flex-1 border rounded-lg p-3 text-[10px] leading-relaxed resize-none focus:outline-none transition-colors no-scrollbar ${inputBg}`} 
                  placeholder="Enter your initial idea here..." 
                  value={promptDraft}
                  onChange={(e) => handlePromptChange(e.target.value)}
                  onBlur={() => commitPromptToNode()}
                  onMouseDown={(e) => e.stopPropagation()} 
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchEnd={(e) => {
                      e.stopPropagation();
                      // 确保点击后能获取焦点
                      const target = e.currentTarget;
                      setTimeout(() => target.focus(), 10);
                  }}
                  onWheel={(e) => e.stopPropagation()} 
                  onKeyDown={(e) => e.stopPropagation()}
                  data-interactive="true"
                  style={{ WebkitUserSelect: 'text', userSelect: 'text' }}
              />
              <div className={`mt-1.5 flex items-center justify-end text-[10px] font-medium tabular-nums select-none ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                  {promptDraft.length} 字
              </div>
              <button onClick={triggerGenerate} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); triggerGenerate(); }} className="mt-2 w-full bg-lime-500/10 hover:bg-lime-500/20 text-lime-400 text-xs font-bold py-2 rounded-lg flex items-center justify-center gap-2 border border-lime-500/20 transition-all" data-interactive="true">
                  {data.isLoading ? <Icons.Loader2 className="animate-spin" size={12}/> : 'Optimize Prompt'}
              </button>
              {data.optimizedPrompt && isSelectedAndStable && showControls && (
                  <div className={`absolute top-full left-0 w-full mt-3 border rounded-xl p-4 text-xs z-[70] shadow-2xl animate-in slide-in-from-top-2 duration-200 ${controlPanelBg} ${isDark ? 'text-gray-300' : 'text-gray-700'}`} onTouchStart={(e) => e.stopPropagation()} data-interactive="true">
                      <div className="text-[10px] text-gray-500 uppercase font-bold mb-2">Optimized Result</div>
                      <div className="leading-relaxed">{data.optimizedPrompt}</div>
                  </div>
              )}
          </div>
        </>
    );
};
