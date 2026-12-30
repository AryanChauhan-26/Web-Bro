(function () {
  "use strict";

  let files = {};
  let selectedPath = "";
  let onSave = null;
  let dirty = false;

  function extension(path) {
    const name = path.split("/").pop();
    const dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  }

  function markFor(path) {
    const ext = extension(path);
    if (ext === "html" || ext === "htm") return "◇";
    if (ext === "css") return "◈";
    if (ext === "js") return "⌘";
    return "•";
  }

  function languageFor(path) {
    const ext = extension(path);
    return ({ html: "HTML", htm: "HTML", css: "CSS", js: "JavaScript", json: "JSON", md: "Markdown", svg: "SVG" })[ext] || "Plain text";
  }

  function updateDirty() {
    const editor = document.getElementById("code-editor");
    const saveButton = document.getElementById("save-file-button");
    const dot = document.getElementById("editor-unsaved");
    dirty = !!selectedPath && editor.value !== files[selectedPath];
    saveButton.disabled = !dirty;
    dot.hidden = !dirty;
  }

  function renderList() {
    const list = document.getElementById("file-list");
    list.replaceChildren();
    const paths = Object.keys(files).sort(function (a, b) {
      if (a === "index.html") return -1;
      if (b === "index.html") return 1;
      return a.localeCompare(b);
    });
    paths.forEach(function (path) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "file-item" + (path === selectedPath ? " is-active" : "");
      button.setAttribute("role", "treeitem");
      button.setAttribute("aria-selected", String(path === selectedPath));
      button.title = path;
      const glyph = document.createElement("span");
      glyph.className = "file-glyph";
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = markFor(path);
      const label = document.createElement("span");
      label.className = "file-path";
      label.textContent = path;
      button.append(glyph, label);
      button.addEventListener("click", function () { select(path); });
      list.append(button);
    });
    document.getElementById("file-count").textContent = String(paths.length);
    document.getElementById("status-files").textContent = paths.length
      ? paths.length + (paths.length === 1 ? " file" : " files")
      : "No files yet";
  }

  function select(path, discardChanges) {
    if (!Object.prototype.hasOwnProperty.call(files, path)) return;
    if (dirty && !discardChanges && !window.confirm("Discard your unsaved changes to " + selectedPath + "?")) return;
    selectedPath = path;
    const editor = document.getElementById("code-editor");
    editor.disabled = false;
    editor.value = files[path];
    document.getElementById("editor-file-name").textContent = path;
    document.getElementById("editor-file-mark").textContent = markFor(path);
    document.getElementById("editor-language").textContent = languageFor(path);
    renderList();
    updateDirty();
  }

  async function saveCurrent() {
    if (!dirty) return true;
    if (typeof onSave !== "function") throw new Error("The code editor is not connected to project storage.");
    const path = selectedPath;
    const content = document.getElementById("code-editor").value;
    const updated = await onSave(path, content);
    files = Object.assign({}, updated);
    document.getElementById("code-editor").value = files[path];
    renderList();
    updateDirty();
    return true;
  }

  window.WBEditor = {
    init: function (options) {
      onSave = options && options.onSave;
      document.getElementById("code-editor").addEventListener("input", updateDirty);
      document.getElementById("save-file-button").addEventListener("click", function () {
        saveCurrent().catch(function (error) {
          if (window.WBApp) window.WBApp.notify(error.message, "error");
        });
      });
    },
    render: function (nextFiles, force) {
      files = Object.assign({}, nextFiles || {});
      if (!Object.prototype.hasOwnProperty.call(files, selectedPath)) selectedPath = "";
      renderList();
      if (!selectedPath && files["index.html"]) {
        select("index.html", true);
      } else if (selectedPath && force) {
        select(selectedPath, true);
      } else if (!selectedPath) {
        document.getElementById("code-editor").value = "";
        document.getElementById("code-editor").disabled = true;
        document.getElementById("editor-file-name").textContent = "Select a file";
        document.getElementById("editor-file-mark").textContent = "◇";
        document.getElementById("editor-language").textContent = "—";
        updateDirty();
      }
    },
    addFile: function (path, content) {
      if (Object.prototype.hasOwnProperty.call(files, path)) throw new Error("A file already exists at " + path + ".");
      files[path] = content;
      renderList();
      select(path, true);
    },
    selectFile: function (path) { select(path, true); },
    saveCurrent: saveCurrent,
    isDirty: function () { return dirty; },
    getFiles: function () { return Object.assign({}, files); }
  };
})();
