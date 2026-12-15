
import type { PendingGenerationTask } from "../../../types";
import { ModelConfig, type OnTaskCreatedCallback, type PollTaskOptions } from "../types";
import { fetchThirdParty, constructUrl } from "../network";
import { isAbortError, sleepWithAbort, throwIfAborted } from "../taskUtils";

export const pollAlibailianTask = async (
    config: ModelConfig,
    task: PendingGenerationTask,
    options?: PollTaskOptions
): Promise<string> => {
    const signal = options?.signal;
    const pollUrl = task.queryUrl;

    let attempts = 0;
    while (attempts < 120) {
        throwIfAborted(signal);
        await sleepWithAbort(attempts === 0 && options?.immediateFirstPoll ? 400 : 5000, signal);

        try {
            const check = await fetchThirdParty(pollUrl, 'GET', null, config, { timeout: 10000 });
            throwIfAborted(signal);
            const status = (check.output?.task_status || check.status || '').toUpperCase();

            if (status === 'SUCCEEDED') {
                if (check.output?.video_url) return check.output.video_url;
                throw new Error("Alibailian task succeeded but no video_url found.");
            } else if (status === 'FAILED') {
                throw new Error(`Alibailian failed: ${check.output?.message || check.message || 'Unknown error'}`);
            }
        } catch (e: any) {
            if (isAbortError(e)) throw e;
            if (attempts > 110) throw e;
        }
        attempts++;
    }
    throw new Error("Alibailian generation timed out");
};

export const generateAlibailianVideo = async (
    config: ModelConfig,
    prompt: string,
    resolution: string,
    duration: string,
    inputImages: string[],
    options?: { onTaskCreated?: OnTaskCreatedCallback; signal?: AbortSignal; modelName?: string }
): Promise<string> => {
    const baseUrl = config.baseUrl || '';
    const targetUrl = constructUrl(baseUrl, config.endpoint);
    
    // Resolution: 720p -> 720P
    const resParam = (resolution || '720p').toUpperCase();
    // Duration: 5s -> 5
    const durParam = parseInt(duration.replace('s', '')) || 5;

    const payload: any = {
        model: config.modelId,
        input: {
            prompt: prompt
        },
        parameters: {
            resolution: resParam,
            prompt_extend: true,
            duration: durParam,
            audio: true
        }
    };

    if (inputImages.length > 0) {
        payload.input.img_url = inputImages[0];
    }

    const res = await fetchThirdParty(targetUrl, 'POST', payload, config, { timeout: 120000 });
    
    // Response usually { output: { task_id: "..." }, request_id: "..." }
    const taskId = res.output?.task_id || res.task_id;
    if (!taskId) throw new Error(`No Task ID returned from Alibailian: ${JSON.stringify(res)}`);

    const queryEndpoint = config.queryEndpoint || '/alibailian/api/v1/tasks/{id}';
    const pollUrlTemplate = constructUrl(baseUrl, queryEndpoint);
    const pollUrl = pollUrlTemplate.replace('{id}', encodeURIComponent(String(taskId))).replace('{task_id}', encodeURIComponent(String(taskId)));

    const pendingTask: PendingGenerationTask = {
        taskId: String(taskId),
        provider: 'alibailian',
        kind: 'VIDEO',
        modelName: options?.modelName || 'Wan2.6',
        modelId: config.modelId,
        label: 'Alibailian',
        baseUrl,
        queryUrl: pollUrl,
        createdAt: Date.now(),
        maxDurationMs: 120 * 5000,
    };
    options?.onTaskCreated?.(pendingTask);

    return await pollAlibailianTask(config, pendingTask, { signal: options?.signal });
}
