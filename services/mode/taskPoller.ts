import type { PendingGenerationTask } from '../../types';
import { getModelConfig } from './config';
import type { ModelConfig } from './types';
import { pollBananaEditTask } from './image/banana';
import { pollAlibailianTask } from './video/alibailian';
import { pollHappyWanTask } from './video/happywan';
import { pollKlingTask } from './video/kling';
import { pollMinimaxVideoTask, pollMinmaxH3Task } from './video/minimax';
import { pollSD25Task } from './video/sd25';
import { pollSeedanceTask } from './video/seedance';
import { pollGenericVideoTask, pollGrokVideoTask, pollVeo3Task } from './video/veo';
import { pollViduTask } from './video/vidu';

export const MAX_RESUMABLE_TASK_AGE_MS = 6 * 60 * 60 * 1000;

export const isPendingTaskResumable = (task?: PendingGenerationTask | null): task is PendingGenerationTask => {
    if (!task || typeof task !== 'object') return false;
    if (!task.taskId || typeof task.taskId !== 'string' || !task.taskId.trim()) return false;
    if (!task.provider || typeof task.provider !== 'string') return false;
    if (!task.queryUrl || typeof task.queryUrl !== 'string' || !/^https?:\/\//i.test(task.queryUrl.trim())) return false;
    if (!task.modelName || typeof task.modelName !== 'string' || !task.modelName.trim()) return false;
    if (!Number.isFinite(task.createdAt) || task.createdAt <= 0) return false;
    return Date.now() - task.createdAt < MAX_RESUMABLE_TASK_AGE_MS;
};

/**
 * Resume an already-created cloud generation task via read-only GET polling only.
 * Never re-submits POST task creation or persists/overrides secret API keys.
 */
export const resumePendingTask = async (
    task: PendingGenerationTask,
    signal?: AbortSignal
): Promise<string[]> => {
    if (!isPendingTaskResumable(task)) {
        throw new Error('Pending task metadata is missing or expired.');
    }

    const baseConfig = getModelConfig(task.modelName);
    if (!baseConfig.key) {
        throw new Error(`API Key missing for model "${task.modelName}". Please configure it in settings.`);
    }

    const pollConfig: ModelConfig = {
        ...baseConfig,
        ...(task.baseUrl ? { baseUrl: task.baseUrl } : {}),
        ...(task.modelId ? { modelId: task.modelId } : {}),
        ...(task.downloadEndpoint ? { downloadEndpoint: task.downloadEndpoint } : {}),
    };

    const pollOptions = {
        immediateFirstPoll: true,
        signal,
    };

    let resultUrl: string;
    switch (task.provider) {
        case 'happywan':
            resultUrl = await pollHappyWanTask(pollConfig, task, pollOptions);
            break;
        case 'sd25':
            resultUrl = await pollSD25Task(pollConfig, task, pollOptions);
            break;
        case 'veo3':
            resultUrl = await pollVeo3Task(pollConfig, task, pollOptions);
            break;
        case 'grok':
            resultUrl = await pollGrokVideoTask(pollConfig, task, pollOptions);
            break;
        case 'minmax_h3':
            resultUrl = await pollMinmaxH3Task(pollConfig, task, pollOptions);
            break;
        case 'minimax':
            resultUrl = await pollMinimaxVideoTask(pollConfig, task, pollOptions);
            break;
        case 'kling':
            resultUrl = await pollKlingTask(pollConfig, task, pollOptions);
            break;
        case 'vidu':
            resultUrl = await pollViduTask(pollConfig, task, pollOptions);
            break;
        case 'seedance':
            resultUrl = await pollSeedanceTask(pollConfig, task, pollOptions);
            break;
        case 'alibailian':
            resultUrl = await pollAlibailianTask(pollConfig, task, pollOptions);
            break;
        case 'generic_video':
            resultUrl = await pollGenericVideoTask(pollConfig, task, pollOptions);
            break;
        case 'banana_edit':
            resultUrl = await pollBananaEditTask(pollConfig, task, pollOptions);
            break;
        default:
            throw new Error(`Unsupported pending task provider: ${(task as any).provider}`);
    }

    return resultUrl ? [resultUrl] : [];
};
