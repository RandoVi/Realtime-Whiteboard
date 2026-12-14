import { appError, AppErrorCode } from "../../../lib/errors/app.exception";

export type ModelResponse = { raw: string; finishReason?: string };
type Candidate = { provider: "Gemini" | "Grok"; model: string; key: string };
type Attempt = { provider: "Gemini" | "Grok"; model: string; status?: number; code?: string };

const DEFAULT_GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
];
const DEFAULT_GROK_MODEL = "grok-4.7";
export const AI_MODEL_TIMEOUT_MS = 54_000;

function modelList(value: string | undefined, allMeansAny: boolean): Set<string> | null {
    if (!value) return null;
    if (value.trim().toLowerCase() === "all") return allMeansAny ? null : new Set(["*"]);
    return new Set(value.split(",").map(model => model.trim()).filter(Boolean));
}

function enabled(model: string, allow: Set<string> | null, deny: Set<string> | null): boolean {
    return /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(model) &&
        (!allow || allow.has(model)) && !deny?.has(model) && !deny?.has("*");
}

export function configuredAiModels(env: NodeJS.ProcessEnv = process.env): Candidate[] {
    const allow = modelList(env.AI_ENABLED_MODELS, true);
    const deny = modelList(env.AI_DISABLED_MODELS, false);
    const geminiModels = [...new Set([env.GEMINI_MODEL?.trim(), ...DEFAULT_GEMINI_MODELS].filter(
        (model): model is string => !!model))];
    const candidates: Candidate[] = [];
    const geminiKey = env.GEMINI_API_KEY?.trim();
    if (geminiKey) for (const model of geminiModels) {
        if (enabled(model, allow, deny)) candidates.push({ provider: "Gemini", model, key: geminiKey });
    }
    const grokKey = env.XAI_API_KEY?.trim() || env.GROK_API_KEY?.trim();
    const grokModel = env.GROK_MODEL?.trim() || DEFAULT_GROK_MODEL;
    if (grokKey && enabled(grokModel, allow, deny)) {
        candidates.push({ provider: "Grok", model: grokModel, key: grokKey });
    }
    return candidates;
}

async function attempt(candidate: Candidate, prompt: string, timeoutMs: number): Promise<ModelResponse> {
    const response = candidate.provider === "Gemini"
        ? await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate.model)}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": candidate.key },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: "application/json" } }),
            signal: AbortSignal.timeout(timeoutMs),
        })
        : await fetch("https://api.x.ai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${candidate.key}` },
            body: JSON.stringify({ model: candidate.model, messages: [{ role: "user", content: prompt }],
                response_format: { type: "json_object" }, stream: false }),
            signal: AbortSignal.timeout(timeoutMs),
        });
    if (!response.ok) {
        const body = await response.json().catch(() => null) as {
            code?: unknown; error?: { code?: unknown; status?: unknown; message?: unknown } | string;
        } | null;
        const providerError = body?.error;
        const message = typeof providerError === "string" ? providerError
            : typeof providerError?.message === "string" ? providerError.message : "";
        const code = typeof providerError === "object" ? providerError?.status ?? providerError?.code
            : body?.code;
        const normalizedCode = typeof code === "string" ? code.toUpperCase().replace(/-/g, "_") : "";
        const safeCode = /(?:incorrect|invalid) API key/i.test(message) ? "INVALID_API_KEY"
            : /^[A-Z_]{1,40}$/.test(normalizedCode) ? normalizedCode : undefined;
        throw { status: response.status, code: safeCode };
    }
    const body = await response.json() as {
        candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
        choices?: { message?: { content?: string | null }; finish_reason?: string }[];
    };
    const raw = candidate.provider === "Gemini"
        ? body.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("")
        : body.choices?.[0]?.message?.content ?? undefined;
    const finishReason = candidate.provider === "Gemini"
        ? body.candidates?.[0]?.finishReason : body.choices?.[0]?.finish_reason;
    if (!raw) throw { code: "EMPTY_RESPONSE" };
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch { throw { code: "INVALID_JSON" }; }
    const operations = Array.isArray(parsed) ? parsed
        : parsed && typeof parsed === "object" ? (parsed as { operations?: unknown }).operations : null;
    if (!Array.isArray(operations) || operations.length === 0) throw { code: "INVALID_PROPOSAL" };
    return { raw, ...(finishReason ? { finishReason } : {}) };
}

export async function requestAiModel(prompt: string, env: NodeJS.ProcessEnv = process.env,
    totalTimeoutMs = AI_MODEL_TIMEOUT_MS): Promise<ModelResponse> {
    const candidates = configuredAiModels(env);
    if (candidates.length === 0) throw appError(AppErrorCode.INVALID_STATE, {
        details: "No AI models are available. Configure GEMINI_API_KEY or XAI_API_KEY and enable a model.",
    });
    const attempts: Attempt[] = [];
    const deadline = Date.now() + totalTimeoutMs;
    const tryCandidate = async (candidate: Candidate, timeoutMs: number): Promise<ModelResponse | null> => {
        try { return await attempt(candidate, prompt, timeoutMs); }
        catch (error) {
            const failure = error && typeof error === "object"
                ? error as { status?: unknown; code?: unknown; name?: unknown } : {};
            attempts.push({ provider: candidate.provider, model: candidate.model,
                ...(typeof failure.status === "number" ? { status: failure.status } : {}),
                ...(typeof failure.code === "string" ? { code: failure.code }
                    : failure.name === "TimeoutError" ? { code: "TIMEOUT" } : {}),
            });
            return null;
        }
    };
    for (let index = 0; index < candidates.length; index++) {
        const candidate = candidates[index]!;
        const remaining = deadline - Date.now();
        if (remaining < 1000) break;
        const timeoutMs = Math.max(1000, Math.min(30_000,
            Math.floor(remaining / (candidates.length - index))));
        const result = await tryCandidate(candidate, timeoutMs);
        if (result) return result;
    }
    const geminiFailures = attempts.filter(item => item.provider === "Gemini");
    const firstGemini = candidates.find(item => item.provider === "Gemini");
    if (firstGemini && geminiFailures.length > 0 &&
        geminiFailures.every(item => item.status === 503) && deadline - Date.now() > 3500) {
        await new Promise(resolve => setTimeout(resolve, 750));
        const retryTimeout = Math.min(10_000, deadline - Date.now() - 1000);
        if (retryTimeout > 1000) {
            const result = await tryCandidate(firstGemini, retryTimeout);
            if (result) return result;
        }
    }
    const last = attempts.at(-1);
    throw appError(AppErrorCode.INVALID_STATE, {
        details: `All enabled AI models failed (${attempts.map(item => item.model).join(", ")}).`,
        context: { attemptedModels: attempts.map(item => item.model).join(","), attemptCount: attempts.length,
            attempts,
            ...(last?.status ? { httpStatus: last.status } : {}),
            ...(last?.code ? { providerCode: last.code } : {}) },
    });
}
