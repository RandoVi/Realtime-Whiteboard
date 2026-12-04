import { AppException } from "../../../lib/errors/app.exception";

export type AiFailure = {
    code: string;
    message: string;
    explanation: string;
    level: "warn" | "error";
    diagnostics: Record<string, string | number>;
};

export function describeAiFailure(error: unknown): AiFailure {
    const context = error instanceof AppException ? error.context : undefined;
    const diagnostics: Record<string, string | number> = {};
    if (typeof context?.httpStatus === "number") diagnostics.httpStatus = context.httpStatus;
    if (typeof context?.providerCode === "string" && /^[A-Z_]{1,40}$/.test(context.providerCode)) {
        diagnostics.providerCode = context.providerCode;
    }
    if (typeof context?.finishReason === "string" && /^[A-Z_]{1,40}$/.test(context.finishReason)) {
        diagnostics.finishReason = context.finishReason;
    }
    if (typeof context?.operationCount === "number") diagnostics.operationCount = context.operationCount;
    if (typeof context?.rawLength === "number") diagnostics.rawLength = context.rawLength;
    if (typeof context?.attemptCount === "number") diagnostics.attemptCount = context.attemptCount;
    if (typeof context?.attemptedModels === "string" && /^[a-zA-Z0-9_,.\-]{1,300}$/.test(context.attemptedModels)) {
        diagnostics.attemptedModels = context.attemptedModels;
    }
    const attempts = Array.isArray(context?.attempts) ? context.attempts.filter((item): item is {
        provider: "Gemini" | "Grok"; model: string; status?: number; code?: string;
    } => item && typeof item === "object" &&
        (item.provider === "Gemini" || item.provider === "Grok") &&
        typeof item.model === "string" && /^[a-z0-9._-]{1,80}$/i.test(item.model) &&
        (item.status === undefined || typeof item.status === "number") &&
        (item.code === undefined || typeof item.code === "string" && /^[A-Z_]{1,40}$/.test(item.code))) : [];
    if (attempts.length) {
        diagnostics.providerAttempts = attempts.map(item =>
            `${item.model}:${item.status ?? item.code ?? "ERROR"}${item.code && item.status ? `:${item.code}` : ""}`)
            .join(",").slice(0, 500);
    }
    const geminiAttempts = attempts.filter(item => item.provider === "Gemini");
    const geminiUnavailable = geminiAttempts.length > 0 &&
        geminiAttempts.every(item => item.status === 503);
    const grokKeyRejected = attempts.some(item => item.provider === "Grok" &&
        item.code === "INVALID_API_KEY");
    if (geminiUnavailable && grokKeyRejected) return {
        code: "PROVIDER_FALLBACK_AUTH", level: "error", diagnostics,
        message: "Gemini is temporarily overloaded (503), and the configured Grok API key was rejected. Retry later or replace or disable the Grok key.",
        explanation: "Gemini returned high-demand errors. The Grok fallback returned an invalid API key error.",
    };
    if (grokKeyRejected) return {
        code: "PROVIDER_AUTH", level: "error", diagnostics,
        message: "The configured Grok API key was rejected. Replace it or disable Grok in AI_DISABLED_MODELS.",
        explanation: "The Grok fallback returned an invalid API key error.",
    };
    if (geminiUnavailable && attempts.length === geminiAttempts.length) return {
        code: "PROVIDER_UNAVAILABLE", level: "error", diagnostics,
        message: "Gemini is temporarily overloaded (503). Try again later.",
        explanation: "Every Gemini attempt returned a high-demand error; no board proposal was applied.",
    };

    const status = diagnostics.httpStatus;
    if (typeof status === "number") {
        if (status === 400) return {
            code: "PROVIDER_BAD_REQUEST", level: "error", diagnostics,
            message: "All enabled AI models failed; the last request was rejected (400). Check the configured models.",
            explanation: "A provider reported invalid arguments. A model setting or request format may be unsupported.",
        };
        if (status === 401 || status === 403) return {
            code: "PROVIDER_AUTH", level: "error", diagnostics,
            message: "All enabled AI models failed; check the configured API keys and permissions.",
            explanation: "The last provider rejected authentication or this key does not have access to the model.",
        };
        if (status === 404) return {
            code: "PROVIDER_MODEL", level: "error", diagnostics,
            message: "All enabled AI models failed; check the configured model names.",
            explanation: "The model name may be incorrect, unavailable to this key, or retired.",
        };
        if (status === 429) return {
            code: "PROVIDER_QUOTA", level: "warn", diagnostics,
            message: "All enabled AI models failed; the last reached a request limit. Wait and try again.",
            explanation: "The last API key reached a provider rate or quota limit.",
        };
        if (status >= 500) return {
            code: "PROVIDER_UNAVAILABLE", level: "error", diagnostics,
            message: `All enabled AI models failed; the last is temporarily unavailable (${status}). Try again shortly.`,
            explanation: "The last provider returned a server error; the board proposal was not applied.",
        };
        return {
            code: "PROVIDER_ERROR", level: "error", diagnostics,
            message: `All enabled AI models failed; the last request returned ${status}.`,
            explanation: "The last provider rejected the request; check the status and provider code in this log entry.",
        };
    }

    if (error instanceof AppException) {
        const detail = error.details ?? error.message;
        const modelOutput = /^(AI proposed|Gemini proposed|Gemini returned|Proposal is too large)/.test(detail);
        const space = /free space|planning area|layout failed/.test(detail);
        const rateLimit = /wait before requesting/.test(detail);
        const configuration = /No AI models are available/.test(detail);
        const exhausted = /^All enabled AI models failed/.test(detail);
        return {
            code: rateLimit ? "RATE_LIMIT" : configuration ? "CONFIGURATION"
                : exhausted ? "PROVIDER_EXHAUSTED"
                : space ? "LAYOUT_SPACE" : modelOutput ? "MODEL_OUTPUT" : "REQUEST_VALIDATION",
            level: configuration || exhausted ? "error" : "warn",
            message: detail,
            explanation: configuration ? "No enabled model has a configured provider API key."
                : exhausted ? "Every configured provider attempt failed or timed out; inspect the attempted model names."
                : rateLimit ? "This socket sent too many AI requests in one minute."
                : space ? "The planning area is too crowded or too small for the proposed objects."
                : modelOutput ? "The model response did not match a supported board operation or size limit."
                : "The board, selection, or request data failed server validation.",
            diagnostics,
        };
    }

    if (error instanceof Error && (error.name === "TimeoutError" || /timed? out|aborted due to timeout/i.test(error.message))) {
        return {
            code: "PROVIDER_TIMEOUT", level: "error", diagnostics,
            message: "Gemini took too long to respond. Try again.",
            explanation: "The Gemini request exceeded the server's 45-second timeout.",
        };
    }
    if (error instanceof Error && /fetch failed|network|ECONN|ENOTFOUND/i.test(error.message)) {
        return {
            code: "PROVIDER_NETWORK", level: "error", diagnostics,
            message: "Could not reach Gemini. Check the backend's network connection.",
            explanation: "The backend could not establish or complete the Gemini network request.",
        };
    }
    return {
        code: "UNEXPECTED", level: "error", diagnostics,
        message: "AI service is unavailable. Try again.",
        explanation: "An unexpected server error interrupted proposal generation; inspect backend diagnostics.",
    };
}
