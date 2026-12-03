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
