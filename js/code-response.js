(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.WBCodeResponse = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  function inferLanguage(content) {
    const source = String(content || "").trim();
    if (/^<!doctype html>|<html[\s>]/i.test(source)) return "html";
    if (/^(?:@media|@keyframes|[.#]?[A-Za-z_-][\w-]*\s*\{)/m.test(source)) return "css";
    if (/^(?:import |export |const |let |var |function |document\.|window\.)/m.test(source)) return "javascript";
    return "";
  }

  function pathFor(language, content) {
    const normalized = String(language || "").toLowerCase();
    if (normalized === "html" || normalized === "htm") return "index.html";
    if (normalized === "css") return "style.css";
    if (["js", "javascript", "typescript", "ts"].includes(normalized)) return "script.js";
    const inferred = inferLanguage(content);
    return inferred ? pathFor(inferred, "") : "";
  }

  function extract(text) {
    const files = {};
    const pattern = /```(?:([A-Za-z0-9_-]+)\s*)?\n([\s\S]*?)```/g;
    let match;
    while ((match = pattern.exec(String(text || ""))) !== null) {
      const content = match[2].trim();
      const filePath = pathFor(match[1], content);
      if (!filePath || !content) continue;
      if (Object.prototype.hasOwnProperty.call(files, filePath)) {
        throw new Error("The AI returned more than one " + filePath + " code block.");
      }
      files[filePath] = content;
    }
    return files;
  }

  return { extract: extract };
});
