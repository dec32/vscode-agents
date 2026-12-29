# Working on VS Code Agents

## Product decisions

- Codex is the only supported backend today. Run multiple sessions in parallel, with one backend per VS Code workspace. Keep different backends' sessions separate.
- Let the backend own projects, conversation history, models, and permissions. Keep read markers and visit order in VS Code workspace storage. Do not introduce a separate Projects or Spaces database.
- Add a provider interface only when a second implementation shows what the backends share. At that point, scope local preferences and worker reconnection records by backend.

## Where to make changes

| Task | Start here |
| --- | --- |
| VS Code commands, Webview registration, editor actions | `src/host/extension.ts`, `src/host/webview.ts`, `src/host/editor.ts` |
| Codex RPC, permissions, turns, project discovery, history | `src/host/codex/` |
| Parallel sessions and reload recovery | `src/host/sessions.ts`, `src/host/background.ts`, `src/host/worker.ts` |
| Recent sessions, project grouping, unread results | `src/shared/sessionGroups.ts`, `src/host/inbox.ts`, `webview/sidebar/` |
| Svelte state, messages, and input | `webview/state.svelte.ts`, `webview/chat/`, `webview/composer/` |

Edit source files directly. The build generates `out/` and `media/build/`.

## Behavior to preserve

- Update the relevant message types first when changing communication between processes. Use `src/shared/protocol.ts` for the Webview, `src/host/workerProtocol.ts` for workers, and `src/host/codex/protocol.ts` for Codex.
- Replace changed transcript rows. In-place mutations bypass the identity checks in `src/shared/transcript.ts`.
- Keep task execution independent of the selected conversation. Disconnecting the window must leave running workers available for reconnection.
- Read history without acquiring a writer lock. Resume in the original working directory and verify the effective Codex permissions before sending a turn.
- Keep visible shortcuts stable when clicked. Pin the project associated with the first VS Code workspace folder, regardless of the selected session.

## Verify and deliver

Use Node.js 22.12 or later, npm, just, and VS Code. Run `just deps` for a fresh checkout. Set `VSCODE_BIN` if the VS Code CLI is outside the default location.

1. Add or update regression tests for changed behavior. Use `test/webview.test.js` for the bundled Svelte UI and `test/background.test.js` for worker reconnection.
2. Run `just install` from the repository root. Verify that type checks, tests, VSIX packaging, and installation all succeed.
3. After installation, run `Developer: Reload Window` in the user's current VS Code window. Verify that Agents loads again and any running background sessions reconnect. Do not ask the user to reload manually, run `just dev`, or launch a separate Extension Development Host.
