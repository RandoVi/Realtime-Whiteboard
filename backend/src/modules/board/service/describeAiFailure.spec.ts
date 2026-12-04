import assert from "node:assert/strict";
import { test } from "node:test";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { describeAiFailure } from "./describeAiFailure";

test("provider failures include a safe explanation and status", () => {
    const failure = describeAiFailure(appError(AppErrorCode.INVALID_STATE, {
        details: "Gemini request failed (503)",
        context: { httpStatus: 503, providerCode: "UNAVAILABLE", secret: "do not log" },
    }));
    assert.equal(failure.code, "PROVIDER_UNAVAILABLE");
    assert.match(failure.message, /temporarily unavailable/);
    assert.equal(failure.diagnostics.httpStatus, 503);
    assert.equal(failure.diagnostics.providerCode, "UNAVAILABLE");
    assert.equal(JSON.stringify(failure).includes("do not log"), false);
});

test("invalid model output records counts without response content", () => {
    const failure = describeAiFailure(appError(AppErrorCode.INVALID_INPUT, {
        details: "Proposal is too large. Request fewer steps or split it.",
        context: { operationCount: 48, finishReason: "STOP", rawText: "private response" },
    }));
    assert.equal(failure.code, "MODEL_OUTPUT");
    assert.equal(failure.diagnostics.operationCount, 48);
    assert.equal(JSON.stringify(failure).includes("private response"), false);
});

test("timeouts get a retryable explanation", () => {
    const failure = describeAiFailure(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    assert.equal(failure.code, "PROVIDER_TIMEOUT");
    assert.match(failure.message, /Try again/);
});

test("crowded planning areas are reported as layout limits", () => {
    const failure = describeAiFailure(appError(AppErrorCode.INVALID_INPUT, {
        details: "Not enough free space for this layout. Pan to a clearer area or request fewer objects.",
    }));
    assert.equal(failure.code, "LAYOUT_SPACE");
    assert.match(failure.explanation, /planning area/);
});

test("exhausted providers report attempted models without prompts or keys", () => {
    const failure = describeAiFailure(appError(AppErrorCode.INVALID_STATE, {
        details: "All enabled AI models failed (gemini-3.5-flash-lite, grok-4.7).",
        context: { attemptedModels: "gemini-3.5-flash-lite,grok-4.7", attemptCount: 2,
            secret: "private-key" },
    }));
    assert.equal(failure.code, "PROVIDER_EXHAUSTED");
    assert.equal(failure.diagnostics.attemptCount, 2);
    assert.equal(JSON.stringify(failure).includes("private-key"), false);
});

test("Gemini overload and an invalid Grok key are reported separately", () => {
    const failure = describeAiFailure(appError(AppErrorCode.INVALID_STATE, {
        details: "All enabled AI models failed",
        context: { httpStatus: 503, attemptCount: 3, attempts: [
            { provider: "Gemini", model: "gemini-3.5-flash-lite", status: 503, code: "UNAVAILABLE" },
            { provider: "Grok", model: "grok-4.7", status: 400, code: "INVALID_API_KEY" },
            { provider: "Gemini", model: "gemini-3.5-flash-lite", status: 503, code: "UNAVAILABLE" },
        ], secret: "private-key" },
    }));
    assert.equal(failure.code, "PROVIDER_FALLBACK_AUTH");
    assert.match(failure.message, /Gemini is temporarily overloaded/);
    assert.match(failure.message, /Grok API key was rejected/);
    assert.match(String(failure.diagnostics.providerAttempts), /grok-4.7:400:INVALID_API_KEY/);
    assert.equal(JSON.stringify(failure).includes("private-key"), false);
});
