# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-03

### Added

- Always-available `run_extension_tool` chat dispatcher so tools registered or switched on mid-turn can run immediately in the same turn instead of hitting a next-message dead end, gated by the same access checks and bound, single-use write confirmation tokens as direct calls.
- Browse/inspection modes on `find_extension_tools`: `load: false` (returns extension directory and tool summaries without loading schemas), `include_guide: true`, `offset` pagination, compact parameter signatures (`params`), switched-off write tool diagnostics (`disabled`), and `callable_via: "run_extension_tool"` for unoffered tools.
- Extended registry convention: optional `keywords` and `examples` (extension and tool level), explicit `destructive: true` / `confirm: "always"` overrides, and metadata/guide-only entries (`nativeExtension`, no tools required) that attach guides and keywords to native `extensionAPI.ai` extensions.
- Schema argument coercion (`coerceArgsToSchema`) and parameter summaries (`formatSchemaSummary`) shared across Local MCP and built-in chat (including native AI tools in chat), with surface-aware error text and `expectedParams` self-correction hints.
- Conversational follow-up continuity (`activeExtensions`) and idle loaded-tool pruning across multi-turn chats.
- Diagnostic turn trace ring buffer (`window.__roamToolHubChatBridge.trace`, max 50 entries, cleared on detach) surfaced in `scripts/dev/chat-driver.mjs`.
- Standalone 103-prompt natural-language evaluation corpus (`test/chat-matcher-corpus.test.js`) covering 13 real Roam extensions, everyday traps, follow-up scripts, default writes-off scenarios, and safety invariants (100/103 passing).

### Changed

- Reworked the built-in chat matcher (`src/chat-catalog.js`) with a conservative English stemmer (replacing the over-broad prefix rule), inverted index with catalog-size-independent normalized IDF, Unicode tokenization, catalog-derived 2-letter tokens (`HQ`, `T3`), schema `enum`/`const` and guide/keyword indexing, read-intent vs write-intent ranking, destructive-tool preload guard (with bulk-only intent handling), and general-English domain/action synonyms.
- Switched-off writing tools and write-only extensions now remain visible as metadata in the chat index, `find_extension_tools`, and preload turn hints so the chat can name the exact Tool Hub setting (`<Name> — allow writing tools`) instead of falling back to hand-written markup or refusing silently.
- Prompt section (`renderIndexSection`) keeps per-extension blocks static for prompt-cache stability, places loaded guides and per-turn hints at the end, and enforces a strict 4,800-character total cap.
- `roam/agent guidelines` index heading now adapts automatically when the built-in chat bridge is switched on or off, eliminating the contradiction that previously told Cmd-J chat to ignore Tool Hub.
- Multi-tool extensions without an explicit `description` now synthesize capability-based summaries, and `truncateText` breaks cleanly at word boundaries.
- Clarified Tool Hub settings descriptions for `expose tools` and `allow writing tools` to state that they apply to both Local MCP and the built-in chat bridge.

### Fixed

- Bound write confirmation tokens to `(conversation, tool id, canonical normalized arguments)` with a 30-second single-use expiry across both direct write tools and `run_extension_tool`, and normalized JSON-string arguments before showing the confirm dialog so displayed arguments always match executed arguments.
- Honored `confirm: "always"` even on `readOnly: true` tools, cleared in-chat approvals on `detach()` and when an extension's write state changes, and stopped raw tool aliases from shadowing `ROAM_CHAT_TOOL_NAMES`.
- Guaranteed `sanitizeSchemaForProvider` stays within 4,000 characters (while preserving full `validationParameters` for Tool Hub validation) and fixed `stripDanglingRefs` not to corrupt literal `$ref` property names or `default`/`const`/`enum`/`examples` values.
- Merged `modelTools.add` when Roam supplies `modelTools` without an `add` array, forwarded `abortSignal` and chat context to registry tools, and rejected `native:` registry keys.

## [0.4.1] - 2026-11-27

### Changed

- The write confirmation dialog now offers **Deny**, **Allow `<Extension>` in this chat**, and **Allow once**. In-chat approval stays in memory for that extension and conversation only. Permanent auto-approval lives in Settings.
- Writing tools whose names indicate deletion, reset, restore, archive, clear, or bulk changes always open the confirmation dialog with only **Deny** and **Allow once**, even when an extension is approved for the chat or in Settings.

### Fixed

- Auto-load uses a small alias map (`whiteboard`, `spreadsheet`, `datagrid`, `subtask`, `todo`) and wider generic-word down-weighting (`export`, `name`, `detailed`, `detail`, `suggest`, `suggestion`, `manage`, `summary`) so common words match the right extension tools without loading unrelated tools on ordinary notes.
- Long prompts over 120 unique tokens now keep the first 50 and last 70 tokens when ranking tools, so requests written in the middle or after pasted context still match.
- Companion selection never treats `*_template*` tools as locators or readers, picks locators by score first, and skips extra companions when a locator or reader is already selected or loaded. The prompt section also reminds the model that preloaded tools came from word matching and should be used only when the request fits.
- Native extension tool reads now retry after a failed first read, wait at most 1.5 seconds on a turn, and never change the active catalog mid-turn from a background fetch. A detached bridge no longer writes shared status or logs warnings after unload.
- Preload and `find_extension_tools` only load tools that were offered in the current turn's tool list, reporting newly appeared tools under `not_loaded` until the next message.

## [0.4.0] - 2026-11-27

### Added

- Built-in chat bridge for Roam's own AI chat (Cmd-J and Ask AI on a block). It is experimental and off by default. It relies on `window.PiHarness`, which Roam does not document, so it checks the runtime first and turns itself off if Roam changes it. Turn it on with **Built-in chat bridge (experimental)** in Settings.
- `find_extension_tools`, one always-visible chat tool that loads other extensions' tools into the chat by name, by a few words, or by extension. Their schemas stay out of the chat until they are loaded.
- Automatic loading: before each chat turn, the tools that clearly match your message are put in front of the model. Switch it off with **Chat: load matching tools automatically**. For Ask AI on a block, only the block's own text is used for matching.
- A confirm dialog before the chat runs any tool that changes the graph, with Deny, Always allow and Allow once. Each extension has a **chat may change the graph without asking** switch, off by default. A read-only chat never gets a writing tool.
- Native AI tools from other extensions (`extensionAPI.ai.addTool`) are offered to the built-in chat, with their own switches. Those switches apply to the chat bridge only.
- Optional `guide` field on a `window.RoamExtensionTools` entry (up to 900 characters). The chat gets it with the first tool it loads from that extension. `list_extensions` and `find_tools` return it too.

## [0.3.0] - 2026-11-26

### Removed

- Removed the experimental `roam/tool-hub/inbox` Cmd-J bridge (`cmd-j-bridge-enabled`): Roam's built-in `Cmd-J` system prompt explicitly prohibits driving plugins or broadening tool policy from graph content, and an ambient-authority block bus opens cross-client/untrusted-block risks. Tool Hub runs cleanly through Roam's sanctioned Local MCP `call_extension_tool` surface.

### Fixed

- Scoped the optional `roam/agent guidelines` heading explicitly to Local MCP (`call_extension_tool`) clients so built-in `Cmd-J` chat ignores it instead of refusing to write native Roam tables or tasks.
- `finalizeToolResult` now bounds the full JSON-serialized envelope (including escaped quotes in `resultPreview`) within `MAX_RESULT_CHARS` (`40,000`).
- Added cycle and depth guards to `validateAgainstSchema` / `deepEqual`, plus a `try/catch` guard in `executeRegistryTool` so cyclic or malformed third-party schemas never overflow the stack.
- Fixed `sanitizeRoamMarkup` to neutralize repeated Roam delimiters (`[[[`, `{{{`, `(((`, `:::`) and backticks cleanly.
- Fixed `drainGuidelinesQueue` to return the in-flight promise when already running, and prevented `syncGuidelinesIndex` from falling back to a phantom page UID when `page.create` fails.

## [0.2.0] - 2026-11-26

### Added

- Opt-in **Cmd-J inbox bridge** (`cmd-j-bridge-enabled`, default OFF) watching `[[roam/tool-hub/inbox]]` via a single `addPullWatch` so Roam's built-in `Cmd-J` chat can invoke all 5 Tool Hub actions via `create_block` + `get_block` with full switch/schema enforcement, cross-tab Web Locks deduplication, pre-existing-block replay protection, and automatic history pruning.
- Automatic Cmd-J inbox protocol instructions (with exact inbox page UID) included in the `roam/agent guidelines` block when both settings are enabled.

## [0.1.0] - 2026-11-26

### Added

- Native Roam AI hub tools via `extensionAPI.ai.addTool`: `list_extensions`, `find_tools`, `describe_tools`, `run_read_tool`, and `run_tool`.
- Live reader for `window.RoamExtensionTools` with on-demand discovery (no polling, no keydown handlers).
- Zero-dependency JSON Schema draft-07 subset validator for registry tool arguments.
- Per-extension settings switches (read tools on by default, writing tools off by default) with Roam-safe key encoding and on-demand refresh.
- AI write attribution via `context.asTokenUser` plus `context` forwarding, error catching with tool id, and 40,000-character result truncation.
- Optional generated index block on `roam/agent guidelines` (opt-in setting, upserted by stored block UID, zero writes when unchanged, grouped summary above 20 extensions, removed when switched off, preserved across unload/reload).
- Unit tests against a fake registry and deterministic browser-ESM build (`extension.js`, `extension.css`, and matching `deploy/`).
