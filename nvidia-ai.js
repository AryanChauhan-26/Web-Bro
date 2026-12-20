"use strict";

const NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function isValidModelName(model) {
  return typeof model === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(model);
}

async function generate(input, fetchImpl, apiKey) {
  if (!apiKey) {
    throw Object.assign(new Error("NVIDIA_API_KEY is not configured."), { status: 503 });
  }

  const request = fetchImpl || fetch;
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);
    try {
      let response;
      try {
        response = await request(NVIDIA_API_URL, {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + apiKey,
            "Content-Type": "application/json"
          },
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
            temperature: input.test ? 0 : 0.35,
            max_tokens: input.test ? 128 : 16384,
            chat_template_kwargs: { enable_thinking: false },
            stream: false
          }),
          signal: controller.signal
        });
      } catch (error) {
        if (error && error.name === "AbortError") {
          throw Object.assign(new Error("The NVIDIA AI request timed out. Try again or choose a smaller model."), { status: 504 });
        }
        throw Object.assign(new Error("Could not reach the NVIDIA AI API. Check your internet connection and try again."), { status: 503 });
      }

      let data;
      try {
        data = await response.json();
      } catch (_) {
        throw Object.assign(new Error("NVIDIA AI returned an unreadable response. Try again."), { status: 502 });
      }
      if (!response.ok) {
        const detail = data.error && typeof data.error.message === "string"
          ? data.error.message
          : "";
        const error = Object.assign(
          new Error("NVIDIA AI request failed (HTTP " + response.status + ")" + (detail ? ": " + detail.slice(0, 400) : ".")),
          { status: response.status === 401 || response.status === 403 ? 503 : 502 }
        );
        if (RETRYABLE_STATUS.has(response.status) && attempt < MAX_ATTEMPTS) {
          lastError = error;
          await new Promise(function (resolve) { setTimeout(resolve, 500 * attempt); });
          continue;
        }
        throw error;
      }

      const content = data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : "";
      if (typeof content !== "string" || !content.trim()) {
        const error = Object.assign(
          new Error("NVIDIA AI returned an empty response. Check the selected model and try again."),
          { status: 502 }
        );
        if (attempt < MAX_ATTEMPTS) {
          lastError = error;
          await new Promise(function (resolve) { setTimeout(resolve, 500 * attempt); });
          continue;
        }
        throw error;
      }
      return content.trim();
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || new Error("NVIDIA AI request failed.");
}

module.exports = {
  generate: generate,
  isValidModelName: isValidModelName
};
