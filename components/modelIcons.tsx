import React, { useEffect, useMemo, useState } from 'react';
import { Icons } from './Icons';

const LOBE_ICON_CDN = 'https://registry.npmmirror.com/@lobehub/icons-static-svg/latest/files/icons';

const iconUrl = (slug: string): string => `${LOBE_ICON_CDN}/${slug}.svg`;

const PROVIDER_ICON_SLUGS: Record<string, string> = {
    'Google Gemini': 'google',
    'ByteDance': 'bytedance',
    'Vidu': 'vidu',
    'MiniMax': 'minimax',
    'Kling AI': 'kling',
    'OpenAI': 'openai',
    'Midjourney': 'midjourney',
    'SiliconFlow': 'siliconcloud',
    'Alibaba Cloud': 'alibabacloud',
    'xAI': 'xai',
};

const EXACT_MODEL_ICON_SLUGS: Record<string, string> = {
    'Kling': 'kling',
    'Hailuo': 'minimax',
    'Veo': 'google',
    'Wan': 'qwen',
    'Vidu': 'vidu',
    'Seedance': 'bytedance',
    'SD 2.0': 'bytedance',
    'SD 2.5': 'bytedance',
    'Sora 2': 'openai',
    'Grok Video': 'xai',
};

const normalize = (value: string): string => String(value || '').trim().toLowerCase();

const resolveModelIconSlug = (name: string): string | null => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return null;

    if (EXACT_MODEL_ICON_SLUGS[trimmed]) {
        return EXACT_MODEL_ICON_SLUGS[trimmed];
    }

    const lower = normalize(trimmed);

    if (lower.includes('banana') || lower.includes('gemini') || lower.includes('veo')) return 'google';
    if (lower.includes('gpt') || lower.includes('sora') || lower.includes('openai')) return 'openai';
    if (lower.includes('grok') || lower.includes('xai')) return 'xai';
    if (lower.includes('jmeng') || lower.includes('jimeng') || lower.includes('seedance') || lower.includes('seedream') || lower.includes('doubao') || lower.includes('sd 2.')) return 'bytedance';
    if (lower.includes('kling')) return 'kling';
    if (lower.includes('hailuo') || lower.includes('minimax') || lower.includes('minmax')) return 'minimax';
    if (lower.includes('vidu')) return 'vidu';
    if (lower.includes('wan') || lower.includes('qwen') || lower.includes('zimage')) return 'qwen';
    if (lower.includes('flux') || lower.includes('silicon')) return 'siliconcloud';
    if (lower.includes('midjourney')) return 'midjourney';

    return null;
};

export const getProviderIconUrl = (provider: string): string | null => {
    const slug = PROVIDER_ICON_SLUGS[String(provider || '').trim()];
    return slug ? iconUrl(slug) : null;
};

export const getModelIconUrl = (name: string): string | null => {
    const slug = resolveModelIconSlug(name);
    return slug ? iconUrl(slug) : null;
};

interface BrandIconProps {
    label: string;
    size?: number;
    className?: string;
    mode?: 'provider' | 'model' | 'auto';
    fallbackIcon?: React.ComponentType<any>;
    whiteOnDark?: boolean;
}

export const BrandIcon: React.FC<BrandIconProps> = ({
    label,
    size = 14,
    className = '',
    mode = 'auto',
    fallbackIcon: FallbackIcon = Icons.Database,
    whiteOnDark = false,
}) => {
    const [imageFailed, setImageFailed] = useState(false);

    const src = useMemo(() => {
        if (mode === 'provider') return getProviderIconUrl(label);
        if (mode === 'model') return getModelIconUrl(label);

        const providerFirst = getProviderIconUrl(label);
        if (providerFirst) return providerFirst;
        return getModelIconUrl(label);
    }, [label, mode]);

    useEffect(() => {
        setImageFailed(false);
    }, [src, label, mode]);

    if (!src || imageFailed) {
        return (
            <FallbackIcon
                size={size}
                className={`${whiteOnDark ? 'text-white' : ''} ${className}`.trim()}
            />
        );
    }

    return (
        <img
            src={src}
            alt={`${label} icon`}
            width={size}
            height={size}
            className={`shrink-0 object-contain ${whiteOnDark ? 'brightness-0 invert' : ''} ${className}`.trim()}
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
        />
    );
};
