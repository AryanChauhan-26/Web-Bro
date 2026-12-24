"use strict";
(() => {
    "use strict";
    const DEFAULTS = {
        thinker: "qwen2.5-coder:7b",
        designer: "qwen2.5-coder:7b",
        coder: "qwen2.5-coder:7b"
    };
    let settings = { shared: false, sharedModel: DEFAULTS.thinker, roles: {} };
    let providerName = "AI provider";
    const ready = fetch("/api/ai/config", { cache: "no-store", credentials: "same-origin" })
        .then((response) => {
        if (!response.ok)
            throw new Error("Could not load the AI provider configuration.");
        return response.json();
    })
        .then((config) => {
        providerName = config.providerName;
        ["thinker", "designer", "coder"].forEach((role) => {
            if (typeof config.defaults[role] === "string")
                DEFAULTS[role] = config.defaults[role];
        });
        settings.sharedModel = DEFAULTS.thinker;
    });
    function cleanSettings(value) {
        const result = JSON.parse(JSON.stringify(settings));
        if (!value || typeof value !== "object")
            return result;
        result.shared = value.shared === true;
        if (typeof value.sharedModel === "string" && value.sharedModel.trim()) {
            result.sharedModel = value.sharedModel.trim();
        }
        ["thinker", "designer", "coder"].forEach((role) => {
            var _a;
            const source = (_a = value.roles) === null || _a === void 0 ? void 0 : _a[role];
            if (source && typeof source.model === "string" && source.model.trim()) {
                result.roles[role] = { model: source.model.trim() };
            }
        });
        return result;
    }
    function modelFor(role) {
        var _a;
        const model = settings.shared
            ? settings.sharedModel
            : (_a = settings.roles[role]) === null || _a === void 0 ? void 0 : _a.model;
        return model || DEFAULTS[role];
    }
    async function chat(role, systemPrompt, messages, options) {
        const model = modelFor(role);
        let response;
        try {
            response = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    role,
                    model,
                    system: systemPrompt,
                    messages,
                    test: Boolean(options === null || options === void 0 ? void 0 : options.test)
                }),
                signal: AbortSignal.timeout(600000)
            });
        }
        catch (error) {
            if (error instanceof DOMException && error.name === "TimeoutError") {
                throw new Error("The AI request timed out. Try again or choose a smaller model.");
            }
            if (error instanceof TypeError) {
                throw new Error("Web Bro cannot reach its AI service. Launch start.command and open http://127.0.0.1:4173.");
            }
            throw new Error("The local AI request could not be sent: " + (error instanceof Error ? error.message : "Unknown network error."));
        }
        if (response.status === 401) {
            window.location.replace("../login.html");
            throw new Error("Your Web Bro session has expired. Sign in again to continue.");
        }
        let data;
        try {
            data = await response.json();
        }
        catch {
            throw new Error("Web Bro's AI service returned an unreadable response. Restart it and try again.");
        }
        if (!response.ok) {
            throw new Error(typeof data.error === "string" ? data.error : "The local AI service failed (HTTP " + response.status + ").");
        }
        if (typeof data.content !== "string" || !data.content.trim()) {
            throw new Error("The AI model returned an empty response. Check the model and try again.");
        }
        return data.content.trim();
    }
    window.WBApi = {
        defaults: DEFAULTS,
        get providerName() { return providerName; },
        ready,
        getSettings: () => JSON.parse(JSON.stringify(settings)),
        setSettings: (value) => { settings = cleanSettings(value); },
        chat,
        answer: (question) => chat("thinker", "Answer the user's question directly, clearly, and concisely. Use the conversation only for context. Do not create a website plan, ask follow-up questions, or produce code unless the user explicitly asks for it.", [{ role: "user", content: question }]),
        testConnection: async (role) => {
            const answer = await chat(role, "Reply with the single word OK.", [
                { role: "user", content: "Connection test. Reply with OK only." }
            ], { test: true });
            return { provider: providerName, model: modelFor(role), answer };
        }
    };
})();
