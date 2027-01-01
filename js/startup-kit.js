(function () {
  "use strict";

  const PENDING_PROMPT_KEY = "webbro.pendingStartupPrompt";
  const CHECKLIST_KEY = "webbro.startupChecklist";

  const TEMPLATES = [
    {
      id: "saas-mvp",
      category: "saas",
      badge: "SaaS & AI",
      title: "AI Micro-SaaS Waitlist",
      description: "Validate a software or AI tool before writing heavy backend code. Highlights the pain point, live workflow preview, pricing tiers, and early-access signup.",
      tags: ["Problem & Solution", "Pricing", "Waitlist"],
      prompt: "Build a clean, modern SaaS startup landing page for an AI productivity tool. Include a hero with a clear value proposition and waitlist signup, a Problem vs. Solution section, a 3-step How It Works breakdown, simple transparent pricing tiers, and an FAQ."
    },
    {
      id: "student-campus",
      category: "student",
      badge: "Student",
      title: "Campus & Student Startup",
      description: "Made for student founders launching a campus app, study tool, or club platform. Clear problem story, student benefits, and quick onboarding.",
      tags: ["Campus Focus", "How It Works", "Sign Up"],
      prompt: "Create an energetic, approachable startup website for a student-built campus platform. Explain the everyday student problem, our simple solution, who it is for, 3 key benefits, student testimonials placeholder-free social proof structure, and a get-started call to action."
    },
    {
      id: "creator-product",
      category: "creator",
      badge: "Creator",
      title: "Digital Product & Course",
      description: "Launch an e-book, template pack, newsletter, or cohort course with a clear transformation story and creator bio.",
      tags: ["Offer", "Curriculum", "Creator Bio"],
      prompt: "Design a crisp landing page for a creator launching a digital toolkit and community. Include who it is for, what problem it solves, what is inside the kit, an about-the-creator section, and a clear call to action."
    },
    {
      id: "local-service",
      category: "local",
      badge: "Local & Service",
      title: "Local Business & Service",
      description: "Turn a local idea—delivery, tutoring, studio, or repair—into a trustworthy storefront with services, hours, and booking.",
      tags: ["Services", "Local Trust", "Booking"],
      prompt: "Build a warm, trustworthy website for a modern local service startup. Highlight the neighborhood problem we solve, our service packages, how booking works in 3 steps, service area/hours, and a contact or booking request form."
    },
    {
      id: "open-source-project",
      category: "opensource",
      badge: "Open Source",
      title: "Open-Source Project Hub",
      description: "Give your open-source tool or developer library a polished home with quick-start install steps, feature cards, and contributor guide.",
      tags: ["Quick Start", "Features", "Contributors"],
      prompt: "Create a sharp, developer-friendly landing page for an open-source project. Include a clear tagline, copyable quick-start command block, core features grid, a 4-item public roadmap, and a How to Contribute section."
    },
    {
      id: "startup-pitch",
      category: "saas",
      badge: "Pitch Page",
      title: "One-Page Startup Pitch",
      description: "Share your vision with co-founders, mentors, or early angels: problem, solution, market, traction goals, and next milestones.",
      tags: ["Problem", "Market", "Milestones"],
      prompt: "Design an executive-clean one-page startup pitch website. Include sections for The Problem, Our Solution, Target Audience, Why Now, Product Roadmap milestones, and a Contact / Join Us section."
    }
  ];

  let activeFilter = "all";
  let lastRoadmap = null;

  function byId(id) {
    return document.getElementById(id);
  }

  function notify(message, type) {
    const region = byId("toast-region");
    if (!region) return;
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
    window.setTimeout(function () { toast.remove(); }, type === "error" ? 7000 : 4000);
  }

  let isNavigating = false;

  function navigateSmoothly(url) {
    if (!url || isNavigating) return;
    isNavigating = true;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.location.assign(url);
      return;
    }
    document.body.classList.add("is-leaving");
    window.setTimeout(function () {
      window.location.assign(url);
    }, 180);
  }

  function sendToStudio(promptText) {
    try {
      localStorage.setItem(PENDING_PROMPT_KEY, String(promptText || "").trim());
    } catch (_) {}
    navigateSmoothly("./index.html");
  }

  function triggerClickEffects(target, event) {
    if (!target || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    target.classList.remove("is-click-pulsing");
    void target.offsetWidth;
    target.classList.add("is-click-pulsing");

    target.classList.add("wb-ripple-host");
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height, 40);
    const ripple = document.createElement("span");
    ripple.className = "wb-ripple";
    ripple.style.width = size + "px";
    ripple.style.height = size + "px";
    const x = event && typeof event.clientX === "number" && event.clientX ? event.clientX - rect.left : rect.width / 2;
    const y = event && typeof event.clientY === "number" && event.clientY ? event.clientY - rect.top : rect.height / 2;
    ripple.style.left = (x - size / 2) + "px";
    ripple.style.top = (y - size / 2) + "px";
    target.append(ripple);
    window.setTimeout(function () { ripple.remove(); }, 500);
  }

  function initClickAnimations() {
    document.addEventListener("click", function (event) {
      const clickable = event.target.closest("button, .hub-option-card, .filter-pill, .check-item, .kit-nav a, .top-actions a");
      if (clickable && !clickable.disabled) {
        triggerClickEffects(clickable, event);
      }

      const navLink = event.target.closest("a[data-smooth-nav]");
      if (navLink && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        const href = navLink.getAttribute("href");
        if (href) {
          event.preventDefault();
          navigateSmoothly(href);
        }
      }
    });
  }

  function renderTemplates() {
    const grid = byId("template-grid");
    if (!grid) return;
    grid.innerHTML = "";
    const list = activeFilter === "all"
      ? TEMPLATES
      : TEMPLATES.filter(function (item) { return item.category === activeFilter; });

    list.forEach(function (item, idx) {
      const card = document.createElement("article");
      card.className = "template-card";
      card.style.animationDelay = (idx * 45) + "ms";

      const top = document.createElement("div");
      const badge = document.createElement("span");
      badge.className = "template-badge";
      badge.textContent = item.badge;
      const title = document.createElement("h3");
      title.textContent = item.title;
      const desc = document.createElement("p");
      desc.textContent = item.description;
      const tags = document.createElement("div");
      tags.className = "template-tags";
      item.tags.forEach(function (tagText) {
        const tag = document.createElement("span");
        tag.className = "template-tag";
        tag.textContent = tagText;
        tags.append(tag);
      });
      top.append(badge, title, desc, tags);

      const action = document.createElement("button");
      action.type = "button";
      action.className = "button button-primary button-small";
      action.textContent = "Build this in Studio →";
      action.addEventListener("click", function () {
        sendToStudio(item.prompt);
      });

      card.append(top, action);
      grid.append(card);
    });
  }

  function buildFallbackRoadmap(idea, stage, timeline) {
    return {
      title: "Roadmap: " + idea.slice(0, 60),
      badge: stage + " · " + timeline,
      phases: [
        {
          title: "Phase 1: Validate Problem & Audience",
          timeframe: "Step 1",
          tasks: [
            "Write a one-sentence summary of who your user is and the exact problem you solve.",
            "Talk to 5 potential users (classmates, founders, or customers) to confirm the pain point.",
            "List the top 3 features your first version actually needs—cut everything else."
          ]
        },
        {
          title: "Phase 2: Build Your Startup Idea Page",
          timeframe: "Step 2",
          tasks: [
            "Open Web Bro Studio and generate a landing page explaining the problem, solution, and target audience.",
            "Add a clear call-to-action (waitlist, sign-up, or contact form).",
            "Test the preview across desktop, tablet, and mobile widths."
          ]
        },
        {
          title: "Phase 3: Review & Launch",
          timeframe: "Step 3",
          tasks: [
            "Inspect your copy, links, and code in the Studio Code tab.",
            "Export your project as a ZIP archive and deploy to Vercel or Netlify.",
            "Share the live link with your first 10 target users and collect feedback."
          ]
        },
        {
          title: "Phase 4: Iterate & Grow",
          timeframe: "Step 4",
          tasks: [
            "Review what visitors clicked or asked about most.",
            "Refine your website messaging and add requested sections in Studio.",
            "Document your next 30-day goals and share progress with early supporters."
          ]
        }
      ]
    };
  }

  function parseRoadmapResponse(raw, idea, stage, timeline) {
    let cleaned = String(raw || "").trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
    const parsed = JSON.parse(cleaned);
    if (!parsed || !Array.isArray(parsed.phases) || !parsed.phases.length) {
      throw new Error("Invalid roadmap structure.");
    }
    return {
      title: parsed.title || ("Roadmap: " + idea.slice(0, 60)),
      badge: stage + " · " + timeline,
      phases: parsed.phases.slice(0, 5).map(function (phase, idx) {
        return {
          title: String(phase.title || ("Phase " + (idx + 1))),
          timeframe: String(phase.timeframe || ("Step " + (idx + 1))),
          tasks: Array.isArray(phase.tasks) ? phase.tasks.map(String).filter(Boolean).slice(0, 6) : []
        };
      })
    };
  }

  function renderRoadmap(roadmap) {
    lastRoadmap = roadmap;
    byId("roadmap-empty").hidden = true;
    byId("roadmap-output").hidden = false;
    byId("roadmap-badge").textContent = roadmap.badge || "Roadmap";
    byId("roadmap-output-title").textContent = roadmap.title || "Startup Execution Roadmap";

    const container = byId("roadmap-phases");
    container.innerHTML = "";
    roadmap.phases.forEach(function (phase, idx) {
      const box = document.createElement("div");
      box.className = "roadmap-phase";
      box.style.animationDelay = (idx * 70) + "ms";

      const head = document.createElement("div");
      head.className = "roadmap-phase-head";
      const h4 = document.createElement("h4");
      h4.textContent = phase.title;
      const time = document.createElement("span");
      time.className = "roadmap-phase-time";
      time.textContent = phase.timeframe;
      head.append(h4, time);

      const ul = document.createElement("ul");
      ul.className = "roadmap-tasks";
      phase.tasks.forEach(function (task) {
        const li = document.createElement("li");
        const label = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        const span = document.createElement("span");
        span.textContent = task;
        label.append(cb, span);
        li.append(label);
        ul.append(li);
      });

      box.append(head, ul);
      container.append(box);
    });
  }

  function roadmapToMarkdown(roadmap) {
    const lines = ["# " + roadmap.title, "", "*" + roadmap.badge + "*", ""];
    roadmap.phases.forEach(function (phase) {
      lines.push("## " + phase.title + " (" + phase.timeframe + ")");
      phase.tasks.forEach(function (task) {
        lines.push("- [ ] " + task);
      });
      lines.push("");
    });
    return lines.join("\n");
  }

  function initPitchHelper() {
    const who = byId("pitch-who");
    const problem = byId("pitch-problem");
    const solution = byId("pitch-solution");
    const preview = byId("pitch-preview");
    if (!who || !problem || !solution || !preview) return;

    function currentPitch() {
      const w = who.value.trim() || "[who]";
      const p = problem.value.trim() || "[problem]";
      const s = solution.value.trim() || "[solution]";
      return "We help " + w + " solve " + p + " with " + s + ".";
    }

    function updatePreview() {
      const w = who.value.trim() || "[who]";
      const p = problem.value.trim() || "[problem]";
      const s = solution.value.trim() || "[solution]";
      preview.innerHTML = "";
      preview.append("We help ");
      const wEl = document.createElement("strong");
      wEl.textContent = w;
      preview.append(wEl, " solve ");
      const pEl = document.createElement("strong");
      pEl.textContent = p;
      preview.append(pEl, " with ");
      const sEl = document.createElement("strong");
      sEl.textContent = s;
      preview.append(sEl, ".");
    }

    [who, problem, solution].forEach(function (input) {
      input.addEventListener("input", updatePreview);
    });

    byId("copy-pitch-button").addEventListener("click", async function () {
      try {
        await navigator.clipboard.writeText(currentPitch());
        notify("Copied your one-liner pitch.", "success");
      } catch (_) {
        notify("Select and copy the pitch text above.", "error");
      }
    });

    byId("use-pitch-button").addEventListener("click", function () {
      const pitch = currentPitch();
      sendToStudio("Build a focused startup landing page around this value proposition: " + pitch + " Include sections for the problem, our solution, who it is for, how it works, and a clear call-to-action.");
    });
  }

  function initChecklist() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}") || {};
    } catch (_) {}

    document.querySelectorAll("#kit-page-checklist input[data-check-id]").forEach(function (box) {
      box.checked = Boolean(saved[box.dataset.checkId]);
      box.addEventListener("change", function () {
        saved[box.dataset.checkId] = box.checked;
        try { localStorage.setItem(CHECKLIST_KEY, JSON.stringify(saved)); } catch (_) {}
      });
    });
  }

  function init() {
    isNavigating = false;
    document.body.classList.remove("is-leaving");
    window.addEventListener("pageshow", function () {
      isNavigating = false;
      document.body.classList.remove("is-leaving");
    });

    try {
      const project = WBStorage.getProject();
      if (project && project.settings) WBApi.setSettings(project.settings);
    } catch (_) {}

    initClickAnimations();
    renderTemplates();
    initChecklist();
    initPitchHelper();

    document.querySelectorAll(".filter-pill").forEach(function (pill) {
      pill.addEventListener("click", function () {
        activeFilter = pill.dataset.filter || "all";
        document.querySelectorAll(".filter-pill").forEach(function (btn) {
          btn.classList.toggle("is-active", btn === pill);
        });
        renderTemplates();
      });
    });

    const customForm = byId("custom-startup-form");
    if (customForm) {
      customForm.addEventListener("submit", function (event) {
        event.preventDefault();
        const name = byId("custom-idea-name").value.trim();
        const audience = byId("custom-idea-audience").value.trim();
        const problem = byId("custom-idea-problem").value.trim();
        const solution = byId("custom-idea-solution").value.trim();
        const style = byId("custom-idea-style").value.trim();
        if (!name || !audience || !problem || !solution) return;

        const prompt = [
          "Build a startup idea website for " + name + ".",
          "Who it is for: " + audience + ".",
          "The problem: " + problem + ".",
          "Our solution: " + solution + ".",
          style ? "Sections and visual style: " + style + "." : "Include sections for the hero, problem, solution, who it is for, how it works, and a call-to-action in a clean modern style."
        ].join(" ");
        sendToStudio(prompt);
      });
    }

    const roadmapForm = byId("roadmap-form");
    if (roadmapForm) {
      roadmapForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        const idea = byId("roadmap-idea-input").value.trim();
        const stage = byId("roadmap-stage-select").value;
        const timeline = byId("roadmap-timeline-select").value;
        if (!idea) return;

        const button = byId("generate-roadmap-button");
        button.disabled = true;
        button.textContent = "Generating roadmap…";

        const systemPrompt = [
          "You are Web Bro's startup advisor for founders, students, and creators.",
          "Create a practical, realistic execution roadmap tailored to the user's idea, current stage, and timeline.",
          "Return ONLY valid JSON with this exact shape: {\"title\":\"short roadmap title\",\"phases\":[{\"title\":\"Phase 1: ...\",\"timeframe\":\"...\",\"tasks\":[\"actionable task 1\",\"actionable task 2\",\"actionable task 3\"]}]}.",
          "Include 3 to 4 phases with 3 to 4 concrete tasks each. Do not wrap JSON in markdown."
        ].join(" ");

        try {
          const reply = await WBApi.chat("thinker", systemPrompt, [
            {
              role: "user",
              content: "Startup idea: " + idea + "\nCurrent stage: " + stage + "\nTarget timeline: " + timeline
            }
          ]);
          const roadmap = parseRoadmapResponse(reply, idea, stage, timeline);
          renderRoadmap(roadmap);
          notify("Generated your custom AI startup roadmap.", "success");
        } catch (error) {
          const fallback = buildFallbackRoadmap(idea, stage, timeline);
          renderRoadmap(fallback);
          notify("Showing starter roadmap (" + (error.message || "AI service unavailable") + ").", "error");
        } finally {
          button.disabled = false;
          button.textContent = "Generate Startup Roadmap ✦";
        }
      });
    }

    const copyRoadmapBtn = byId("copy-roadmap-button");
    if (copyRoadmapBtn) {
      copyRoadmapBtn.addEventListener("click", async function () {
        if (!lastRoadmap) return;
        try {
          await navigator.clipboard.writeText(roadmapToMarkdown(lastRoadmap));
          notify("Copied roadmap as Markdown.", "success");
        } catch (_) {
          notify("Could not access clipboard.", "error");
        }
      });
    }

    const buildRoadmapBtn = byId("build-roadmap-site-button");
    if (buildRoadmapBtn) {
      buildRoadmapBtn.addEventListener("click", function () {
        if (!lastRoadmap) return;
        const idea = byId("roadmap-idea-input").value.trim() || lastRoadmap.title;
        const summary = lastRoadmap.phases.map(function (p) {
          return p.title + " (" + p.timeframe + "): " + p.tasks.join("; ");
        }).join(" | ");
        sendToStudio("Create a clean startup project & roadmap website for: " + idea + ". Include the problem/solution overview and an interactive visual roadmap with these phases: " + summary);
      });
    }

    fetch("/api/auth/status", { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (session) {
        if (session && session.authenticated) {
          byId("kit-account-email").textContent = session.email;
        } else if (session && !session.authenticated) {
          window.location.replace("../login.html");
        }
      })
      .catch(function () {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
