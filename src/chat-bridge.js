import { LOG_PREFIX, MAX_RESULT_CHARS } from "./constants.js";
import {
  FIND_TOOL_DESCRIPTION,
  FIND_TOOL_NAME,
  FIND_TOOL_PARAMETERS,
  MAX_CHAT_DESCRIPTION_CHARS,
  MAX_PRELOAD,
  RUN_TOOL_DESCRIPTION,
  RUN_TOOL_NAME,
  RUN_TOOL_PARAMETERS,
  buildChatCatalog,
  deriveChatAccess,
  emptyChatCatalog,
  findDisabledTool,
  findExtensionTools,
  queryTokens,
  readNativeExtensions,
  renderIndexSection,
  suggestToolsWithHints,
  writeSettingName,
} from "./chat-catalog.js";
import { finalizeToolResult } from "./hub-tools.js";
import { truncateText } from "./registry.js";
import { coerceArgsToSchema, formatSchemaSummary, validateAgainstSchema } from "./schema-validator.js";

/**
 * Bridge between Tool Hub and Roam's built-in chat (Cmd-J, Ask AI on a block).
 *
 * Roam's chat runs on `window.PiHarness`, whose registry holds extensions made of tools,
 * prompt sections and hooks. Roam installs one named `roam`. This module installs a second
 * one, `tool-hub`, and adds its tool names to the list Roam sets on each turn.
 *
 * Nothing here is a documented Roam API. Every step checks the shape it needs first and
 * the chat is left exactly as it was when a check fails. See docs/spec-cmdj-bridge.md.
 */

export const CHAT_BRIDGE_STATE_KEY = "__roamToolHubChatBridge";
export const CHAT_EXTENSION_NAME = "tool-hub";
export const CHAT_SECTION_KEY = "toolhub";

const RUNTIME_GLOBAL = "PiHarness";
const ROAM_EXTENSION_NAME = "roam";
const ROAM_CHAT_MARKER_TOOLS = ["get_page", "search"];
const NATIVE_TOOLS_TTL_MS = 15_000;
const NATIVE_TOOLS_TIMEOUT_MS = 4_000;
const NATIVE_TOOLS_TURN_WAIT_MS = 1_500;
const DISCOVERY_TIMEOUT_MS = 10_000;
const MAX_LOADED_PER_CONVERSATION = 24;
const MAX_TRACKED_CONVERSATIONS = 200;
const MAX_TRACKED_REGISTRIES = 4;
const MAX_TRACE_ENTRIES = 50;
const MAX_ACTIVE_EXTENSIONS = 4;
const PRUNE_LOADED_ABOVE = 12;
const PRUNE_IDLE_TURNS = 4;
const BLOCK_RUN_UID_RE = /user-authored Roam block with UID `([^`\s]{6,40})`/;
const READ_ONLY_MESSAGE = "This conversation has read-only access to the graph.";
// An approval from the confirmation step is good for one run of that exact tool with those
// exact arguments in that conversation, for this long.
const CONFIRM_TOKEN_TTL_MS = 30_000;
const MAX_CONFIRM_KEYS = 200;
const MAX_TRACE_TOKENS = 16;
const NO_CONVERSATION = "__none__";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === "string" ? error : String(error);
}

/**
 * JSON with object keys sorted at every level, so two argument objects that differ only in
 * key order compare equal. Cycles and values JSON cannot hold become null.
 */
export function canonicalJson(value) {
  const seen = new Set();
  const walk = (node) => {
    if (node === null || typeof node === "string" || typeof node === "boolean") return node;
    if (typeof node === "number") return Number.isFinite(node) ? node : null;
    if (typeof node !== "object") return null;
    if (seen.has(node)) return null;
    seen.add(node);
    try {
      if (Array.isArray(node)) return node.map(walk);
      const out = {};
      for (const key of Object.keys(node).sort()) {
        const child = node[key];
        if (child === undefined || typeof child === "function" || typeof child === "symbol") continue;
        out[key] = walk(child);
      }
      return out;
    } finally {
      seen.delete(node);
    }
  };
  try {
    return JSON.stringify(walk(value)) ?? "null";
  } catch {
    return "null";
  }
}

/** Whether running this tool needs the person's approval first. */
export function needsConfirmation(entry) {
  return Boolean(entry) && (!entry.readOnly || entry.confirm === "always");
}

function toolSchema(entry) {
  return entry.validationParameters ?? entry.parameters;
}

/** The arguments a tool will run with: JSON strings parsed, then coerced to the tool's schema. */
function normalizeToolArgs(entry, rawArgs) {
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  try {
    return coerceArgsToSchema(args, toolSchema(entry)).value;
  } catch {
    return args;
  }
}

function textResult(value, isError = false) {
  let text;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value ?? null);
    } catch {
      text = String(value);
    }
  }
  return { output: [{ type: "text", text }], details: null, isError };
}

function extractText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "string" ? part : part?.type === "text" && typeof part.text === "string" ? part.text : ""))
    .filter(Boolean)
    .join("\n");
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function waitUpTo(promise, ms) {
  let timer;
  const stop = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([promise, stop]).finally(() => clearTimeout(timer));
}

/** Returns a reason string when the chat runtime does not look the way this bridge needs. */
export function checkRuntimeShape(runtime) {
  const durable = runtime?.durable;
  const needed = [
    [durable?.createRegistry, "durable.createRegistry"],
    [durable?.defineExtension, "durable.defineExtension"],
    [durable?.section, "durable.section"],
    [durable?.hook, "durable.hook"],
    [durable?.Harness?.open, "durable.Harness.open"],
    [durable?.MemoryStorage, "durable.MemoryStorage"],
    [runtime?.createModels, "createModels"],
  ];
  for (const [value, label] of needed) {
    if (typeof value !== "function") return `${label} is missing`;
  }
  if (typeof durable.ToolTask?.definition?.name !== "string") return "durable.ToolTask is missing";
  if (durable.BACKGROUND_CONTEXT === undefined || durable.BACKGROUND_CONTEXT === null) {
    return "durable.BACKGROUND_CONTEXT is missing";
  }
  return null;
}

function pageState(win) {
  let state = win[CHAT_BRIDGE_STATE_KEY];
  if (!state || typeof state !== "object") {
    state = {
      impl: null,
      registries: new Set(),
      installed: new WeakMap(),
      conversations: new Map(),
      patches: null,
      trap: null,
      status: { phase: "off" },
      trace: [],
    };
    Object.defineProperty(win, CHAT_BRIDGE_STATE_KEY, {
      value: state,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  }
  if (!Array.isArray(state.trace)) state.trace = [];
  return state;
}

export function createChatBridge({
  windowRef = globalThis.window,
  extensionAPI,
  getRegistrySnapshot,
  getNativeTools = async () => [],
  runRegistryTool,
  callNativeTool,
  confirmWrite,
  isAutoLoadEnabled = () => true,
  isChatAutoApproved = () => false,
  readBlockText = () => "",
  onStatus,
  maxResultChars = MAX_RESULT_CHARS,
  nativeToolsTimeoutMs = NATIVE_TOOLS_TIMEOUT_MS,
  nativeToolsTtlMs = NATIVE_TOOLS_TTL_MS,
  nativeToolsTurnWaitMs = NATIVE_TOOLS_TURN_WAIT_MS,
  logger = console,
} = {}) {
  // Without a window (unit tests, a non-browser host) the bridge still builds and reports
  // a failure when asked to attach, so the extension loads either way.
  const hasWindow = Boolean(windowRef);
  if (!hasWindow) windowRef = {};
  const state = pageState(windowRef);

  const instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let attached = false;
  let runtime = null;
  let catalog = emptyChatCatalog();
  let installedNames = new Set();
  let refreshing = null;
  let nativeCache = { at: 0, tools: [], ready: false };
  let nativeRefreshing = null;
  const warned = new Set();
  const confirmTokens = new Map();
  const stats = { turns: 0, preloads: 0, finds: 0, calls: 0, blocked: 0, errors: 0 };

  function warnOnce(key, error) {
    stats.errors += 1;
    if (warned.has(key)) return;
    warned.add(key);
    logger.warn?.(`${LOG_PREFIX} Chat bridge: ${key}`, error);
  }

  function setStatus(patch) {
    state.status = {
      ...state.status,
      ...patch,
      tools: catalog.tools.length,
      extensions: catalog.extensions.length,
      registries: state.registries.size,
      // The live counters, not a copy: they keep moving between status changes.
      stats,
      updatedAt: Date.now(),
    };
    try {
      onStatus?.(state.status);
    } catch {
      // A status observer must never break the chat.
    }
  }

  function fail(detail, error) {
    if (error) warnOnce(detail, error);
    setStatus({ phase: "failed", detail });
  }

  // ---- per-conversation memory -------------------------------------------------

  function newConversation() {
    return {
      access: undefined,
      loaded: new Set(),
      guidesSent: new Set(),
      offered: new Set(),
      approved: new Set(),
      probed: false,
      turnCount: 0,
      lastUsedTurn: new Map(),
      loadedTurn: new Map(),
      activeExtensions: [],
      turnHint: "",
    };
  }

  // Conversations a previous build of this bridge created on the same page may lack fields.
  function upgradeConversation(conv) {
    if (!(conv.offered instanceof Set)) conv.offered = new Set();
    if (!(conv.approved instanceof Set)) conv.approved = new Set();
    if (!(conv.lastUsedTurn instanceof Map)) conv.lastUsedTurn = new Map();
    if (!(conv.loadedTurn instanceof Map)) conv.loadedTurn = new Map();
    if (!Array.isArray(conv.activeExtensions)) conv.activeExtensions = [];
    if (typeof conv.turnCount !== "number") conv.turnCount = 0;
    if (typeof conv.turnHint !== "string") conv.turnHint = "";
    return conv;
  }

  function conversationState(id) {
    if (id === undefined || id === null) return newConversation();
    let conv = state.conversations.get(id);
    if (conv) {
      state.conversations.delete(id);
      upgradeConversation(conv);
    } else {
      conv = newConversation();
    }
    state.conversations.set(id, conv);
    while (state.conversations.size > MAX_TRACKED_CONVERSATIONS) {
      state.conversations.delete(state.conversations.keys().next().value);
    }
    return conv;
  }

  function peekConversation(id) {
    const conv = id === undefined || id === null ? undefined : state.conversations.get(id);
    return conv ? upgradeConversation(conv) : undefined;
  }

  function rememberLoaded(conv, names) {
    for (const name of names) {
      conv.loaded.delete(name);
      conv.loaded.add(name);
      conv.loadedTurn?.set(name, conv.turnCount ?? 0);
    }
    while (conv.loaded.size > MAX_LOADED_PER_CONVERSATION) {
      const oldest = conv.loaded.values().next().value;
      conv.loaded.delete(oldest);
      conv.loadedTurn?.delete(oldest);
    }
  }

  // Long chats collect loaded tools; drop the ones nobody used in the last few turns.
  function pruneLoaded(conv) {
    if (conv.loaded.size <= PRUNE_LOADED_ABOVE) return;
    const cutoff = conv.turnCount - PRUNE_IDLE_TURNS;
    for (const name of [...conv.loaded]) {
      if (conv.loaded.size <= PRUNE_LOADED_ABOVE) break;
      const lastTouched = Math.max(conv.lastUsedTurn.get(name) ?? -Infinity, conv.loadedTurn.get(name) ?? -Infinity);
      if (lastTouched < cutoff) {
        conv.loaded.delete(name);
        conv.loadedTurn.delete(name);
      }
    }
  }

  function markUsed(conv, entry) {
    if (!conv) return;
    conv.lastUsedTurn.set(entry.chatName, conv.turnCount);
    conv.activeExtensions = [entry.extensionKey, ...conv.activeExtensions.filter((key) => key !== entry.extensionKey)]
      .slice(0, MAX_ACTIVE_EXTENSIONS);
  }

  function forgetApprovals(extensionKeys = null) {
    for (const conv of state.conversations.values()) {
      if (!(conv?.approved instanceof Set)) continue;
      if (extensionKeys === null) conv.approved.clear();
      else for (const key of extensionKeys) conv.approved.delete(key);
    }
  }

  function record(entry) {
    try {
      state.trace.push({ at: Date.now(), ...entry });
      while (state.trace.length > MAX_TRACE_ENTRIES) state.trace.shift();
    } catch {
      // Tracing is diagnostic only.
    }
  }

  // ---- catalog -----------------------------------------------------------------

  function applyCatalog(nativeTools, { force = false } = {}) {
    if (!attached) return;
    const snapshot = getRegistrySnapshot();
    const next = buildChatCatalog({
      registryExtensions: snapshot?.extensions ?? [],
      nativeExtensions: readNativeExtensions(nativeTools),
      nativeMeta: snapshot?.nativeMeta ?? [],
      extensionAPI,
    });
    const changed = next.signature !== catalog.signature;
    if (changed) {
      // "Allow in this chat" covers the extension as it was approved. Removing or switching
      // off an extension, or changing its tools or write switch, takes it back.
      const before = extensionFingerprints(catalog);
      const after = extensionFingerprints(next);
      const revoked = [...before.keys()].filter((key) => after.get(key) !== before.get(key));
      if (revoked.length > 0) forgetApprovals(revoked);
      catalog = next;
    }
    if (changed || force) {
      for (const registry of state.registries) installInto(registry);
      setStatus({});
    }
  }

  function extensionFingerprints(source) {
    const out = new Map();
    for (const ext of source.extensions ?? []) {
      out.set(ext.key, canonicalJson([
        ext.writeEnabled,
        ext.hiddenWriteCount,
        ext.tools.map((tool) => [tool.id, tool.chatName, tool.readOnly, tool.destructive, tool.confirm, tool.validationParameters ?? tool.parameters]),
        ext.disabledTools.map((tool) => tool.id),
      ]));
    }
    return out;
  }

  function fetchNativeTools() {
    if (nativeRefreshing) return nativeRefreshing;
    nativeRefreshing = (async () => {
      try {
        const tools = await withTimeout(
          Promise.resolve().then(() => getNativeTools()),
          nativeToolsTimeoutMs,
          "Reading native extension tools",
        );
        nativeCache = { tools: Array.isArray(tools) ? tools : [], ready: true, at: Date.now() };
      } catch (error) {
        nativeCache = { tools: nativeCache.tools, ready: nativeCache.ready, at: Date.now() };
        if (attached) warnOnce("native extension tools could not be read", error);
      } finally {
        nativeRefreshing = null;
      }
      return nativeCache.tools;
    })();
    return nativeRefreshing;
  }

  async function readNativeTools(force) {
    if (force) {
      await fetchNativeTools();
      return nativeCache.tools;
    }
    if (!nativeCache.ready) {
      if (!nativeRefreshing && (nativeCache.at === 0 || Date.now() - nativeCache.at >= nativeToolsTtlMs)) {
        void fetchNativeTools();
      }
      if (nativeRefreshing) {
        await waitUpTo(nativeRefreshing, nativeToolsTurnWaitMs);
      }
      return nativeCache.tools;
    }
    if (Date.now() - nativeCache.at >= nativeToolsTtlMs) {
      void fetchNativeTools();
    }
    return nativeCache.tools;
  }

  function refresh({ force = false } = {}) {
    if (!attached) return Promise.resolve();
    if (refreshing) return force ? refreshing.then(() => (attached ? refresh({ force }) : undefined)) : refreshing;
    refreshing = (async () => {
      const native = await readNativeTools(force);
      if (!attached) return;
      applyCatalog(native, { force });
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  // ---- what the chat's registry receives ----------------------------------------

  async function runFind(args, context) {
    stats.finds += 1;
    const conv = conversationState(context?.conversationId);
    const offered = new Set([...conv.offered].filter((name) => installedNames.has(name)));
    const { payload, load } = findExtensionTools(args, {
      catalog,
      access: conv.access ?? "edit",
      guidesSent: conv.guidesSent,
      offered,
    });
    const usable = load.filter((name) => offered.has(name));
    rememberLoaded(conv, usable);
    record({
      kind: "find",
      conversationId: context?.conversationId ?? null,
      queryTokens: typeof args?.query === "string" ? queryTokens(catalog, args.query).slice(0, MAX_TRACE_TOKENS) : undefined,
      names: Array.isArray(args?.names) ? args.names.slice(0, 15) : undefined,
      loaded: usable,
      notLoaded: (payload.not_loaded ?? []).map((row) => row.name),
      disabled: (payload.disabled ?? []).map((row) => row.name),
    });
    const result = textResult(payload, false);
    result.details = { found: Array.isArray(payload.tools) ? payload.tools.length : 0 };
    if (usable.length > 0) result.control = { addTools: usable };
    return result;
  }

  function disabledMessage(tool) {
    return `Writing tools are switched off for "${tool.extensionName}". Tell the user to turn on "${writeSettingName(tool.extensionName)}" in Roam Settings → Tool Hub.`;
  }

  function lookupIn(source, name) {
    const clean = String(name ?? "").trim().replace(/\*$/, "");
    if (!clean) return null;
    const entry = source.byName.get(clean) ?? source.aliases.get(clean);
    if (entry) return { entry };
    const off = findDisabledTool(source, clean);
    return off ? { disabled: off } : null;
  }

  // A tool registered or switched on after this turn started is not in `catalog` yet. Build a
  // fresh catalog to find it without reinstalling anything mid-turn.
  function liveCatalog() {
    try {
      const snapshot = getRegistrySnapshot();
      return buildChatCatalog({
        registryExtensions: snapshot?.extensions ?? [],
        nativeExtensions: readNativeExtensions(nativeCache.tools),
        nativeMeta: snapshot?.nativeMeta ?? [],
        extensionAPI,
      });
    } catch (error) {
      warnOnce("reading the registry for run_extension_tool failed", error);
      return null;
    }
  }

  function resolveTarget(name) {
    const found = lookupIn(catalog, name);
    if (found?.entry) return found;
    const live = liveCatalog();
    return (live ? lookupIn(live, name) : null) ?? found;
  }

  function confirmKey(conversationId, entry, args) {
    return `${conversationId ?? NO_CONVERSATION}::${entry.id}::${canonicalJson(args)}`;
  }

  function liveTokens(key, now) {
    return (confirmTokens.get(key) ?? []).filter((expiresAt) => expiresAt > now);
  }

  function grantConfirmation(conversationId, entry, args) {
    const now = Date.now();
    const key = confirmKey(conversationId, entry, args);
    const list = liveTokens(key, now);
    list.push(now + CONFIRM_TOKEN_TTL_MS);
    confirmTokens.delete(key);
    confirmTokens.set(key, list);
    while (confirmTokens.size > MAX_CONFIRM_KEYS) confirmTokens.delete(confirmTokens.keys().next().value);
  }

  function consumeConfirmation(conversationId, entry, args) {
    const key = confirmKey(conversationId, entry, args);
    const list = liveTokens(key, Date.now());
    if (list.length === 0) {
      confirmTokens.delete(key);
      return false;
    }
    list.shift();
    if (list.length > 0) confirmTokens.set(key, list);
    else confirmTokens.delete(key);
    return true;
  }

  function parseJsonObject(value) {
    if (typeof value !== "string") return value;
    const text = value.trim();
    if (!text.startsWith("{")) return value;
    try {
      return JSON.parse(text);
    } catch {
      return value;
    }
  }

  function validationFailure(entry, detail) {
    let expectedParams = "";
    try {
      expectedParams = formatSchemaSummary(toolSchema(entry));
    } catch {
      expectedParams = "";
    }
    return {
      tool: entry.id,
      code: "validation-failed",
      error: `Invalid arguments for ${entry.chatName}: ${detail}${expectedParams ? `. Expected parameters: ${expectedParams}` : ""}`,
      expectedParams,
    };
  }

  async function executeChatTool(entry, rawArgs, context, extra, { via = "direct" } = {}) {
    const conversationId = context?.conversationId ?? extra?.conversationId;
    const conv = peekConversation(conversationId);
    if (!entry.readOnly && conv?.access === "read") {
      record({ kind: "call", conversationId: conversationId ?? null, name: entry.chatName, via, ok: false, code: "read-only" });
      return textResult({ error: READ_ONLY_MESSAGE, code: "read-only" }, true);
    }
    const toolArgs = normalizeToolArgs(entry, rawArgs);
    // A change runs only with an approval the confirmation step gave for this conversation,
    // this tool and exactly these arguments; each approval runs once.
    if (needsConfirmation(entry) && !consumeConfirmation(conversationId, entry, toolArgs)) {
      stats.blocked += 1;
      record({ kind: "call", conversationId: conversationId ?? null, name: entry.chatName, via, ok: false, code: "not-confirmed" });
      return textResult({ error: "This action was not confirmed.", code: "not-confirmed" }, true);
    }
    let raw;
    try {
      if (!isPlainObject(toolArgs)) {
        raw = validationFailure(entry, "args must be a JSON object");
      } else if (entry.native) {
        const validation = validateAgainstSchema(toolArgs, toolSchema(entry));
        if (!validation.valid) {
          raw = validationFailure(entry, validation.errors.join("; "));
        } else {
          const response = await callNativeTool(entry.id, toolArgs);
          const result = isPlainObject(response) && "result" in response ? response.result : response;
          raw = finalizeToolResult(entry.id, result, maxResultChars);
        }
      } else {
        raw = await runRegistryTool(entry.id, toolArgs, {
          source: "roam-chat",
          conversationId,
          abortSignal: extra?.abortSignal ?? context?.abortSignal,
        });
      }
    } catch (error) {
      raw = { tool: entry.id, code: "execution-error", error: errorMessage(error) };
    }
    const failed = isPlainObject(raw) && typeof raw.error === "string" && typeof raw.code === "string";
    record({
      kind: "call",
      conversationId: context?.conversationId ?? null,
      name: entry.chatName,
      via,
      ok: !failed,
      ...(failed ? { code: raw.code } : {}),
    });
    if (failed) {
      const body = { error: raw.error, code: raw.code };
      if (typeof raw.expectedParams === "string" && raw.expectedParams) body.expectedParams = raw.expectedParams;
      return textResult(body, true);
    }
    markUsed(conv, entry);
    const body = isPlainObject(raw) && "result" in raw && raw.truncated !== true ? raw.result : raw;
    return textResult(body, false);
  }

  async function runTool(chatName, args, context, extra) {
    stats.calls += 1;
    const entry = catalog.byName.get(chatName);
    if (!entry) {
      return textResult({ error: `${chatName} is no longer available. Call ${FIND_TOOL_NAME} to see what is.` }, true);
    }
    return executeChatTool(entry, args, context, extra);
  }

  async function runDispatcher(args, context, extra) {
    stats.calls += 1;
    const request = parseJsonObject(args);
    const name = isPlainObject(request) && typeof request.name === "string" ? request.name.trim() : "";
    if (!name) {
      return textResult({
        error: `${RUN_TOOL_NAME} needs {"name": "<tool name>", "args": {...}}.`,
        code: "validation-failed",
        expectedParams: formatSchemaSummary(RUN_TOOL_PARAMETERS),
      }, true);
    }
    const target = resolveTarget(name);
    if (!target) {
      record({ kind: "call", conversationId: context?.conversationId ?? null, name, via: RUN_TOOL_NAME, ok: false, code: "tool-not-found" });
      return textResult({
        error: `No extension tool is named "${name}". Call ${FIND_TOOL_NAME} to see what is available.`,
        code: "tool-not-found",
      }, true);
    }
    if (target.disabled) {
      record({ kind: "call", conversationId: context?.conversationId ?? null, name, via: RUN_TOOL_NAME, ok: false, code: "write-disabled" });
      return textResult({ error: disabledMessage(target.disabled), code: "write-disabled" }, true);
    }
    return executeChatTool(target.entry, parseJsonObject(request.args), context, extra, { via: RUN_TOOL_NAME });
  }

  async function gateWrite(entry, args, conversationId, signal) {
    try {
      const conv = peekConversation(conversationId);
      if (!entry.readOnly && conv?.access === "read") {
        stats.blocked += 1;
        record({ kind: "block", conversationId: conversationId ?? null, name: entry.chatName, reason: "read-only" });
        return { block: READ_ONLY_MESSAGE };
      }
      // Destructive and confirm-always tools, and chats this session has not seen
      // configured, always ask with Deny / Allow once only.
      const mayRemember = !entry.destructive && entry.confirm !== "always" && Boolean(conv?.access);
      if (mayRemember && (isChatAutoApproved(entry.extensionKey) || conv.approved?.has(entry.extensionKey))) {
        return undefined;
      }
      if (typeof confirmWrite !== "function") {
        stats.blocked += 1;
        record({ kind: "block", conversationId: conversationId ?? null, name: entry.chatName, reason: "no-confirm" });
        return { block: "Tool Hub has no way to ask the person to confirm this change, so it was not made." };
      }
      const decision = await confirmWrite({
        toolName: entry.chatName,
        toolId: entry.id,
        extensionKey: entry.extensionKey,
        extensionName: entry.extensionName,
        description: entry.shortDescription,
        args,
        allowChat: mayRemember,
        signal,
      });
      if (decision === "chat" && mayRemember) {
        if (!(conv.approved instanceof Set)) conv.approved = new Set();
        conv.approved.add(entry.extensionKey);
        return undefined;
      }
      if (decision === "once") return undefined;
      stats.blocked += 1;
      record({ kind: "block", conversationId: conversationId ?? null, name: entry.chatName, reason: "rejected" });
      return { block: "The user rejected this change." };
    } catch (error) {
      warnOnce("confirming a change failed", error);
      stats.blocked += 1;
      record({ kind: "block", conversationId: conversationId ?? null, name: entry.chatName, reason: "confirm-failed" });
      return { block: "Tool Hub could not confirm this change with the person, so it was not made." };
    }
  }

  // Asks when the tool needs it and, on approval, leaves a single-use token for exactly the
  // arguments the tool will run with.
  async function confirmCall(entry, rawArgs, conversationId, signal) {
    if (!needsConfirmation(entry)) return undefined;
    const args = normalizeToolArgs(entry, rawArgs);
    const verdict = await gateWrite(entry, args, conversationId, signal);
    if (!verdict) grantConfirmation(conversationId, entry, args);
    return verdict;
  }

  async function beforeTool(call, task, context) {
    const name = call?.name;
    if (typeof name !== "string" || !installedNames.has(name)) return undefined;
    const conversationId = task?.conversationId ?? context?.conversationId;
    const signal = context?.abortSignal ?? task?.signal;
    if (name === RUN_TOOL_NAME) {
      const request = parseJsonObject(call.arguments);
      const innerName = isPlainObject(request) && typeof request.name === "string" ? request.name.trim() : "";
      const target = innerName ? resolveTarget(innerName) : null;
      // Unknown names and bad arguments are reported by the tool itself.
      if (!target) return undefined;
      if (target.disabled) {
        stats.blocked += 1;
        record({ kind: "block", conversationId: conversationId ?? null, name: target.disabled.chatName, reason: "write-disabled" });
        return { block: disabledMessage(target.disabled) };
      }
      return confirmCall(target.entry, parseJsonObject(request.args), conversationId, signal);
    }
    const entry = catalog.byName.get(name);
    if (!entry) return undefined;
    return confirmCall(entry, call.arguments, conversationId, signal);
  }

  function renderSection(sectionContext) {
    try {
      const conv = peekConversation(sectionContext?.conversationId);
      return renderIndexSection(catalog, {
        access: conv?.access ?? "edit",
        loadedNames: conv ? [...conv.loaded] : [],
        activeExtensions: conv?.activeExtensions ?? [],
        turnHint: conv?.turnHint ?? "",
      });
    } catch (error) {
      warnOnce("rendering the prompt section failed", error);
      return undefined;
    }
  }

  function buildExtension(roamNames) {
    if (!runtime || roamNames.has(FIND_TOOL_NAME)) return null;
    if (catalog.tools.length === 0 && catalog.disabledTools.length === 0) return null;
    const durable = runtime.durable;
    const names = new Set([FIND_TOOL_NAME]);
    const tools = [{
      name: FIND_TOOL_NAME,
      label: "Find extension tools",
      description: FIND_TOOL_DESCRIPTION,
      parameters: FIND_TOOL_PARAMETERS,
      executionMode: "parallel",
      replay: "safe",
      execute: (args, context) => runFind(args, context),
    }];
    if (!roamNames.has(RUN_TOOL_NAME)) {
      names.add(RUN_TOOL_NAME);
      tools.push({
        name: RUN_TOOL_NAME,
        label: "Run extension tool",
        description: RUN_TOOL_DESCRIPTION,
        parameters: RUN_TOOL_PARAMETERS,
        executionMode: "sequential",
        replay: "unsafe",
        outputLimits: { maxBytes: 240_000, maxLines: 60_000 },
        execute: (args, context, extra) => runDispatcher(args, context, extra),
      });
    }
    for (const entry of catalog.tools) {
      // Never shadow one of Roam's own tools: a later extension wins on a name clash.
      if (roamNames.has(entry.chatName) || names.has(entry.chatName)) continue;
      names.add(entry.chatName);
      tools.push({
        name: entry.chatName,
        label: `${entry.extensionName}: ${entry.name}`,
        description: truncateText(`[${entry.extensionName}] ${entry.description || entry.name}`, MAX_CHAT_DESCRIPTION_CHARS),
        parameters: entry.parameters,
        deferred: true,
        executionMode: entry.readOnly ? "parallel" : "sequential",
        replay: entry.readOnly ? "safe" : "unsafe",
        outputLimits: { maxBytes: 240_000, maxLines: 60_000 },
        execute: (args, context, extra) => runTool(entry.chatName, args, context, extra),
      });
    }
    return {
      names,
      extension: durable.defineExtension({
        name: CHAT_EXTENSION_NAME,
        tools,
        sections: [durable.section(CHAT_SECTION_KEY, renderSection)],
        hooks: [durable.hook(durable.ToolTask, { beforeTool })],
      }),
    };
  }

  function installInto(registry) {
    if (!attached || !runtime) return;
    try {
      const roam = registry.snapshot()?.extension?.(ROAM_EXTENSION_NAME);
      if (!roam) return;
      const roamNames = new Set((roam.tools ?? []).map((tool) => tool?.name).filter(Boolean));
      const key = `${instanceId}\u0000${catalog.signature}\u0000${[...roamNames].sort().join(",")}`;
      if (state.installed.get(registry) !== key) {
        const built = buildExtension(roamNames);
        if (!built) {
          registry.uninstall({ name: CHAT_EXTENSION_NAME });
          state.installed.delete(registry);
          installedNames = new Set();
        } else {
          registry.install(built.extension);
          state.installed.set(registry, key);
          installedNames = built.names;
        }
      }
      if (state.patches?.conversation && state.installed.has(registry)) {
        setStatus({ phase: "attached", detail: "" });
      }
    } catch (error) {
      fail("installing into the chat registry failed", error);
    }
  }

  function adoptRegistry(registry) {
    state.registries.delete(registry);
    state.registries.add(registry);
    while (state.registries.size > MAX_TRACKED_REGISTRIES) {
      state.registries.delete(state.registries.values().next().value);
    }
    installInto(registry);
  }

  // ---- what happens on each chat turn --------------------------------------------

  async function augmentConfig(conversation, config, context) {
    if (!isPlainObject(config) || !Array.isArray(config.tools)) return config;
    const roamNames = config.tools.map((tool) => tool?.name).filter((name) => typeof name === "string");
    if (!ROAM_CHAT_MARKER_TOOLS.some((name) => roamNames.includes(name))) return config;

    stats.turns += 1;
    const conv = conversationState(conversation.id);
    conv.access = deriveChatAccess(roamNames);
    conv.offered = new Set();
    conv.turnHint = "";
    conv.turnCount += 1;
    pruneLoaded(conv);
    await refresh();
    if (!attached) return config;

    if (!conv.probed) {
      conv.probed = true;
      // Reading the agent makes the harness read its registry, which is how a registry
      // that existed before this bridge loaded gets noticed.
      try {
        await conversation.agent(context);
        await Promise.resolve();
      } catch (error) {
        warnOnce("probing the conversation failed", error);
      }
      if (!attached) return config;
    }

    const taken = new Set(roamNames);
    const allowed = catalog.tools.filter((tool) => (
      installedNames.has(tool.chatName) && !taken.has(tool.chatName) && (tool.readOnly || conv.access !== "read")
    ));
    if (!installedNames.has(FIND_TOOL_NAME)) {
      conv.offered = new Set();
      return config;
    }

    const offeredNames = allowed.map((tool) => tool.chatName);
    conv.offered = new Set(offeredNames);
    const hubNames = [FIND_TOOL_NAME];
    if (installedNames.has(RUN_TOOL_NAME) && !taken.has(RUN_TOOL_NAME)) hubNames.push(RUN_TOOL_NAME);
    const next = {
      ...config,
      tools: [...config.tools, ...hubNames.map((name) => ({ name })), ...offeredNames.map((name) => ({ name }))],
    };
    const loaded = [...conv.loaded].filter((name) => conv.offered.has(name));
    if (config.modelTools === undefined) {
      if (loaded.length > 0) next.modelTools = { add: loaded.map((name) => ({ name })) };
    } else if (isPlainObject(config.modelTools) && loaded.length > 0) {
      // Roam set its own model tools for this turn; keep them and add ours.
      const existing = Array.isArray(config.modelTools.add) ? config.modelTools.add : [];
      const have = new Set(existing.map((row) => (typeof row === "string" ? row : row?.name)));
      next.modelTools = {
        ...config.modelTools,
        add: [...existing, ...loaded.filter((name) => !have.has(name)).map((name) => ({ name }))],
      };
    }
    return next;
  }

  async function verifyTurn(conversation, context) {
    if (!attached || state.status.verified === true) return;
    try {
      const agent = await conversation.agent(context);
      if (!attached) return;
      const names = (agent?.tools ?? []).map((tool) => tool?.name);
      setStatus({ verified: names.includes(FIND_TOOL_NAME) });
    } catch {
      // Verification is a courtesy for the status line.
    }
  }

  async function preload(conversation, input, context, originalConfigure) {
    if (input?.type !== "input") return;
    if (catalog.tools.length === 0 && catalog.disabledTools.length === 0) return;
    const conv = peekConversation(conversation.id);
    if (!conv?.access) return;
    const offered = conv.offered instanceof Set ? conv.offered : new Set();
    let text = extractText(input.content);
    const blockRun = BLOCK_RUN_UID_RE.exec(text);
    // Ask AI on a block wraps the request in fixed wording; only the block's own text
    // says what the person wants.
    if (blockRun) text = String(readBlockText(blockRun[1]) ?? "");
    if (!text.trim()) return;
    const autoLoad = isAutoLoadEnabled();
    const hints = suggestToolsWithHints(catalog, text, {
      access: conv.access,
      exclude: [...conv.loaded],
      max: MAX_PRELOAD,
      activeExtensions: conv.activeExtensions,
    });
    const match = hints.disabledMatch;
    if (match) {
      const sample = match.tools.length > 0 ? ` (${match.tools.join(", ")})` : "";
      conv.turnHint = `This request matches ${match.extensionName} writing tools${sample} that are switched off. Tell the person to turn on "${match.settingName}" in Roam Settings → Tool Hub; do not imitate those tools with hand-written blocks.`;
    }
    const picks = autoLoad
      ? hints.tools.map((tool) => tool.chatName).filter((name) => offered.has(name) && installedNames.has(name))
      : [];
    record({
      kind: "preload",
      conversationId: conversation.id ?? null,
      mode: hints.mode,
      autoLoad,
      picks,
      top: hints.topMatches,
      disabled: match ? { extension: match.extensionName, tools: match.tools } : null,
      promptChars: text.length,
      tokens: hints.tokens.slice(0, MAX_TRACE_TOKENS),
    });
    if (picks.length === 0) return;
    rememberLoaded(conv, picks);
    const activeLoaded = [...conv.loaded].filter((name) => {
      if (!offered.has(name) || !installedNames.has(name)) return false;
      const entry = catalog.byName.get(name);
      return Boolean(entry && (entry.readOnly || conv.access !== "read"));
    });
    if (activeLoaded.length === 0) return;
    await originalConfigure.call(
      conversation,
      { modelTools: { add: activeLoaded.map((name) => ({ name })) } },
      context,
    );
    stats.preloads += 1;
  }

  const impl = {
    onRuntime,
    onRegistry: adoptRegistry,
    async configure(conversation, config, context, original) {
      let next = config;
      try {
        next = await augmentConfig(conversation, config, context);
      } catch (error) {
        warnOnce("preparing a turn failed", error);
        next = config;
      }
      if (next === config) return original.call(conversation, config, context);
      let result;
      try {
        result = await original.call(conversation, next, context);
      } catch (error) {
        const conv = peekConversation(conversation.id);
        if (conv) conv.offered = new Set();
        warnOnce("Roam rejected the extended tool list", error);
        return original.call(conversation, config, context);
      }
      void verifyTurn(conversation, context);
      return result;
    },
    async submit(conversation, input, context, original, originalConfigure) {
      try {
        await preload(conversation, input, context, originalConfigure);
      } catch (error) {
        warnOnce("loading tools ahead of a turn failed", error);
      }
      return original.call(conversation, input, context);
    },
  };

  // ---- patching the runtime ------------------------------------------------------

  function patchRegistryPrototype(proto) {
    const originalInstall = proto.install;
    const originalSnapshot = proto.snapshot;
    if (typeof originalInstall !== "function" || typeof originalSnapshot !== "function" || typeof proto.uninstall !== "function") {
      throw new Error("the chat registry no longer has install, snapshot and uninstall");
    }
    const install = function install(extension) {
      const result = originalInstall.call(this, extension);
      try {
        if (extension?.name === ROAM_EXTENSION_NAME) state.impl?.onRegistry(this);
      } catch (error) {
        logger.warn?.(`${LOG_PREFIX} Chat bridge: registry install hook failed`, error);
      }
      return result;
    };
    const snapshot = function snapshot() {
      const result = originalSnapshot.call(this);
      try {
        if (state.impl && !state.registries.has(this) && result?.extension?.(ROAM_EXTENSION_NAME)) {
          state.registries.add(this);
          const registry = this;
          queueMicrotask(() => state.impl?.onRegistry(registry));
        }
      } catch (error) {
        logger.warn?.(`${LOG_PREFIX} Chat bridge: registry snapshot hook failed`, error);
      }
      return result;
    };
    proto.install = install;
    proto.snapshot = snapshot;
    return { proto, originalInstall, originalSnapshot, install, snapshot };
  }

  function patchConversationPrototype(proto) {
    const originalConfigure = proto.configure;
    const originalSubmit = proto.submit;
    if (typeof originalConfigure !== "function" || typeof originalSubmit !== "function" || typeof proto.agent !== "function") {
      throw new Error("a chat conversation no longer has configure, submit and agent");
    }
    const configure = function configure(config, context) {
      const active = state.impl;
      if (!active) return originalConfigure.call(this, config, context);
      return active.configure(this, config, context, originalConfigure);
    };
    const submit = function submit(input, context) {
      const active = state.impl;
      if (!active) return originalSubmit.call(this, input, context);
      return active.submit(this, input, context, originalSubmit, originalConfigure);
    };
    proto.configure = configure;
    proto.submit = submit;
    return { proto, originalConfigure, originalSubmit, configure, submit };
  }

  async function discoverConversationPrototype(piRuntime) {
    const durable = piRuntime.durable;
    const context = durable.BACKGROUND_CONTEXT;
    let harness;
    try {
      harness = await durable.Harness.open(
        new durable.MemoryStorage(),
        { models: piRuntime.createModels(), registry: durable.createRegistry(), settings: {} },
        context,
      );
      const conversation = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
      return Object.getPrototypeOf(conversation);
    } finally {
      if (harness && typeof harness.close === "function") {
        try {
          await harness.close(context);
        } catch {
          // The throwaway harness holds nothing worth keeping.
        }
      }
    }
  }

  async function onRuntime(piRuntime) {
    if (!attached) return;
    const problem = checkRuntimeShape(piRuntime);
    if (problem) {
      fail(`Roam's chat runtime changed: ${problem}`);
      return;
    }
    runtime = piRuntime;
    try {
      if (!state.patches) state.patches = { registry: null, conversation: null };
      if (!state.patches.registry) {
        state.patches.registry = patchRegistryPrototype(Object.getPrototypeOf(piRuntime.durable.createRegistry()));
      }
      await refresh({ force: true });
      if (!attached) return;
      if (!state.patches.conversation) {
        setStatus({ phase: "starting", detail: "" });
        const proto = await withTimeout(
          discoverConversationPrototype(piRuntime),
          DISCOVERY_TIMEOUT_MS,
          "Finding the chat conversation type",
        );
        if (!attached) return;
        if (!state.patches.conversation) state.patches.conversation = patchConversationPrototype(proto);
      }
      for (const registry of state.registries) installInto(registry);
      if (attached && state.status.phase !== "attached" && state.status.phase !== "failed") {
        setStatus({ phase: "ready", detail: "" });
      }
    } catch (error) {
      if (!attached) return;
      fail(`Roam's chat runtime changed: ${errorMessage(error)}`, error);
    }
  }

  function installRuntimeTrap() {
    if (state.trap) return true;
    const existing = Object.getOwnPropertyDescriptor(windowRef, RUNTIME_GLOBAL);
    if (existing && !existing.configurable) return false;
    let held;
    const trap = {
      get() {
        return held;
      },
      set(value) {
        held = value;
        state.trap = null;
        Object.defineProperty(windowRef, RUNTIME_GLOBAL, {
          configurable: true,
          enumerable: true,
          writable: true,
          value,
        });
        if (value) void state.impl?.onRuntime(value);
      },
    };
    Object.defineProperty(windowRef, RUNTIME_GLOBAL, {
      configurable: true,
      enumerable: true,
      get: trap.get,
      set: trap.set,
    });
    state.trap = trap;
    return true;
  }

  function removeRuntimeTrap() {
    const trap = state.trap;
    if (!trap) return;
    const existing = Object.getOwnPropertyDescriptor(windowRef, RUNTIME_GLOBAL);
    if (existing?.set === trap.set) delete windowRef[RUNTIME_GLOBAL];
    state.trap = null;
  }

  function restorePatches() {
    const patches = state.patches;
    if (!patches) return;
    let clean = true;
    const registry = patches.registry;
    if (registry) {
      if (registry.proto.install === registry.install && registry.proto.snapshot === registry.snapshot) {
        registry.proto.install = registry.originalInstall;
        registry.proto.snapshot = registry.originalSnapshot;
        patches.registry = null;
      } else {
        clean = false;
      }
    }
    const conversation = patches.conversation;
    if (conversation) {
      if (conversation.proto.configure === conversation.configure && conversation.proto.submit === conversation.submit) {
        conversation.proto.configure = conversation.originalConfigure;
        conversation.proto.submit = conversation.originalSubmit;
        patches.conversation = null;
      } else {
        clean = false;
      }
    }
    // Wrappers someone else wrapped again stay in place and pass straight through.
    if (clean) state.patches = null;
  }

  return {
    attach() {
      if (attached) return;
      if (!hasWindow) {
        fail("there is no browser window to attach to");
        return;
      }
      attached = true;
      state.impl = impl;
      const existing = windowRef[RUNTIME_GLOBAL];
      if (existing) {
        setStatus({ phase: "starting", detail: "", verified: false });
        void onRuntime(existing);
      } else if (installRuntimeTrap()) {
        setStatus({ phase: "waiting", detail: "", verified: false });
      } else {
        fail("Roam's chat runtime cannot be observed in this window");
      }
    },

    detach() {
      if (!attached) return;
      attached = false;
      if (state.impl === impl) state.impl = null;
      for (const registry of state.registries) {
        try {
          registry.uninstall({ name: CHAT_EXTENSION_NAME });
        } catch {
          // The registry may belong to a harness that has closed.
        }
        state.installed.delete(registry);
      }
      installedNames = new Set();
      confirmTokens.clear();
      forgetApprovals();
      state.trace = [];
      removeRuntimeTrap();
      restorePatches();
      runtime = null;
      setStatus({ phase: "off", detail: "", verified: false });
    },

    /** Re-read extensions and settings and update the chat. */
    refresh: (options) => (attached ? refresh({ force: true, ...options }) : Promise.resolve()),

    status: () => state.status,

    /** Recent preload, find, call and block decisions, oldest first (a copy). */
    trace: () => [...state.trace],

    get attached() {
      return attached;
    },
  };
}
