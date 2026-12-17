"use strict";

const OLLAMA_URL = "http://127.0.0.1:11434/api/chat";
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

function isValidModelName(model) {
  return typeof model === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(model);
}

async function generate(input, fetchImpl) {
  const request = fetchImpl || fetch;
  const controller = new AbortController();
  const timeout = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await request(OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: input.model,
          messages: [
            { role: "system", content: input.system },
            ...input.messages.map(function (message) {
              return {
                role: message.role === "model" ? "assistant" : message.role,
                content: message.parts.map(function (part) { return part.text; }).join("")
              };
            })
          ],
          stream: false,
          options: {
            temperature: input.test ? 0 : 0.35,
            num_predict: input.test ? 24 : 8192
          }
        }),
        signal: controller.signal
      });
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw Object.assign(new Error("The local AI request timed out. Try again or choose a smaller Ollama model."), { status: 504 });
      }
      throw Object.assign(new Error("Could not reach Ollama at 127.0.0.1:11434. Start the Ollama app and try again."), { status: 503 });
    }

    let data;
    try {
      data = await response.json();
    } catch (_) {
      throw Object.assign(new Error("Ollama returned an unreadable response. Restart Ollama and try again."), { status: 502 });
    }
    if (!response.ok) {
      const detail = typeof data.error === "string" ? data.error : "";
      if (response.status === 404) {
        throw Object.assign(new Error("Ollama could not find model \"" + input.model + "\". Download it with `ollama pull " + input.model + "` or choose an installed model in AI settings."), { status: 503 });
      }
      throw Object.assign(new Error("Ollama request failed (HTTP " + response.status + ")" + (detail ? ": " + detail.slice(0, 400) : ".")), { status: 502 });
    }

    const content = data.message && typeof data.message.content === "string"
      ? data.message.content.trim()
      : "";
    if (!content) {
      throw Object.assign(new Error("Ollama returned an empty response. Check the selected model and try again."), { status: 502 });
    }
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  generate: generate,
  isValidModelName: isValidModelName
};
