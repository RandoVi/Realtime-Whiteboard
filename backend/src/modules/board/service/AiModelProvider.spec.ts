import assert from "node:assert/strict";
import { test } from "node:test";
import { AppException } from "../../../lib/errors/app.exception";
import { configuredAiModels, requestAiModel } from "./AiModelProvider";

const env = { GEMINI_API_KEY: "gemini-test", XAI_API_KEY: "grok-test" } as NodeJS.ProcessEnv;
const geminiResponse = (raw = '{"operations":[{"action":"create"}]}') =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: raw }] } }] }), { status: 200 });
const grokResponse = (raw = '{"operations":[{"action":"create"}]}') =>
    new Response(JSON.stringify({ choices: [{ message: { content: raw } }] }), { status: 200 });

test("models are enabled by default, with Grok last when its key is configured", () => {
    assert.deepEqual(configuredAiModels(env).map(candidate => candidate.model), [
        "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "grok-4.7",
    ]);
    assert.deepEqual(configuredAiModels({ ...env, AI_ENABLED_MODELS: "grok-4.7,gemini-3.8-flash",
        AI_DISABLED_MODELS: "gemini-3.8-flash" }).map(candidate => candidate.model), ["grok-4.7"]);
    assert.deepEqual(configuredAiModels({ GEMINI_API_KEY: "gemini-test" }).map(candidate => candidate.model), [
        "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash",
    ]);
    assert.deepEqual(configuredAiModels({ XAI_API_KEY: "grok-test" }).map(candidate => candidate.model),
        ["grok-4.7"]);
    assert.deepEqual(configuredAiModels({ GROK_API_KEY: "grok-test" }).map(candidate => candidate.model),
        ["grok-4.7"]);
    assert.deepEqual(configuredAiModels({ ...env, AI_DISABLED_MODELS: "all" }), []);
});

test("a Gemini 503 falls through to the next enabled free-tier model", async () => {
    const previousFetch = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = async input => {
        requested.push(String(input));
        return requested.length === 1 ? new Response("{}", { status: 503 }) : geminiResponse();
    };
    try {
        const result = await requestAiModel("board prompt", env);
        assert.ok(result.raw.includes("operations"));
        assert.match(requested[0]!, /gemini-3.5-flash-lite/);
        assert.match(requested[1]!, /gemini-3.1-flash-lite/);
        assert.equal(requested.length, 2);
    } finally { globalThis.fetch = previousFetch; }
});

test("Grok is used only after Gemini failures and receives JSON chat-completion format", async () => {
    const previousFetch = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = async (input, init) => {
        requested.push(String(input));
        if (requested.length < 4) return new Response("{}", { status: 503 });
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        assert.equal(init?.headers && (init.headers as Record<string, string>).Authorization, "Bearer grok-test");
        assert.equal(body.model, "grok-4.7");
        assert.deepEqual(body.response_format, { type: "json_object" });
        return grokResponse();
    };
    try {
        const result = await requestAiModel("board prompt", env);
        assert.ok(result.raw.includes("operations"));
        assert.equal(requested.length, 4);
        assert.equal(requested[3], "https://api.x.ai/v1/chat/completions");
    } finally { globalThis.fetch = previousFetch; }
});

test("invalid JSON falls through and exhausted failures expose only safe model diagnostics", async () => {
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async () => geminiResponse("not JSON");
    try {
        await assert.rejects(requestAiModel("private prompt", { GEMINI_API_KEY: "secret" }), error => {
            assert.ok(error instanceof AppException);
            assert.match(error.details ?? "", /All enabled AI models failed/);
            assert.equal(error.context?.attemptCount, 3);
            assert.equal(JSON.stringify(error).includes("private prompt"), false);
            assert.equal(JSON.stringify(error).includes("secret"), false);
            return true;
        });
    } finally { globalThis.fetch = previousFetch; }
});

test("three Gemini 503 responses get one delayed retry", async () => {
    const previousFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
        calls++;
        return calls === 4 ? geminiResponse()
            : new Response(JSON.stringify({ error: { status: "UNAVAILABLE" } }), { status: 503 });
    };
    try {
        const result = await requestAiModel("board prompt", { GEMINI_API_KEY: "gemini-test" });
        assert.ok(result.raw.includes("operations"));
        assert.equal(calls, 4);
    } finally { globalThis.fetch = previousFetch; }
});

test("Grok's top-level invalid-key error is kept as a safe provider code", async () => {
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async input => String(input).includes("api.x.ai")
        ? new Response(JSON.stringify({ code: "invalid-argument",
            error: "Incorrect API key provided. You can obtain an API key from https://console.x.ai." }),
            { status: 400 })
        : new Response(JSON.stringify({ error: { status: "UNAVAILABLE" } }), { status: 503 });
    try {
        await assert.rejects(requestAiModel("private prompt", env), error => {
            assert.ok(error instanceof AppException);
            const attempts = error.context?.attempts as { code?: string }[];
            assert.equal(attempts.find(item => item.code === "INVALID_API_KEY")?.code, "INVALID_API_KEY");
            assert.equal(JSON.stringify(error.context).includes("Incorrect API key provided"), false);
            assert.equal(JSON.stringify(error.context).includes("private prompt"), false);
            return true;
        });
    } finally { globalThis.fetch = previousFetch; }
});
