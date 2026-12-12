# Web Bro

Web Bro is a local AI website builder with a browser interface and a small, dependency-free Node.js backend. The backend keeps the Google Gemini credential out of browser code and storage.

## What it does

- Collaborates through Thinker, Designer, Coder, and Review stages.
- Lets you approve a plan before a site is generated and request targeted changes afterward.
- Uses Google Gemini through the local backend, with a model per role or one shared model.
- Previews generated projects at desktop, tablet, and mobile widths.
- Includes a project file tree, plain-text editor, local version snapshots, undo, and ZIP export.
- Stores project files, model preferences, and chat history in this browser's local storage. The Gemini credential is entered privately in the launcher terminal, used only by the backend process, and never written to project files or browser storage.

## Sign in and get started

Requirements: macOS, Node.js 18 or newer, and a Google Gemini API key with API access enabled.

1. Double-click `start.command`.
2. Paste your Google Gemini API key into the Terminal prompt. Input is hidden and the key is not saved.
3. Open the public Web Bro landing page at `http://127.0.0.1:4173` and choose **Get Started** or **Log in**.
4. On your first visit, create a local account with a valid email address (this is your user ID) and a password of at least 12 characters.
5. After account creation—or a later sign-in—Web Bro opens the main studio at `http://127.0.0.1:4173/studio/`.
6. Choose **Settings** to adjust the Gemini model per role. Use **Test AI connection** to verify access.
7. Describe your site, approve the plan, and preview, edit, or export your website. Use **Sign out** to return to sign-in.

Keep the Terminal window open while working; press Ctrl+C in it to stop the server. Sessions expire after seven days or when the server restarts, at which point signing in again opens the studio. The account password hash is stored outside the project in `~/.webbro/auth.json` with restricted file permissions. The server accepts requests only through loopback and same-origin routes. It uses no installed Node packages. Opening `index.html` directly shows the public landing page; start the service to sign in and use the studio.

This local account is for the single-device studio, not a hosted multi-user identity system. Web Bro cannot mint a Google Gemini API key: provider credentials must be created in the provider's account. A random Web Bro key would not grant model access. The launcher asks for a real provider key without echoing or persisting it. If a credential was pasted into chat or exposed, revoke it and create a replacement before use.

There is no email-based password recovery for this local-only account. To reset it, stop Web Bro, remove `~/.webbro/auth.json`, and relaunch the app to create a new local account. This removes the saved sign-in account only; project files remain in browser storage.

## Files

```text
ai-builder/
  index.html
  login.html
  studio/
    index.html
  css/
    auth.css
    landing.css
    theme.css
    layout.css
    components.css
  js/
    app.js
    api.js
    landing.js
    auth.js
    agent.js
    prompts.js
    preview.js
    editor.js
    storage.js
    export.js
  README.md
  server.js
  start.command
  assets/
    cosmic-techscape.png
```
