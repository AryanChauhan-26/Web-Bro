# 🚀 Web Bro

**Turn a simple prompt into a website and get your startup off the ground.**

Web Bro is a tool for founders, students and creators. Describe your idea in plain language, and it helps you build a website and set up your startup project, even if you have little coding experience.

## ✨ Features

- **Prompt to website:** Describe what you want and get a website to start from.
- **Startup idea pages:** Turn a raw idea into a page that explains the problem, your solution and who it is for.
- **Startup setup help:** Get guidance on organizing your project and planning your next steps.
- **Open source:** Use it, study it, change it and share it.


**Tip:** A good prompt says what your idea is, who it is for, which sections you need and what style you like.

## 📖 How to use

### Set up AI on macOS

Web Bro can use NVIDIA's hosted AI API or a local Ollama model.

To use NVIDIA, set `NVIDIA_API_KEY` before launching:

```bash
export NVIDIA_API_KEY="your-key"
./start.command
```

You can also create a `.env.local` file in the project root with `NVIDIA_API_KEY=your-key`. This file is ignored by Git and is loaded automatically by the server. The default hosted model is `nvidia/nemotron-3.5-lightning-30b-a3b`; override it with `NVIDIA_MODEL` or the role-specific `NVIDIA_THINKER_MODEL`, `NVIDIA_DESIGNER_MODEL`, and `NVIDIA_CODER_MODEL` variables.

Web Bro saves a stable account ID and name on this device. Multiple accounts can use the same email address when they have different passwords. Each account has its own projects, and a successful sign-in creates a private, seven-day session that is restored automatically after a server restart or return visit. Signing out clears that session.

The browser API client is written in TypeScript. After changing `src/api.ts`, run `npm install` once and `npm run build` to regenerate `js/api.js`.

### Set up local AI on macOS

Web Bro uses [Ollama](https://ollama.com/download) to run AI models on your computer; no provider API key is needed.

1. Install and open the Ollama app.
2. In Terminal, download the default model: `ollama pull qwen2.5-coder:7b`. This model download may take several gigabytes of disk space.
3. Double-click `start.command` to start Web Bro, then sign in and open the studio.
4. In AI settings, use **Test connection** to confirm the local model is responding.

You can select a different model in AI settings, but it must already be downloaded in Ollama. If a model is missing, run `ollama pull <model-name>` in Terminal. Ollama must be running while you use AI features. The first model download requires an internet connection; prompts are sent to the local Ollama service.

### Build a website

1. Enter a prompt describing your website or startup idea.
2. Generate and approve the plan.
3. Review the result and refine it with follow-up prompts.
4. Check the content and code before publishing.
5. Deploy to a host such as Vercel or Netlify.

## Account activity

When Web Bro runs through its local Node.js server, successful sign-ins and sign-outs are recorded in `data/activity.xlsx`, with a JSON sidecar used to preserve the log between runs. The workbook contains only the event, UTC timestamp, account name, and email; it never includes passwords or password hashes, and it does not record prompts or searches. These files stay on this computer and are excluded from Git. Delete `data/activity.xlsx` and `data/activity.json` to clear the activity history; the server recreates an empty workbook on its next start.

## 🗺️ Roadmap

- [ ] More website templates
- [ ] Visual editor
- [ ] One-click deployment
- [ ] Startup checklist and pitch page generator
- [ ] Multi-language support

## 🤝 Contributing

Contributions are welcome, whether it is code, design, documentation or ideas.

1. Fork the repository.
2. Create a branch: `git checkout -b feature/your-feature`
3. Commit your changes: `git commit -m "Add your feature"`
4. Push the branch: `git push origin feature/your-feature`
5. Open a pull request.

For large changes, please open an issue first to discuss them.

## 🐞 Issues and feedback

Found a bug or have an idea? Open an issue with a clear description and, for bugs, the steps to reproduce it.


## 👤 Author

**Aryan Chauhan**
GitHub: [@AryanChauhan-26](https://github.com/AryanChauhan-26)

---

⭐ If this project helps you, please give it a star!
