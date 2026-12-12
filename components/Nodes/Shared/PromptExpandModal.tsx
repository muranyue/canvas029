import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icons } from '../../Icons';

interface PromptExpandModalProps {
    isOpen: boolean;
    value: string;
    placeholder?: string;
    title: string;
    isDark: boolean;
    onChange: (value: string) => void;
    onClose: () => void;
}

export const PromptExpandModal: React.FC<PromptExpandModalProps> = ({
    isOpen,
    value,
    placeholder,
    title,
    isDark,
    onChange,
    onClose,
}) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onCloseRef.current();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        textareaRef.current?.focus();

        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen]);

    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <div
            className="fixed inset-0 z-[280] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
            onTouchStart={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
            data-interactive="true"
        >
            <div
                className={`flex h-[min(78vh,720px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${
                    isDark
                        ? 'border-zinc-700 bg-[#151619] text-zinc-100'
                        : 'border-gray-200 bg-white text-gray-900'
                }`}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
            >
                <div className={`flex items-center justify-between border-b px-5 py-3 ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
                    <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold">{title}</h2>
                        <p className={`mt-0.5 text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                            Expand the editor to view and edit the full prompt.
                        </p>
                    </div>
                    <button
                        type="button"
                        title="Close expanded editor"
                        aria-label="Close expanded editor"
                        className={`ml-4 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                            isDark
                                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                                : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                        }`}
                        onClick={onClose}
                        onTouchEnd={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onClose();
                        }}
                        data-interactive="true"
                    >
                        <Icons.X size={16} />
                    </button>
                </div>

                <textarea
                    ref={textareaRef}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== 'Escape') event.stopPropagation();
                    }}
                    placeholder={placeholder}
                    spellCheck={false}
                    className={`min-h-0 flex-1 resize-none border-0 px-5 py-4 text-sm leading-6 outline-none ${
                        isDark
                            ? 'bg-[#101113] text-zinc-100 placeholder:text-zinc-600'
                            : 'bg-gray-50 text-gray-900 placeholder:text-gray-400'
                    }`}
                    data-interactive="true"
                />

                <div className={`flex items-center justify-between border-t px-5 py-3 ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
                    <span className={`text-[10px] font-mono ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                        {value.length} characters
                    </span>
                    <button
                        type="button"
                        className="h-8 rounded-lg bg-lime-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-lime-400"
                        onClick={onClose}
                        onTouchEnd={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onClose();
                        }}
                        data-interactive="true"
                    >
                        Done
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};
