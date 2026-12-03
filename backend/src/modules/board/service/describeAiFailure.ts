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

    const status = diagnostics.httpStatus;
    if (typeof status === "number") {
        if (status === 400) return {
            code: "PROVIDER_BAD_REQUEST", level: "error", diagnostics,
            message: "Gemini rejected this request (400). Try again; if it repeats, check the configured model.",
            explanation: "Gemini reported invalid arguments. A model setting or request format may be unsupported.",
        };
        if (status === 401 || status === 403) return {
            code: "PROVIDER_AUTH", level: "error", diagnostics,
            message: "Gemini could not use the configured API key. Check its permissions.",
            explanation: "Gemini rejected authentication or this key does not have access to the model.",
        };
        if (status === 404) return {
            code: "PROVIDER_MODEL", level: "error", diagnostics,
            message: "The configured Gemini model is unavailable. Check GEMINI_MODEL.",
            explanation: "The model name may be incorrect, unavailable to this key, or retired.",
        };
        if (status === 429) return {
            code: "PROVIDER_QUOTA", level: "warn", diagnostics,
            message: "Gemini's request limit was reached. Wait and try again.",
            explanation: "The API key reached a Gemini rate or quota limit.",
        };
        if (status >= 500) return {
            code: "PROVIDER_UNAVAILABLE", level: "error", diagnostics,
            message: `Gemini is temporarily unavailable (${status}). Try again shortly.`,
            explanation: "Gemini returned a server error; the board proposal was not applied.",
        };
        return {
            code: "PROVIDER_ERROR", level: "error", diagnostics,
            message: `Gemini request failed (${status}).`,
            explanation: "Gemini rejected the request; check the status and provider code in this log entry.",
        };
    }

    if (error instanceof AppException) {
        const detail = error.details ?? error.message;
        const modelOutput = /^(AI proposed|Gemini proposed|Gemini returned|Proposal is too large)/.test(detail);
        const space = /visible space|objects in view|layout failed/.test(detail);
        const rateLimit = /wait before requesting/.test(detail);
        const configuration = /GEMINI_API_KEY/.test(detail);
        return {
            code: rateLimit ? "RATE_LIMIT" : configuration ? "CONFIGURATION"
                : space ? "LAYOUT_SPACE" : modelOutput ? "MODEL_OUTPUT" : "REQUEST_VALIDATION",
            level: configuration ? "error" : "warn",
            message: detail,
            explanation: configuration ? "The backend has no Gemini API key."
                : rateLimit ? "This socket sent too many AI requests in one minute."
                : space ? "The current viewport does not have enough free room for the proposed objects."
                : modelOutput ? "Gemini's response did not match a supported board operation or size limit."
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
