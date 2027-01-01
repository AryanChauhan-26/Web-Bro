type AiRole = "thinker" | "designer" | "coder";

interface AiSettings {
  shared: boolean;
  sharedModel: string;
  roles: Partial<Record<AiRole, { model: string }>>;
}

interface AiConfig {
  providerName: string;
  defaults: Record<AiRole, string>;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatResult {
  provider: string;
  model: string;
  answer: string;
}

interface WBApiClient {
  defaults: Record<AiRole, string>;
  readonly providerName: string;
  readonly ready: Promise<void>;
  getSettings(): AiSettings;
  setSettings(value: Partial<AiSettings>): void;
  chat(role: AiRole, systemPrompt: string, messages: ChatMessage[], options?: { test?: boolean }): Promise<string>;
  answer(question: string): Promise<string>;
  testConnection(role: AiRole): Promise<ChatResult>;
}

(() => {
  "use strict";

  const DEFAULTS: Record<AiRole, string> = {
    thinker: "qwen2.5-coder:7b",
    designer: "qwen2.5-coder:7b",
    coder: "qwen2.5-coder:7b"
  };
  let settings: AiSettings = { shared: false, sharedModel: DEFAULTS.thinker, roles: {} };
  let providerName = "AI provider";

  const ready = fetch("/api/ai/config", { cache: "no-store", credentials: "same-origin" })
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the AI provider configuration.");
      return response.json() as Promise<AiConfig>;
    })
    .then((config) => {
      providerName = config.providerName;
      (["thinker", "designer", "coder"] as AiRole[]).forEach((role) => {
        if (typeof config.defaults[role] === "string") DEFAULTS[role] = config.defaults[role];
      });
      settings.sharedModel = DEFAULTS.thinker;
    });

  function cleanSettings(value?: Partial<AiSettings>): AiSettings {
    const result: AiSettings = JSON.parse(JSON.stringify(settings));
    if (!value || typeof value !== "object") return result;
    result.shared = value.shared === true;
    if (typeof value.sharedModel === "string" && value.sharedModel.trim()) {
      result.sharedModel = value.sharedModel.trim();
    }
    (["thinker", "designer", "coder"] as AiRole[]).forEach((role) => {
      const source = value.roles?.[role];
      if (source && typeof source.model === "string" && source.model.trim()) {
        result.roles[role] = { model: source.model.trim() };
      }
    });
    return result;
  }

  function modelFor(role: AiRole): string {
    const model = settings.shared
      ? settings.sharedModel
      : settings.roles[role]?.model;
    return model || DEFAULTS[role];
  }

  async function chat(
    role: AiRole,
    systemPrompt: string,
    messages: ChatMessage[],
    options?: { test?: boolean }
  ): Promise<string> {
    const model = modelFor(role);
    let response: Response;
    try {
      response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          model,
          system: systemPrompt,
          messages,
          test: Boolean(options?.test)
        }),
        signal: AbortSignal.timeout(600000)
      });
    } catch (error) {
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

    let data: { error?: unknown; content?: unknown };
    try {
      data = await response.json() as { error?: unknown; content?: unknown };
    } catch {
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
    getSettings: () => JSON.parse(JSON.stringify(settings)) as AiSettings,
    setSettings: (value) => { settings = cleanSettings(value); },
    chat,
    answer: (question) => chat(
      "thinker",
      "Answer the user's question directly, clearly, and concisely. Use the conversation only for context. Do not create a website plan, ask follow-up questions, or produce code unless the user explicitly asks for it.",
      [{ role: "user", content: question }]
    ),
    testConnection: async (role) => {
      const answer = await chat(role, "Reply with the single word OK.", [
        { role: "user", content: "Connection test. Reply with OK only." }
      ], { test: true });
      return { provider: providerName, model: modelFor(role), answer };
    }
  };
})();
