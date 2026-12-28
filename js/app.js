(function () {
  "use strict";

  const state = {
    messages: [],
    files: {},
    pendingPlan: null,
    busy: false,
    settings: null,
    toastTimer: null
  };
  const roleLabels = {
    user: "You",
    thinker: "Thinker",
    designer: "Designer",
    coder: "Coder",
    review: "Review"
  };
  const roleMarks = { user: "Y", thinker: "T", designer: "D", coder: "C", review: "✓" };

  function byId(id) { return document.getElementById(id); }

  function notify(message, type) {
    const region = byId("toast-region");
    const toast = document.createElement("div");
    toast.className = "toast " + (type === "error" ? "toast-error" : "toast-success");
    const mark = document.createElement("span");
    mark.className = "toast-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = type === "error" ? "!" : "✓";
    const text = document.createElement("span");
    text.textContent = message;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    close.addEventListener("click", function () { toast.remove(); });
    toast.append(mark, text, close);
    region.append(toast);
    window.setTimeout(function () { toast.remove(); }, type === "error" ? 8000 : 4000);
  }

  function updateProjectHeading() {
    const project = WBStorage.getProject();
    byId("project-name").textContent = project.name || "Untitled project";
    document.title = (project.name || "Untitled project") + " — Web Bro";
    byId("save-state").textContent = "Saved locally";
    renderProjectsMiniList();
  }

  function renderProjectsMiniList() {
    const list = byId("your-projects-mini-list");
    if (!list) return;
    const current = WBStorage.getProject();
    const projects = WBStorage.getProjects().slice(0, 3);
    list.replaceChildren();
    projects.forEach(function (project) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "project-mini-item" + (project.id === current.id ? " is-active" : "");
      const meta = document.createElement("div");
      meta.className = "project-mini-meta";
      const strong = document.createElement("strong");
      strong.textContent = project.name || "Untitled project";
      const span = document.createElement("span");
      span.textContent = project.id === current.id ? "Active project" : "Click to switch";
      meta.append(strong, span);
      const dots = document.createElement("span");
      dots.setAttribute("aria-hidden", "true");
      dots.textContent = "•••";
      dots.style.color = "var(--text-dim)";
      btn.append(meta, dots);
      btn.addEventListener("click", function () {
        if (project.id === current.id) {
          showHistory();
          return;
        }
        try {
          const switched = WBStorage.switchProject(project.id);
          state.pendingPlan = switched.pendingPlan || null;
          state.files = Object.assign({}, switched.files || {});
          refreshChat();
          setFiles(state.files, true);
          updateProjectHeading();
          notify("Switched to " + (switched.name || "project") + ".", "success");
        } catch (error) {
          notify(error.message, "error");
        }
      });
      list.append(btn);
    });
  }

  function setStatus(message) {
    byId("status-message").textContent = message;
    const working = [
      "Thinking through your request…",
      "Shaping the visual direction…",
      "Building the website…",
      "Reviewing the code…",
      "Testing AI connection…"
    ].includes(message);
    byId("save-state").textContent = working ? "Working…" : "Saved locally";
  }

  function setProgress(stage) {
    const order = ["thinking", "designing", "coding", "reviewing"];
    const currentIndex = order.indexOf(stage);
    document.querySelectorAll(".agent-step").forEach(function (step, index) {
      step.classList.toggle("is-current", stage !== "ready" && index === currentIndex);
      step.classList.toggle("is-done", stage === "ready" || (currentIndex >= 0 && index < currentIndex));
    });
    const labels = {
      thinking: "Thinking through your request…",
      designing: "Shaping the visual direction…",
      coding: "Building the website…",
      reviewing: "Reviewing the code…",
      ready: "Your website is ready",
      idle: state.files["index.html"] ? "Your website is ready" : "Ready when you are"
    };
    setStatus(labels[stage] || labels.idle);
  }

  function setBusy(busy) {
    state.busy = busy;
    byId("chat-input").setAttribute("aria-busy", String(busy));
    byId("ask-button").disabled = busy;
    byId("send-button").disabled = busy;
    byId("send-button").innerHTML = busy
      ? '<span class="button-spinner" aria-hidden="true"></span> Generating…'
      : '<span aria-hidden="true">✦</span> Generate Website <span aria-hidden="true">✦</span>';
    byId("test-connection-button").disabled = busy;
    byId("export-button").disabled = busy || !Object.keys(state.files).length;
    if (byId("banner-deploy-button")) byId("banner-deploy-button").disabled = busy || !Object.keys(state.files).length;
    byId("undo-button").disabled = busy || WBStorage.getVersions().length === 0;
  }

  function appendParagraphs(container, text) {
    String(text || "").split(/\n+/).filter(Boolean).forEach(function (line) {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      container.append(paragraph);
    });
  }

  function renderMessage(message) {
    const article = document.createElement("article");
    article.className = "message " + (message.speaker === "user" ? "user" : "assistant");
    const avatar = document.createElement("span");
    avatar.className = "message-avatar " + (message.speaker === "user" ? "" : message.speaker + "-avatar");
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = roleMarks[message.speaker] || "W";
    const body = document.createElement("div");
    body.className = "message-body";
    const author = document.createElement("div");
    author.className = "message-author";
    author.textContent = roleLabels[message.speaker] || "Web Bro";
    if (message.createdAt) {
      const time = document.createElement("span");
      time.className = "message-time";
      const date = new Date(message.createdAt);
      time.textContent = Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      author.append(time);
    }
    body.append(author);

    if (message.kind === "plan" && message.data && Array.isArray(message.data.plan)) {
      appendParagraphs(body, message.text);
      const list = document.createElement("ol");
      list.className = "plan-list";
      message.data.plan.forEach(function (item) {
        const row = document.createElement("li");
        row.textContent = item;
        list.append(row);
      });
      body.append(list);
      const isPending = state.pendingPlan && state.pendingPlan.id === message.data.id;
      if (isPending) {
        const actions = document.createElement("div");
        actions.className = "message-actions";
        const approve = document.createElement("button");
        approve.className = "button button-primary";
        approve.type = "button";
        approve.dataset.messageAction = "approve-plan";
        approve.textContent = "Approve & build";
        const refine = document.createElement("button");
        refine.className = "button button-quiet";
        refine.type = "button";
        refine.dataset.messageAction = "refine-plan";
        refine.textContent = "Adjust the plan";
        actions.append(approve, refine);
        body.append(actions);
      } else {
        const meta = document.createElement("div");
        meta.className = "message-meta";
        meta.textContent = "Plan submitted";
        body.append(meta);
      }
    } else if (message.kind === "questions" && message.data && Array.isArray(message.data.questions)) {
      appendParagraphs(body, message.text);
      const list = document.createElement("ol");
      list.className = "question-list";
      message.data.questions.forEach(function (question) {
        const row = document.createElement("li");
        row.textContent = question;
        list.append(row);
      });
      body.append(list);
    } else if (message.kind === "error") {
      const error = document.createElement("div");
      error.className = "error-card";
      error.textContent = message.text;
      body.append(error);
    } else {
      appendParagraphs(body, message.text);
    }
    article.append(avatar, body);
    byId("messages").append(article);
  }

  function refreshChat() {
    state.messages = WBStorage.getMessages().slice();
    byId("messages").replaceChildren();
    state.messages.forEach(renderMessage);
    byId("welcome-card").hidden = state.messages.length > 0;
    byId("conversation").scrollTop = byId("conversation").scrollHeight;
  }

  function addMessage(speaker, text, kind, data) {
    const message = {
      speaker: speaker,
      text: text,
      kind: kind || "text",
      data: data || null,
      createdAt: new Date().toISOString()
    };
    WBStorage.addMessage(message);
    state.messages = WBStorage.getMessages().slice();
    renderMessage(message);
    byId("welcome-card").hidden = true;
    byId("conversation").scrollTop = byId("conversation").scrollHeight;
    return message;
  }

  function setFiles(files, forceEditor) {
    state.files = Object.assign({}, files || {});
    WBPreview.update(state.files);
    WBEditor.render(state.files, forceEditor === true);
    byId("export-button").disabled = state.busy || !Object.keys(state.files).length;
    if (byId("banner-deploy-button")) byId("banner-deploy-button").disabled = state.busy || !Object.keys(state.files).length;
    byId("undo-button").disabled = WBStorage.getVersions().length === 0;
    if (state.files["index.html"]) {
      byId("preview-address").textContent = "your-site.preview/" + WBPreview.getCurrentPage();
    }
    if (!state.busy) setProgress(state.files["index.html"] ? "ready" : "idle");
  }

  function withError(error, speaker) {
    let message = error && error.message ? error.message : String(error || "An unexpected error occurred.");
    setProgress(state.files["index.html"] ? "ready" : "idle");
    try { addMessage(speaker || "thinker", message, "error"); } catch (storageError) { message = message + " " + storageError.message; }
    notify(message, "error");
  }

  function apiSettingsFromForm() {
    const settings = {
      shared: byId("same-model-toggle").checked,
      sharedModel: byId("shared-model").value.trim(),
      roles: {}
    };
    document.querySelectorAll(".role-setting").forEach(function (row) {
      settings.roles[row.dataset.role] = {
        model: row.querySelector(".role-model").value.trim()
      };
    });
    return settings;
  }

  function refreshSettingsVisibility() {
    const shared = byId("same-model-toggle").checked;
    byId("shared-model-fields").hidden = !shared;
    byId("role-settings").hidden = shared;
  }

  function fillSettingsForm() {
    const settings = state.settings;
    byId("same-model-toggle").checked = settings.shared;
    byId("shared-model").value = settings.sharedModel;
    document.querySelectorAll(".role-setting").forEach(function (row) {
      const config = settings.roles[row.dataset.role];
      row.querySelector(".role-model").value = config ? config.model : WBApi.defaults[row.dataset.role];
    });
    refreshSettingsVisibility();
  }

  function saveSettings() {
    const settings = apiSettingsFromForm();
    WBApi.setSettings(settings);
    state.settings = WBApi.getSettings();
    WBStorage.saveSettings(state.settings);
    byId("settings-dialog").close();
    notify("Model settings saved. Provider credentials remain on the local server.", "success");
  }

  function openSettings() {
    fillSettingsForm();
    byId("settings-dialog").showModal();
  }

  function renderThinking() {
    const row = document.createElement("div");
    row.className = "message thinking-indicator";
    row.id = "thinking-indicator";
    row.innerHTML = "<i></i><i></i><i></i><span>Working on it</span>";
    byId("messages").append(row);
    byId("conversation").scrollTop = byId("conversation").scrollHeight;
  }

  function removeThinking() {
    const indicator = byId("thinking-indicator");
    if (indicator) indicator.remove();
  }

  async function askThinker() {
    state.pendingPlan = null;
    WBStorage.setPendingPlan(null);
    setBusy(true);
    setProgress("thinking");
    renderThinking();
    try {
      const result = await WBAgent.think(state.messages, state.files);
      removeThinking();
      if (result.status === "questions") {
        WBStorage.setPendingPlan(null);
        addMessage("thinker", result.summary, "questions", result);
      } else {
        result.id = "plan-" + Date.now().toString(36);
        state.pendingPlan = result;
        WBStorage.setPendingPlan(result);
        if (result.projectName && (WBStorage.getProject().name === "Untitled project")) {
          WBStorage.setName(result.projectName);
          updateProjectHeading();
        }
        addMessage("thinker", result.summary, "plan", result);
      }
      setProgress(state.files["index.html"] ? "ready" : "idle");
    } catch (error) {
      removeThinking();
      withError(error, "thinker");
    } finally {
      setBusy(false);
    }
  }

  async function submitUserMessage(text) {
    if (state.busy) return;
    const value = String(text || "").trim();
    if (!value) return;
    try {
      await WBEditor.saveCurrent();
      state.files = WBEditor.getFiles();
      addMessage("user", value);
      state.pendingPlan = null;
      WBStorage.setPendingPlan(null);
      await askThinker();
    } catch (error) {
      if (state.busy) {
        removeThinking();
        setBusy(false);
      }
      withError(error, "thinker");
    }
  }

  async function askQuestion(text) {
    if (state.busy) return;
    const value = String(text || "").trim();
    if (!value) return;
    addMessage("user", value);
    setBusy(true);
    setProgress("thinking");
    renderThinking();
    try {
      await WBEditor.saveCurrent();
      state.files = WBEditor.getFiles();
      const answer = await WBApi.answer(value);
      removeThinking();
      const codeFiles = WBCodeResponse.extract(answer);
      const codePaths = Object.keys(codeFiles);
      if (codePaths.length) {
        const files = Object.assign({}, state.files, codeFiles);
        WBStorage.saveFiles(files, "AI code response");
        setFiles(files, true);
        setView("code");
        WBEditor.selectFile(codeFiles["index.html"] ? "index.html" : codePaths[0]);
        addMessage("thinker", "I added " + codePaths.length + (codePaths.length === 1 ? " file" : " files") + " to the Code section.");
      } else {
        addMessage("thinker", answer);
      }
      setProgress(state.files["index.html"] ? "ready" : "idle");
    } catch (error) {
      removeThinking();
      withError(error, "thinker");
    } finally {
      setBusy(false);
    }
  }

  async function approvePlan() {
    if (state.busy || !state.pendingPlan) return;
    const plan = state.pendingPlan;
    setBusy(true);
    try {
      await WBEditor.saveCurrent();
      state.files = WBEditor.getFiles();
      state.pendingPlan = null;
      WBStorage.setPendingPlan(null);
      addMessage("thinker", "Plan approved. Passing it to the design and build agents.", "text");
      renderThinking();
      setProgress("designing");
      const design = await WBAgent.design(state.messages, plan, state.files);
      removeThinking();
      addMessage("designer", design, "text");

      renderThinking();
      setProgress("coding");
      const code = await WBAgent.code(state.messages, plan, design, state.files);
      removeThinking();

      renderThinking();
      setProgress("reviewing");
      const review = await WBAgent.review(code.files, state.messages, plan, design);
      removeThinking();

      WBStorage.saveFiles(review.files, code.summary || "AI website update");
      setFiles(review.files, true);
      setView("code");
      WBEditor.selectFile("index.html");
      const changedCount = Object.keys(Object.assign({}, code.changes, review.changes)).length;
      addMessage("coder", code.summary + (changedCount ? " Updated " + changedCount + (changedCount === 1 ? " file." : " files.") : ""), "text");
      addMessage("review", review.summary || "The code review is complete.", "text");
      setProgress("ready");
    } catch (error) {
      removeThinking();
      withError(error, "coder");
    } finally {
      setBusy(false);
    }
  }

  function updateUndoButton() {
    byId("undo-button").disabled = WBStorage.getVersions().length === 0 || state.busy;
  }

  function undo() {
    if (state.busy || !WBStorage.getVersions().length) return;
    try {
      const project = WBStorage.undo();
      setFiles(project.files, true);
      updateProjectHeading();
      notify("Restored the previous file version.", "success");
      updateUndoButton();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  }

  function showHistory() {
    const projectList = byId("project-switch-list");
    projectList.replaceChildren();
    const activeProject = WBStorage.getProject();
    const projects = WBStorage.getProjects();
    if (projects.length > 1) {
      const heading = document.createElement("div");
      heading.className = "section-heading project-switch-heading";
      heading.textContent = "Projects";
      projectList.append(heading);
      projects.forEach(function (project) {
        const row = document.createElement("div");
        row.className = "history-item" + (project.id === activeProject.id ? " current-project" : "");
        const detail = document.createElement("div");
        detail.className = "history-detail";
        const name = document.createElement("strong");
        name.textContent = project.name || "Untitled project";
        const date = document.createElement("span");
        date.textContent = project.id === activeProject.id ? "Current project" : "Last edited " + formatDate(project.updatedAt);
        detail.append(name, date);
        row.append(detail);
        if (project.id !== activeProject.id) {
          const button = document.createElement("button");
          button.className = "button button-quiet button-small";
          button.type = "button";
          button.textContent = "Switch";
          button.addEventListener("click", function () {
            try {
              const next = WBStorage.switchProject(project.id);
              state.messages = next.messages || [];
              state.files = next.files || {};
              state.settings = next.settings || WBApi.getSettings();
              WBApi.setSettings(state.settings);
              state.settings = WBApi.getSettings();
              state.pendingPlan = next.pendingPlan || null;
              refreshChat();
              setFiles(state.files, true);
              updateProjectHeading();
              updateUndoButton();
              setView("preview");
              byId("history-dialog").close();
              notify("Switched to " + (next.name || "Untitled project") + ".", "success");
            } catch (error) {
              notify(error.message, "error");
            }
          });
          row.append(button);
        }
        projectList.append(row);
      });
    }
    const list = byId("history-list");
    list.replaceChildren();
    const versions = WBStorage.getVersions();
    if (!versions.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "Your project versions will appear here after you make a change.";
      list.append(empty);
    }
    versions.forEach(function (version) {
      const row = document.createElement("div");
      row.className = "history-item";
      const detail = document.createElement("div");
      detail.className = "history-detail";
      const name = document.createElement("strong");
      name.textContent = version.reason || "Saved version";
      const date = document.createElement("span");
      date.textContent = formatDate(version.createdAt) + " · " + Object.keys(version.files || {}).length + " files";
      detail.append(name, date);
      const restore = document.createElement("button");
      restore.className = "button button-quiet button-small";
      restore.type = "button";
      restore.textContent = "Restore";
      restore.addEventListener("click", function () {
        if (state.busy) return;
        try {
          const project = WBStorage.restoreVersion(version.id);
          setFiles(project.files, true);
          updateProjectHeading();
          updateUndoButton();
          byId("history-dialog").close();
          notify("Version restored. Your previous files were saved in history.", "success");
        } catch (error) {
          notify(error.message, "error");
        }
      });
      row.append(detail, restore);
      list.append(row);
    });
    byId("history-dialog").showModal();
  }

  function validNewPath(path) {
    return /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(path) &&
      !path.includes("//") &&
      !path.split("/").some(function (part) { return !part || part === "." || part === ".."; }) &&
      path.length <= 160;
  }

  function addNewFile(path) {
    if (!validNewPath(path)) throw new Error("Use a relative file path with letters, numbers, dots, dashes, underscores, and slashes. Do not use '..'.");
    WBStorage.addFile(path, "");
    setFiles(WBStorage.getProject().files, true);
    WBEditor.selectFile(path);
    updateUndoButton();
    setView("code");
    notify("Added " + path + ".", "success");
  }

  function setView(view) {
    const isSplit = view === "split";
    const isCode = view === "code";
    byId("preview-stage").hidden = isCode;
    byId("code-workspace").hidden = !isSplit && !isCode;
    byId("code-workspace").classList.toggle("is-full", isCode);
    document.querySelectorAll(".view-tab[data-view]").forEach(function (tab) {
      const active = tab.dataset.view === view;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
  }

  function openNewProject() {
    byId("new-project-dialog").showModal();
  }

  function createNewProject() {
    try {
      const previousSettings = state.settings;
      const project = WBStorage.createProject();
      state.pendingPlan = null;
      state.messages = [];
      state.settings = previousSettings;
      WBApi.setSettings(previousSettings);
      WBStorage.saveSettings(previousSettings);
      state.files = {};
      refreshChat();
      setFiles({}, true);
      updateProjectHeading();
      setView("preview");
      byId("new-project-dialog").close();
      updateUndoButton();
      notify("A new project is ready.", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function testConnection() {
    if (state.busy) return;
    setBusy(true);
    setStatus("Testing AI connection…");
    try {
      const result = await WBApi.testConnection("thinker");
      notify("Connected to " + result.provider + " (" + result.model + ").", "success");
      byId("settings-service-status").textContent = "Connected · " + result.model;
      byId("settings-service-status").classList.add("is-connected");
      byId("settings-service-status").previousElementSibling.classList.add("is-connected");
    } catch (error) {
      notify(error.message, "error");
      byId("settings-service-status").textContent = "Connection failed · see notification";
      byId("settings-service-status").classList.remove("is-connected");
      byId("settings-service-status").previousElementSibling.classList.remove("is-connected");
    } finally {
      setBusy(false);
      setProgress(state.files["index.html"] ? "ready" : "idle");
    }
  }

  function setKitTab(tabName) {
    document.querySelectorAll(".kit-tab").forEach(function (tab) {
      const active = tab.dataset.kitTab === tabName;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".kit-panel").forEach(function (panel) {
      panel.hidden = panel.id !== "kit-panel-" + tabName;
    });
  }

  function openStartupKit(tabName) {
    setKitTab(tabName || "idea");
    const exportBtn = byId("kit-export-button");
    if (exportBtn) exportBtn.disabled = state.busy || !Object.keys(state.files).length;
    byId("startup-kit-dialog").showModal();
  }

  function initStartupKit() {
    const checklistKey = "webbro.startupChecklist";
    let savedChecks = {};
    try {
      savedChecks = JSON.parse(localStorage.getItem(checklistKey) || "{}") || {};
    } catch (_) {}

    document.querySelectorAll("#startup-checklist input[data-check-id]").forEach(function (box) {
      box.checked = Boolean(savedChecks[box.dataset.checkId]);
      box.addEventListener("change", function () {
        savedChecks[box.dataset.checkId] = box.checked;
        try { localStorage.setItem(checklistKey, JSON.stringify(savedChecks)); } catch (_) {}
      });
    });

    document.querySelectorAll(".kit-tab").forEach(function (tab) {
      tab.addEventListener("click", function () { setKitTab(tab.dataset.kitTab); });
    });

    byId("idea-builder-form").addEventListener("submit", function (event) {
      event.preventDefault();
      if (state.busy) return;
      const idea = byId("idea-name-input").value.trim();
      const problem = byId("idea-problem-input").value.trim();
      const audience = byId("idea-audience-input").value.trim();
      const style = byId("idea-style-input").value.trim();
      if (!idea || !problem || !audience) return;
      const prompt = [
        "Build a startup idea page for: " + idea + ".",
        "Problem it solves: " + problem + ".",
        "Who it is for: " + audience + ".",
        style ? "Sections and visual style: " + style + "." : "Include clear sections for the problem, our solution, who it is for, how it works, and a call-to-action in a clean, modern style."
      ].join(" ");
      byId("startup-kit-dialog").close();
      submitUserMessage(prompt);
    });

    byId("ask-startup-plan-button").addEventListener("click", function () {
      if (state.busy) return;
      byId("startup-kit-dialog").close();
      const projectName = WBStorage.getProject().name || "my startup";
      submitUserMessage("Help me organize " + projectName + " and plan my next steps. Create a clean startup setup & launch roadmap page with sections for project goals, target audience, immediate next steps, and a launch checklist.");
    });

    byId("kit-export-button").addEventListener("click", function () {
      byId("export-button").click();
    });

    window.addEventListener("pageshow", function () {
      const shell = document.querySelector(".app-shell");
      if (shell) shell.classList.remove("is-leaving-to-kit");
    });

    if (byId("topbar-search-button")) {
      byId("topbar-search-button").addEventListener("click", function () {
        byId("chat-input").focus();
      });
    }
    window.addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        byId("chat-input").focus();
      }
    });
    if (byId("your-projects-view-all")) {
      byId("your-projects-view-all").addEventListener("click", showHistory);
    }
    if (byId("banner-preview-button")) {
      byId("banner-preview-button").addEventListener("click", function () {
        byId("open-preview-button").click();
      });
    }
    if (byId("banner-deploy-button")) {
      byId("banner-deploy-button").addEventListener("click", function () {
        byId("export-button").click();
      });
    }
    setView("split");

    document.querySelectorAll("a[data-kit-nav]").forEach(function (link) {
      link.addEventListener("click", function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const href = link.getAttribute("href");
        if (!href) return;
        event.preventDefault();
        const shell = document.querySelector(".app-shell");
        if (shell && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
          shell.classList.add("is-leaving-to-kit");
          window.setTimeout(function () { window.location.href = href; }, 220);
        } else {
          window.location.href = href;
        }
      });
    });
  }

  function triggerStudioEntrance() {
    const shell = document.querySelector(".app-shell");
    if (!shell) return;
    let fromLogin = false;
    try {
      fromLogin = sessionStorage.getItem("webbro.justLoggedIn") === "1";
      if (fromLogin) sessionStorage.removeItem("webbro.justLoggedIn");
    } catch (_) {}
    shell.classList.add("is-entering");
    if (fromLogin) shell.classList.add("is-from-login");
  }

  async function init() {
    await WBApi.ready;
    triggerStudioEntrance();
    const project = WBStorage.getProject();
    state.files = Object.assign({}, project.files || {});
    state.settings = project.settings ? project.settings : WBApi.getSettings();
    WBApi.setSettings(state.settings);
    state.settings = WBApi.getSettings();
    state.pendingPlan = WBStorage.getPendingPlan();
    refreshChat();
    updateProjectHeading();
    setFiles(state.files, true);
    updateUndoButton();
    WBEditor.init({
      onSave: function (path, content) {
        const next = Object.assign({}, state.files);
        next[path] = content;
        const updated = WBStorage.saveFiles(next, "Edited " + path);
        setFiles(updated.files, false);
        updateUndoButton();
        notify("Saved " + path + " and refreshed the preview.", "success");
        return updated.files;
      }
    });
    WBEditor.render(state.files, true);

    byId("chat-form").addEventListener("submit", function (event) {
      event.preventDefault();
      const input = byId("chat-input");
      const value = input.value;
      if (!value.trim() || state.busy) return;
      input.value = "";
      input.placeholder = "Describe what you'd like to build…";
      askQuestion(value);
    });
    byId("send-button").addEventListener("click", function () {
      const input = byId("chat-input");
      const value = input.value;
      if (!value.trim() || state.busy) return;
      input.value = "";
      input.placeholder = "Describe what you'd like to build…";
      submitUserMessage(value);
    });
    byId("chat-input").addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        byId("chat-form").requestSubmit();
      }
    });
    byId("messages").addEventListener("click", function (event) {
      const action = event.target.closest("[data-message-action]");
      if (!action) return;
      if (action.dataset.messageAction === "approve-plan") approvePlan();
      if (action.dataset.messageAction === "refine-plan") {
        state.pendingPlan = null;
        try { WBStorage.setPendingPlan(null); } catch (error) { notify(error.message, "error"); }
        byId("chat-input").placeholder = "Tell me what you'd like to change about the plan…";
        byId("chat-input").focus();
      }
    });
    document.querySelectorAll(".prompt-chip").forEach(function (chip) {
      chip.addEventListener("click", function () { submitUserMessage(chip.dataset.prompt); });
    });
    document.querySelectorAll(".device-button").forEach(function (button) {
      button.addEventListener("click", function () { WBPreview.setDevice(button.dataset.device); });
    });
    document.querySelectorAll(".view-tab").forEach(function (tab) {
      tab.addEventListener("click", function () { setView(tab.dataset.view); });
    });
    initStartupKit();
    byId("history-button").addEventListener("click", showHistory);
    byId("settings-button").addEventListener("click", openSettings);
    byId("save-settings-button").addEventListener("click", function () {
      try { saveSettings(); } catch (error) { notify(error.message, "error"); }
    });
    byId("same-model-toggle").addEventListener("change", refreshSettingsVisibility);
    document.querySelectorAll("[data-close-dialog]").forEach(function (button) {
      button.addEventListener("click", function () { byId(button.dataset.closeDialog).close(); });
    });
    [byId("settings-dialog"), byId("history-dialog"), byId("new-project-dialog"), byId("add-file-dialog"), byId("startup-kit-dialog")].forEach(function (dialog) {
      dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close();
      });
    });
    byId("new-project-button").addEventListener("click", openNewProject);
    byId("confirm-new-project").addEventListener("click", createNewProject);
    byId("undo-button").addEventListener("click", undo);
    byId("refresh-preview").addEventListener("click", function () { WBPreview.refresh(); });
    byId("open-preview-button").addEventListener("click", function () {
      try { WBPreview.open(); } catch (error) { notify(error.message, "error"); }
    });
    byId("test-connection-button").addEventListener("click", testConnection);
    byId("logout-button").addEventListener("click", async function () {
      byId("logout-button").disabled = true;
      try {
        const response = await fetch("/api/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: "{}"
        });
        if (!response.ok) {
          let data = {};
          try { data = await response.json(); } catch (_) {}
          throw new Error(data.error || "Could not end the Web Bro session.");
        }
        try { localStorage.removeItem("webbro.localAuth.session"); } catch (_) {}
        window.location.replace("../index.html");
      } catch (error) {
        try {
          if (localStorage.getItem("webbro.localAuth.session")) {
            localStorage.removeItem("webbro.localAuth.session");
            window.location.replace("../index.html");
            return;
          }
        } catch (_) {}
        byId("logout-button").disabled = false;
        notify(error.message || "Could not contact the local Web Bro server.", "error");
      }
    });
    byId("export-button").addEventListener("click", function () {
      try {
        const filename = WBExport.download(state.files, WBStorage.getProject().name);
        notify("Downloaded " + filename + ".", "success");
      } catch (error) {
        notify(error.message, "error");
      }
    });
    byId("start-building-button").addEventListener("click", function () { byId("chat-input").focus(); });
    byId("add-file-button").addEventListener("click", function () {
      byId("new-file-path").value = "";
      byId("add-file-dialog").showModal();
      byId("new-file-path").focus();
    });
    byId("add-file-form").addEventListener("submit", function (event) {
      event.preventDefault();
      try {
        addNewFile(byId("new-file-path").value.trim());
        byId("add-file-dialog").close();
      } catch (error) {
        notify(error.message, "error");
      }
    });
    window.addEventListener("beforeunload", function (event) {
      if (!WBEditor.isDirty()) return;
      event.preventDefault();
      event.returnValue = "";
    });
    fetch("/api/auth/status", { cache: "no-store", credentials: "same-origin" })
      .then(function (response) {
        if (!response.ok) throw new Error("Could not verify the Web Bro account session.");
        return response.json();
      })
      .then(function (session) {
        if (!session.authenticated) {
          window.location.replace("../login.html");
          return;
        }
        byId("account-email").textContent = session.email;
        byId("account-email").title = session.name
          ? session.name + " · User ID: " + session.id
          : "User ID: " + session.id;
        fetch("/api/credits/claim-daily", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin"
        })
          .then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
          .then(function (result) {
            if (!result.ok) throw new Error(result.data.error || "Could not claim free credits.");
            byId("free-credit-badge").textContent = "Free credits: " + result.data.balance;
            if (result.data.claimed) notify("10 free Copilot Fusion credits added today.", "success");
          })
          .catch(function (error) { notify(error.message, "error"); });
      })
      .catch(function () {
        try {
          const raw = localStorage.getItem("webbro.localAuth.session");
          const localSession = raw ? JSON.parse(raw) : null;
          if (localSession && localSession.authenticated && localSession.email) {
            byId("account-email").textContent = localSession.email;
            return;
          }
        } catch (_) {}
        window.location.replace("../login.html");
      });

    try {
      const pendingPrompt = localStorage.getItem("webbro.pendingStartupPrompt");
      if (pendingPrompt && pendingPrompt.trim()) {
        localStorage.removeItem("webbro.pendingStartupPrompt");
        submitUserMessage(pendingPrompt.trim());
      }
    } catch (_) {}
  }

  window.WBApp = { notify: notify };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
