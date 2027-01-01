(function () {
  "use strict";

  const BASE_STORAGE_KEY = "webbro.workspace.v1";
  const SESSION_KEY = "webbro.localAuth.session";
  const HISTORY_LIMIT = 20;

  function storageKey() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      const session = raw ? JSON.parse(raw) : null;
      if (session && typeof session.id === "string" && session.id) {
        return BASE_STORAGE_KEY + "." + session.id;
      }
    } catch (_) {}
    return BASE_STORAGE_KEY;
  }

  const STORAGE_KEY = storageKey();

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function createProject(name) {
    const now = new Date().toISOString();
    return {
      id: makeId(),
      name: name || "Untitled project",
      files: {},
      versions: [],
      messages: [],
      createdAt: now,
      updatedAt: now
    };
  }

  function readWorkspace() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      throw new Error("Web Bro could not read browser storage: " + error.message);
    }
    if (!raw) {
      const project = createProject("Untitled project");
      return { activeId: project.id, projects: [project] };
    }
    try {
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.projects)) throw new Error("Invalid workspace format.");
      const projects = data.projects.filter((project) =>
        project && typeof project.id === "string" && project.files && typeof project.files === "object"
      );
      if (!projects.length) {
        const project = createProject("Untitled project");
        return { activeId: project.id, projects: [project] };
      }
      const activeId = projects.some((project) => project.id === data.activeId)
        ? data.activeId
        : projects[0].id;
      return { activeId, projects };
    } catch (error) {
      throw new Error("Web Bro could not read saved project data: " + error.message);
    }
  }

  let workspace = readWorkspace();

  function activeProject() {
    const project = workspace.projects.find((item) => item.id === workspace.activeId);
    if (!project) throw new Error("The active project could not be found.");
    return project;
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch (error) {
      const reason = error && error.name === "QuotaExceededError"
        ? "Browser storage is full. Export your project and remove older project data."
        : "Web Bro could not save to browser storage: " + (error.message || "Unknown storage error.");
      throw new Error(reason);
    }
  }

  function updateProject(mutator) {
    const original = activeProject();
    const project = JSON.parse(JSON.stringify(original));
    mutator(project);
    project.updatedAt = new Date().toISOString();
    const index = workspace.projects.findIndex((item) => item.id === project.id);
    workspace.projects[index] = project;
    try {
      persist();
    } catch (error) {
      workspace.projects[index] = original;
      throw error;
    }
    return project;
  }

  function snapshot(project, reason) {
    project.versions.unshift({
      id: makeId(),
      reason: reason || "Saved changes",
      createdAt: new Date().toISOString(),
      files: JSON.parse(JSON.stringify(project.files))
    });
    project.versions = project.versions.slice(0, HISTORY_LIMIT);
  }

  window.WBStorage = {
    getProject: activeProject,
    getProjects: function () {
      return workspace.projects.map(function (project) {
        return { id: project.id, name: project.name, updatedAt: project.updatedAt };
      });
    },
    switchProject: function (id) {
      if (!workspace.projects.some((project) => project.id === id)) {
        throw new Error("That project is no longer available.");
      }
      const previousId = workspace.activeId;
      workspace.activeId = id;
      try {
        persist();
      } catch (error) {
        workspace.activeId = previousId;
        throw error;
      }
      return activeProject();
    },
    getMessages: function () { return activeProject().messages || []; },
    getPendingPlan: function () { return activeProject().pendingPlan || null; },
    setPendingPlan: function (plan) {
      return updateProject(function (project) { project.pendingPlan = plan || null; });
    },
    saveSettings: function (settings) {
      return updateProject(function (project) { project.settings = JSON.parse(JSON.stringify(settings)); });
    },
    addMessage: function (message) {
      updateProject(function (project) {
        project.messages = project.messages || [];
        project.messages.push(message);
        project.messages = project.messages.slice(-300);
      });
    },
    setName: function (name) {
      return updateProject(function (project) { project.name = name; });
    },
    saveFiles: function (files, reason) {
      return updateProject(function (project) {
        snapshot(project, reason);
        project.files = JSON.parse(JSON.stringify(files));
      });
    },
    addFile: function (path, content) {
      return updateProject(function (project) {
        if (Object.prototype.hasOwnProperty.call(project.files, path)) {
          throw new Error("A file already exists at " + path + ".");
        }
        snapshot(project, "Before adding " + path);
        project.files[path] = content;
      });
    },
    getVersions: function () { return activeProject().versions || []; },
    restoreVersion: function (versionId) {
      return updateProject(function (project) {
        const version = (project.versions || []).find((item) => item.id === versionId);
        if (!version) throw new Error("That saved version is no longer available.");
        snapshot(project, "Before restoring a previous version");
        project.files = JSON.parse(JSON.stringify(version.files));
      });
    },
    undo: function () {
      return updateProject(function (project) {
        const version = (project.versions || []).shift();
        if (!version) throw new Error("There is no earlier file version to restore.");
        project.files = JSON.parse(JSON.stringify(version.files));
      });
    },
    createProject: function () {
      const project = createProject("Untitled project");
      workspace.projects.unshift(project);
      workspace.activeId = project.id;
      try {
        persist();
      } catch (error) {
        workspace.projects.shift();
        workspace.activeId = workspace.projects[0] ? workspace.projects[0].id : "";
        throw error;
      }
      return project;
    },
    save: persist
  };
})();
