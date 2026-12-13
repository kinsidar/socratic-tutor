# Rules for AI agents working on this repository

Read [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) first. It explains what the project is, how a turn works, what has been tested and what is known to be weak.

## If you are reviewing

- Say what you checked and what you only read. A claim about behaviour should come from running the code or a test, not from reading alone.
- Point to the file and function. Section 11 of the context document lists where feedback is most wanted.
- If you think a known weakness has a fix, check section 10 first: several fixes were measured and dropped, with numbers.

## If you are changing code

1. **Work on a branch and open a pull request.** Do not push to `main`.
2. **Run `npm test` before you propose a change**, and say in the pull request that it passed. Add a test for what you changed.
3. **Keep the shape of the project.** One page, `index.html`; one launcher, `serve.js`; no dependencies; no build step. The page must still work as a Claude artifact.
4. **Keep the logic pure.** Anything about prompts, parsing, marking or state goes in the `<script id="logic">` block, with no DOM and no network, so that it can be tested under Node.
5. **Do not change what existing topics send without saying so.** If your change is meant to leave some requests untouched, prove it:

   ```bash
   git show main:index.html > /tmp/before.html
   ```

   ```bash
   node tools/same_requests.js /tmp/before.html index.html
   ```

6. **Do not weaken the launcher.** It listens on loopback only, checks the Host header and the origin, forwards only model-list and chat requests, and starts subscription apps with fixed arguments, without a shell, with API keys removed. A change to any of that needs its own pull request and a test.
7. **The page keeps the record, not the model.** Do not move marking rules out of `applyVerdict` and into the prompt.
8. **Tests use stand-ins.** No test may call a real model, a real account or the network.
9. **Never commit keys, tokens, personal details or paths from your own machine.**
10. **Write special characters in code as escapes** (`\u00A0`, not the character itself) inside regular expressions and logic strings, so that invisible characters cannot hide in the source.
11. **Keep the README honest.** It says what has been tested and what has not. If you add a claim, add the evidence.

## Measuring a model

- Design for deep understanding with leading Claude and ChatGPT models. Evaluate changes to teaching quality on both families where access permits. Exercise the delivery route being claimed and identify the requested model or alias, route, date, cases and limitations.
- Use the opt-in `tools/frontier_probe.js` for repeatable subscription comparisons. Inspect the actual replies as well as their marks. Use fictional lesson material. Live evaluations are separate from `npm test`, whose tests always use stand-ins.
- Treat small local models as a compatibility target. Use their probes to evaluate resource limits, formatting, grading and recovery on that model. Report frontier and local results separately.

- `node tools/grade_probe.js index.html http://localhost:11434 <model>` reports how a local model marks 16 prepared answers against a made-up text.
- `node tools/real_model_probe.js index.html http://localhost:11434 <model>` reports whether it keeps the reply format.

A change to the grading request should come with before and after numbers from the first of these.
