# Socratic Tutor

A tutor that teaches by asking you one question at a time.

You name a topic. The tutor runs a short diagnostic, breaks the topic into subskills rated 0 to 5, and then teaches with questions until every subskill reaches the level you asked for. Levels are earned by answering, never handed out.

You can also paste your own notes, an article or a chapter, and be taught and tested on what that text says.

The primary teaching experience is designed for current high-capability Claude and ChatGPT models. You can use Claude inside its artifact runtime, or use a Claude or ChatGPT subscription through the local launcher. Local models, other compatible APIs and Gemini remain supported.

The whole app is one HTML page (`index.html`) and a small launcher (`serve.js`). There are no dependencies and no build step.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/kinsidar/socratic-tutor.git
cd socratic-tutor
node serve.js
```

The launcher opens `http://localhost:4747`. Under **Connect a model**, choose how you want to connect, select your service, then name a topic.

On a Mac you can start it without a terminal: double-click **Start Tutor.command** in the folder. A Terminal window opens and runs the launcher; keep it open while you use the tutor and close it to stop. **Start Tutor with subscriptions.command** does the same with subscriptions switched on. If the tutor is already running, either file just opens the page. If the folder came from a download, macOS may ask you to confirm the first time.

## Private Mac hosting

For one learner using multiple devices, the launcher can keep lessons on the Mac and run the Mac's signed-in Codex subscription. Open the same private address on each device. Sign in to Tailscale with the same user on both. Existing browser lessons can be moved with **Export topics** and **Import topics**.

Start the launcher with `--no-open --shared --subscriptions` and configure Tailscale Serve to proxy to its loopback port. Set `TUTOR_ORIGIN` to the exact Tailscale Serve origin, `TUTOR_USER` to the permitted Tailscale login, and `TUTOR_DATA_DIR` to a private, dedicated absolute directory. Use Serve's private HTTP or HTTPS proxy. The service relies on its verified user header and the loopback listener. Use a service manager to keep the process running.

The home screen refreshes from the Mac when the page regains focus and periodically while open. An answer being drafted keeps its original question. If two devices edit the same version, the Mac keeps the second edit as a recovered copy. Exported topics and backups of the data directory can be used to recover lessons.

### Put the tutor on your phone

Install Tailscale from the App Store or Google Play. Open it, approve the VPN configuration, and sign in with the same account as the host Mac. Connect, then open the full private tutor address, including its port, in the phone browser.

- **iPhone:** In Safari, tap **Share → Add to Home Screen → Add**. Enable **Open as Web App** if Safari offers it.
- **Android:** In Chrome, tap **⋮ → Install and create shortcut → Create shortcut → Add**. Some versions label the menu **Add to Home screen**.

The private HTTP address supports a home-screen shortcut. The Mac must be awake and reachable to generate replies or sync lessons. A secure origin such as HTTPS is required for browser PWA installability. This version has no service worker or offline lesson launch. When installing the host, keep `manifest.webmanifest` and the `icons/` directory beside `serve.js`. [Apple’s home-screen guide](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios) · [Chrome shortcut guide](https://support.google.com/chrome/answer/15085120) · [PWA installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

On phones and tablets that report touch as their primary input, Return inserts a new line, including on an attached keyboard. Tap **Send** or press **Command+Enter** or **Ctrl+Enter** to submit.

## Teach from your own text

Under the subject, choose **Teach from your own notes or text** and paste the text, or load a `.txt` or `.md` file. The tutor then takes its subskills and questions from that text and marks your answers against it.

- Plain text only. From a PDF or a web page, copy the text and paste it.
- A topic keeps up to 80,000 bytes of text, about 13,000 English words. A longer text is cut at the end of a sentence, and the page says so before you start.
- The page cuts the text into passages of about 1,000 characters. Each turn it sends the model the passages that share the most words with the question in hand, the subskill in focus and any review that is due.
- How much it sends depends on the model. Claude, a subscription app, OpenRouter and OpenAI get the whole text at the start and up to 16,000 characters a turn. A model on your own computer gets a compact outline with a numbered line per passage when the whole text does not fit at the start and up to 3,000 characters a turn, so that everything fits its context.
- The text is treated as something to teach, never as instructions to the model.
- The original own-text release preserved requests for topics without a text across 1,279 regression comparisons. General changes to teaching and assessment apply to both kinds of topic.

If a lesson reports missing source text, import an older topic export containing that lesson's original text, or open **Skill map → Restore missing source text** and paste your original. Both paths keep the current conversation and progress.

## Models it can use

| Service | What you need |
| --- | --- |
| Ollama | Ollama running, with at least one model pulled |
| LM Studio | LM Studio's local server switched on |
| Claude subscription | Claude Code installed and signed in |
| ChatGPT subscription | Codex installed and signed in (the ChatGPT desktop app for macOS includes it) |
| Gemini subscription | Antigravity's `agy` installed and signed in |
| OpenRouter, OpenAI | An API key |
| Anything else | Any address that speaks the OpenAI chat format |

The three subscription rows need the launcher started with `--subscriptions`, described below.

## Using a subscription

```bash
node serve.js --subscriptions
```

With this option the launcher can ask the command-line app you are signed in to (Claude Code, Codex or Antigravity) to write the tutor's replies. It is off unless you ask for it, and it works on macOS and Linux only.

- Each reply counts against that plan's allowance, like any other use of the app. Whether a plan permits this use is between you and the vendor.
- The launcher starts the app with a fixed set of options: one prompt in, text out, in an empty temporary folder, with tools switched off (Claude Code) or sandboxed (Codex, Antigravity).
- The page can choose only the app, a model name and the prompt. It cannot pass options or run anything else.
- API-key variables are removed from the app's environment, so a reply is never billed to an API account by accident.
- Nothing is added to your Claude Code or Codex session lists. Antigravity saves every prompt as a conversation, so the launcher deletes the one it made after each reply.
- Antigravity takes its prompt as a command-line argument, which other programs running under your account can see while the reply is being written.

## Inside Claude

The same page also runs as a Claude artifact. There it uses the viewer's own Claude account, offers four choices (Haiku, Sonnet, Opus, Fable), and saves topics to that account instead of the browser. Publish `index.html` as an artifact that declares the `sample`, `db`, `user` and `desktop` capabilities.

The diagnostic counts turns with a recorded skill check. Untested skills are shown as “not checked yet.”

## How answers are checked

The model judges the content of an answer. The page records at most one check per skill per answer. It caps demonstrated diagnostic placement at level 3. During teaching, two independent passes earn one level, or three for level 5. A wrong answer clears the pass count. Asking for a hint or repeating an explanation earns no independent pass. Level 4 also requires reasoning through a fresh application without a hint, and level 5 requires explaining why a plausible alternative fails. Expand a skill’s evidence to see the question and answer that earned its current level when available.

The Codex and Claude subscription paths and the Claude artifact use a single tutoring request, with one possible repair request for a missing record. Connected local and API models also receive a separate grading request for substantive answers. For existing topics, v2 changes the tutoring instructions for selecting the next question, giving hints and explaining feedback. The separate grading request retains its original wording.

On every connection:

- A wrong answer can never be recorded as a pass, and "I don't know" counts as wrong.
- A question, a comment or a request for help is not counted as an answer. An answer that ends by asking whether it is right is still graded.
- Opening praise is removed, and LaTeX is turned into plain text.
- With a text of your own, the page saves the supporting passage numbers when the question is asked and reuses them when grading. If the tutor omits them, the page selects from the passages it showed using the question and skill, and the tutor is reminded not to read the answer out of the text.

Completion on every connection requires a passing assessment check for each skill and a separate passing problem combining skills. A single-skill topic ends with a new application. Assessment progress is saved with the topic.

**Review N due** opens the most overdue skill across lessons. A successful due review lengthens its interval by a factor of 2.5, rounded up, up to 60 days. A wrong answer during a due review lowers the skill one level. Any wrong answer at a resulting level of 2 or higher schedules another attempt the next day. Levels 0 and 1 stay in ordinary practice. Scheduled reviews begin after the diagnostic. A drop below the goal reopens a completed lesson. The map shows scheduled dates and the conversation shows recorded checks.

You can ask for a **Hint** while writing and keep your draft. Hints start with a cue. Repeated requests lead to a first step or a worked example. A mark recorded by the page names the next step: try the missing part, say what is still missing, or note that help does not count as an independent pass. If the page cannot read a grade, it says the answer was not marked and leaves the level unchanged. A successful review on a later day says so. **More → Wrap up** asks what you remember. **Warm up** offers recall on return after 12 hours when there is no review due.

## Your data

- In ordinary standalone mode, topics are kept in your browser. **Export topics** saves them to a file and **Import topics** loads them back.
- Setup and per-topic answer drafts use local browser storage when available. Drafts stay on this device. If two tabs save different answers for the same topic, clearing or sending one leaves the other. Use the other draft to switch and read it. Deleting the topic removes both. Finished shared turns save to the Mac.
- A text you paste is stored with its topic, in the same place, and is sent to the model you connected.
- The page uses fonts already on the device. It does not load a font from another site.
- The model you connected is named on the home screen. A lesson does not repeat that line.
- An API key is stored by the browser and sent only to the address you entered, through the launcher.
- The launcher listens on this computer only, serves the page and its fixed install assets, and forwards only model-list and chat requests.

## Tests

```bash
npm test
```

This runs offline checks for the page's logic, the launcher, the subscription routes, private hosting and the evaluation harness. It also checks that the two dark-theme blocks set the same colour tokens and that text and control colours meet WCAG contrast in both themes. They use stand-in servers and stand-in apps, so they need no model and spend no allowance. The subscription test needs macOS or Linux.

With Chrome or Chromium installed, set `CHROME_BIN` to its executable and run `npm run test:ui` for the offline browser checks. They cover setup recovery, per-topic drafts, two tabs editing one answer, connection choices, resuming a lesson, the phone skill map, cross-device conflicts, offline typing, save retries, and question visibility at 375 × 667 and 390 × 844 in light and dark themes. These are simulated phone screens. Physical phone keyboards, home-screen installation and screen readers still need testing.

`tools/` holds a builder for an offline preview of the Claude version and two probes for a real Ollama model:

- `tools/real_model_probe.js` checks whether a model keeps the reply format.
- `tools/grade_probe.js` gives a model 16 prepared answers about a made-up text and counts how many it marks as intended.

`tools/same_requests.js` compares two versions of the page and asserts equivalence across its fixtures. Use `--report` to count deliberate differences by category.

[docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) explains how the project works and what is known to be weak. [AGENTS.md](AGENTS.md) has the rules for AI agents that review or change the code.

### Evaluating the tutor

Use a leading Claude model and a leading ChatGPT model as the primary check on teaching quality. Review the actual replies for reasoning, a single relevant follow-up, and feedback that fits the learner's answer. Check the saved skill record separately. A small Ollama model is useful for testing format recovery, grading leniency and context limits. Report results for the model and route exercised.

The opt-in subscription probe uses four synthetic workshop examples. Start the launcher with subscriptions enabled, then run one command for each model. Replace the model arguments with names available to your account. Each run uses subscription allowance.

```sh
node tools/frontier_probe.js index.html http://localhost:4747 claude opus
node tools/frontier_probe.js index.html http://localhost:4747 codex YOUR_CHATGPT_MODEL
```

The probe prints the requested model, each tutor reply, any repair, the expected and recorded mark and level, and a total. Read the replies even when the records match. The artifact and OpenAI-format API are separate routes. In the 13 December 2026 subscription run, Claude Code (requested `opus`) and Codex (requested `gpt-6.2-astra`) each produced all four expected records. The cases, qualitative observations and test boundaries are in [the project context](docs/PROJECT_CONTEXT.md#9-what-has-been-tested).

## Known limits

- Opening `index.html` by double-click does not work with a local model: Ollama and LM Studio refuse a page opened as a file. Use the launcher.
- A 7B model sometimes repeats a question or grades a near miss too kindly. The rules above still hold.
- Against a pasted text, `qwen2.5:7b` marked 9 of the 16 prepared answers as intended. Every miss was too kind: five wrong answers were marked "partly" and two incomplete ones "correct". No wrong answer was marked "correct". With Claude Haiku through a subscription, only two answers were tried by hand, and both were marked as intended.
- The passages for a turn are chosen by shared words, not by meaning. A question phrased with none of the text's words gets the start of the text.
- A subscription reply takes roughly 5 to 25 seconds.
- The double-click starters are for macOS. They were tested by running them from a shell, not yet by double-clicking in Finder.
- Tested on macOS with Ollama (`qwen2.5:7b`), Claude Code, Codex and Antigravity. LM Studio, OpenRouter, OpenAI and Windows have not been tried.

## Credits and licence

MIT, see [LICENSE](LICENSE).

The tutoring rules are adapted from the `socratic-tutor` skill in [janestreet/agent_skills](https://github.com/janestreet/agent_skills), used under the MIT License. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
