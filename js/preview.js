(function () {
  "use strict";

  let projectFiles = {};
  let currentPage = "index.html";
  let activeDevice = "desktop";
  let lastDocument = "";

  function resolvePath(fromPath, href) {
    const value = String(href || "").trim();
    if (!value || value.startsWith("#")) return null;
    let url;
    try { url = new URL(value, "https://webbro.local/" + fromPath); } catch (_) { return null; }
    if (url.origin !== "https://webbro.local") return null;
    let path;
    try { path = decodeURIComponent(url.pathname.replace(/^\/+/, "")); } catch (_) { return null; }
    if (!path || path.split("/").some((part) => part === "..")) return null;
    return { path: path, hash: url.hash, search: url.search };
  }

  function relativeFilePath(page, reference) {
    const result = resolvePath(page, reference);
    return result ? result.path : null;
  }

  function buildDocument(path) {
    const html = projectFiles[path];
    if (typeof html !== "string") return null;
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    doc.querySelectorAll("link[rel~='stylesheet'][href]").forEach(function (link) {
      const localPath = relativeFilePath(path, link.getAttribute("href"));
      if (!localPath || typeof projectFiles[localPath] !== "string") return;
      const style = doc.createElement("style");
      style.textContent = projectFiles[localPath];
      link.replaceWith(style);
    });
    doc.querySelectorAll("script[src]").forEach(function (script) {
      const localPath = relativeFilePath(path, script.getAttribute("src"));
      if (!localPath || typeof projectFiles[localPath] !== "string") return;
      const inlineScript = doc.createElement("script");
      if (script.type) inlineScript.type = script.type;
      if (script.defer) inlineScript.defer = true;
      if (script.async) inlineScript.async = true;
      inlineScript.textContent = projectFiles[localPath].replace(/<\/script/gi, "<\\/script");
      script.replaceWith(inlineScript);
    });

    let base = doc.querySelector("base");
    if (!base) {
      base = doc.createElement("base");
      doc.head.prepend(base);
    }
    base.href = "https://webbro.local/";
    const bridge = doc.createElement("script");
    bridge.textContent = [
      "document.addEventListener('click',function(event){",
      "var link=event.target.closest('a[href]');if(!link)return;",
      "var raw=link.getAttribute('href');if(!raw||raw.charAt(0)==='#'||link.target==='_blank')return;",
      "var next;try{next=new URL(raw,document.baseURI)}catch(e){return}",
      "if(next.origin!=='https://webbro.local')return;",
      "event.preventDefault();parent.postMessage({type:'webbro:navigate',path:next.pathname.slice(1),hash:next.hash,search:next.search},'*');",
      "});"
    ].join("");
    doc.head.prepend(bridge);
    return "<!doctype html>\n" + doc.documentElement.outerHTML;
  }

  function setDevice(device) {
    activeDevice = device;
    const frame = document.getElementById("preview-frame");
    const widths = { desktop: "100%", tablet: "768px", mobile: "390px" };
    frame.style.width = widths[device] || "100%";
    frame.style.maxWidth = "100%";
    frame.classList.toggle("device-mobile", device === "mobile");
    document.querySelectorAll(".device-button").forEach(function (button) {
      const active = button.dataset.device === device;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function render(path) {
    const page = typeof projectFiles[path] === "string" ? path : "index.html";
    const source = buildDocument(page);
    if (!source) return false;
    currentPage = page;
    lastDocument = source;
    const frame = document.getElementById("preview-frame");
    frame.hidden = false;
    frame.srcdoc = source;
    document.getElementById("preview-empty").hidden = true;
    document.getElementById("preview-address").textContent = "your-site.preview/" + page;
    setDevice(activeDevice);
    return true;
  }

  window.addEventListener("message", function (event) {
    const frame = document.getElementById("preview-frame");
    if (!frame || event.source !== frame.contentWindow || !event.data || event.data.type !== "webbro:navigate") return;
    if (typeof event.data.path !== "string") return;
    const next = resolvePath(currentPage, event.data.path + (event.data.search || "") + (event.data.hash || ""));
    if (next && projectFiles[next.path]) render(next.path);
  });

  window.WBPreview = {
    update: function (files) {
      projectFiles = Object.assign({}, files || {});
      currentPage = Object.prototype.hasOwnProperty.call(projectFiles, currentPage) ? currentPage : "index.html";
      if (projectFiles["index.html"]) render(currentPage);
      else {
        document.getElementById("preview-frame").hidden = true;
        document.getElementById("preview-empty").hidden = false;
        document.getElementById("preview-address").textContent = "your-site.preview";
        lastDocument = "";
      }
    },
    refresh: function () { render(currentPage); },
    setDevice: setDevice,
    open: function () {
      if (!lastDocument) throw new Error("There is no website preview to open yet.");
      const url = URL.createObjectURL(new Blob([lastDocument], { type: "text/html" }));
      const opened = window.open(url, "_blank");
      if (!opened) {
        URL.revokeObjectURL(url);
        throw new Error("The preview tab was blocked. Allow pop-ups for this page and try again.");
      }
      opened.opener = null;
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    },
    getCurrentPage: function () { return currentPage; }
  };
})();
