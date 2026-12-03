import { MAX_DESCRIPTION_CHARS, MAX_GUIDE_CHARS } from "./constants.js";
import { truncateText } from "./registry.js";
import { coerceArgsToSchema, extractSchemaEnumStrings, formatSchemaSummary } from "./schema-validator.js";
import { isExtensionEnabled, isExtensionWriteEnabled } from "./settings.js";

export { MAX_GUIDE_CHARS };
export const FIND_TOOL_NAME = "find_extension_tools";
export const RUN_TOOL_NAME = "run_extension_tool";
export const NATIVE_KEY_PREFIX = "native:";
export const DEFAULT_LOAD_LIMIT = 8;
export const MAX_LOAD_LIMIT = 15;
export const MAX_PRELOAD = 6;
export const MAX_CHAT_DESCRIPTION_CHARS = 1800;
// Scores are on a catalog-size-independent scale: one hit of a rare word in a tool name is
// worth 3, in an extension name 2.2, in a tool description 1.
export const PRELOAD_MIN_SCORE = 1.5;
export const PRELOAD_RELATIVE_SCORE = 0.55;
export const MAX_PROVIDER_SCHEMA_CHARS = 4000;

const SECOND_EXTENSION_RELATIVE = 0.6;
const FOLLOW_UP_FLOOR_FACTOR = 0.45;
const MAX_FOLLOW_UP_TOOLS = 3;
const MAX_ACTIVE_GUIDES = 6;
const MAX_INDEX_SECTION_CHARS = 4800;
const MAX_INDEX_SUMMARY_CHARS = 220;
const MAX_INDEX_KEYWORDS = 6;
const MAX_NOT_LOADED_SCHEMAS = 5;
const READ_INTENT_WRITE_FACTOR = 0.35;
const WRITE_INTENT_BOOST = 1.2;
const TIE_RATIO = 0.95;
const SECONDARY_LEVEL_SHARE = 0.3;
const MAX_SCHEMA_DEPTH = 24;
// A tool counts as clearly matched only when its specific (non-generic) words add up to this.
const MIN_SPECIFIC_SCORE = 0.6;
const MAX_INDEX_GUIDES_CHARS = 1800;
// Room kept free after the static part of the section for loaded guides and the turn hint.
const INDEX_DYNAMIC_RESERVE = 1200;
const MAX_PROVIDER_ENUM_VALUES = 12;
const MAX_PROVIDER_ENUM_CHARS = 240;

const MAX_SHORT_DESCRIPTION_CHARS = 300;
const MAX_SUMMARY_CHARS = 140;
const MAX_INDEX_NAMES_PER_EXTENSION = 40;
const MAX_INDEX_NAMES_TOTAL = 160;
const MAX_QUERY_TOKENS = 120;
const MAX_QUERY_HEAD_TOKENS = 50;
const MAX_QUERY_TAIL_TOKENS = MAX_QUERY_TOKENS - MAX_QUERY_HEAD_TOKENS;
const CHAT_TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const HUB_SIGNATURE_NAMES = ["list_extensions", "describe_tools", "run_read_tool"];
const COMPANION_NAME_TOKENS = new Map([["search", 2], ["list", 2], ["find", 2], ["get", 1], ["read", 1]]);
const DESTRUCTIVE_NAME_TOKENS = new Set([
  "delete", "remove", "clear", "drop", "destroy", "purge", "wipe", "reset", "restore", "archive", "bulk",
]);
const DESTRUCTIVE_INTENT_WORDS = [
  "delete", "remove", "clear", "drop", "destroy", "purge", "wipe", "reset", "restore", "archive", "bulk",
  "trash", "erase",
];
const WRITE_VERBS = [
  "create", "add", "make", "new", "insert", "set", "change", "update", "edit", "modify", "sort", "fill",
  "merge", "delete", "remove", "archive", "snooze", "organize", "reschedule", "connect", "arrange", "mark",
  "resize", "put", "turn", "convert", "apply", "write", "newreminder",
];
const BULK_INTENT_WORDS = new Set(["all", "every", "everything", "each", "bulk", "batch", "mass"]);
const READ_CUE_RE = /\b(?:what|what's|whats|which|show|list|how many|where|who|why|check|view|inspect|find|any|is there|are there|do i have)\b/;
const FOLLOW_UP_WORDS = new Set([
  "it", "its", "this", "that", "them", "another", "also", "now", "instead", "more", "same", "again",
  "wider", "narrower", "bigger", "smaller", "column", "columns", "row", "rows", "sort", "color", "colour",
  "style", "undo",
]);
const SHORT_STOP_WORDS = new Set([
  "to", "of", "in", "on", "at", "by", "as", "is", "it", "or", "an", "be", "do", "go", "if", "me", "my",
  "no", "so", "up", "us", "we", "he", "am",
]);
const NOT_OFFERED_REASON =
  `Not in your tool list this turn. Run it now with ${RUN_TOOL_NAME} ({"name": "<tool>", "args": {...}}), using params below.`;

// Words that say what to do but not what to do it to. They help order tools inside one
// extension and count for little when deciding whether an extension is relevant at all.
const GENERIC_WORDS = [
  "list", "get", "create", "add", "set", "delete", "remove", "find", "search", "update", "modify",
  "insert", "apply", "return", "read", "write", "change", "edit", "open", "run", "export", "name",
  "value", "text", "item", "thing", "first", "last", "next", "current", "today", "day",
  "detailed", "detail", "suggest", "suggestion", "manage", "summary", "graph", "save", "copy", "move",
  "check", "view", "display", "print", "send", "keep", "make", "new", "build",
  // Everyday verbs that also name things in some extensions ("caret_get_look", a "sound" enum).
  "look", "sound", "seem", "feel",
  // Number words: "two" is an arrow-end enum value, "add two numbers" is not about arrows.
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "none", "zero",
  "both", "half", "couple", "few", "several",
];
const GENERIC_TOKEN_WEIGHT = 0.4;

// General-English synonyms. Each maps a word a person says to words extensions use.
const DOMAIN_ALIASES = [
  [["whiteboard", "canvas", "mindmap"], ["board", "card"], 0.9],
  [["diagram", "flowchart", "sticky"], ["board", "card"], 0.6],
  [["spreadsheet", "datagrid", "worksheet"], ["table", "grid"], 0.9],
  [["table"], ["grid"], 0.75],
  [["column"], ["col"], 0.9],
  [["col"], ["column"], 0.9],
  [["subtask", "todo"], ["task"], 0.9],
  [["reminder", "remind", "deadline", "overdue", "due"], ["task"], 0.6],
  // "remind me to ..." (a phrase token) asks for a new task; "remind me what ..." does not.
  [["newreminder"], ["task"], 0.9],
  [["plot", "trend", "sparkline"], ["chart", "series"], 0.75],
  [["cursor"], ["caret"], 0.9],
  [["caret"], ["cursor"], 0.9],
  [["schedule", "agenda", "reschedule", "timeblock"], ["timeblock", "schedule"], 0.75],
  [["neighbor", "nearby"], ["neighborhood"], 0.75],
  [["connect"], ["neighborhood"], 0.6],
  [["cooccur"], ["similar"], 0.75],
];
// Low-weight aliases that never make a tool count as clearly matched on their own.
const GENERIC_ALIASES = [
  [["graph"], ["chart", "series"]],
  [["add"], ["create", "insert"]],
  [["make", "new", "build", "newreminder"], ["create"]],
  [["remove", "erase", "trash"], ["delete"]],
  [["delete"], ["remove"]],
  [["change", "modify", "edit", "adjust", "tweak"], ["update", "set", "modify"]],
  [["tidy", "cleanup", "reorganize"], ["organize"]],
  [["wider", "narrower", "width", "height", "size"], ["resize"]],
];
const QUERY_PHRASES = [
  [/\bmind[\s-]+maps?\b/g, "mindmap"],
  [/\btime[\s-]+blocks?\b/g, "timeblock"],
  [/\bsticky[\s-]+notes?\b/g, "sticky"],
  [/\bto-dos?\b/g, "todo"],
  [/\b(?:my|a|the|new|add)\s+to\s+do\b/g, "todo"],
  [/\bto\s+do\s+(?:lists?|items?)\b/g, "todo"],
  [/\bco[\s-]+occurs?\b/g, "cooccur"],
  [/\bco[\s-]+occurr(?:ing|ence|ences)\b/g, "cooccur"],
  [/\bclean[\s-]+up\b/g, "cleanup"],
  [/\blook(?:ing|s|ed)?[\s-]+up\b/g, "lookup"],
  [/\bremind\s+(?:me|us|him|her|them)\s+to\b/g, "newreminder"],
  // "graph my sleep" uses graph as a verb; "my graph" is the Roam graph.
  [/^\s*(?:please\s+)?(?:graph|chart)\s+(?:my|the|our|this|these|those|how|a)\b/g, "plot"],
];

// Names Roam's own chat uses or may use. A hub tool never takes one of these.
export const ROAM_CHAT_TOOL_NAMES = Object.freeze([
  "get_block", "get_page", "get_backlinks", "search", "get_comments",
  "search_templates", "roam_query", "datalog_query", "get_open_windows", "get_selection",
  "suggest_links", "semantic_search", "file_get",
  "create_page", "create_block", "append_to_daily_note", "update_block", "delete_block",
  "move_block", "add_comment", "delete_page", "update_page", "open_main_window",
  "open_sidebar", "add_shortcut", "remove_shortcut", "file_delete",
  "web_search", "get_graph_guidelines", "call_extension_tool", "file_upload",
]);

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "you", "are", "can", "use",
  "all", "any", "not", "but", "via", "one", "please", "want", "need", "show", "give",
  "tell", "what", "which", "how", "when", "where", "there", "have", "has", "some", "then", "them",
  "they", "their", "about", "also", "just", "like", "would", "should", "could", "its", "out", "who",
  "was", "were", "will", "does", "did", "our", "her", "his", "him", "she", "here", "each", "every",
  "more", "most", "than", "roam", "block", "blocks", "page", "pages", "uid", "tool", "tools",
]);

// ---- stemming -------------------------------------------------------------------

const ED_EXCEPTIONS = new Set([
  "embed", "bed", "shed", "red", "seed", "speed", "need", "feed", "bleed", "breed", "proceed", "exceed",
  "succeed", "hundred", "sacred", "naked", "wicked", "bred", "fled", "led", "wed", "sled",
]);
const ING_EXCEPTIONS = new Set([
  "during", "morning", "evening", "string", "spring", "bring", "thing", "something", "nothing", "anything",
  "everything", "king", "ring", "wing", "sing", "sting", "swing", "ceiling", "pudding", "wedding",
]);
const LY_EXCEPTIONS = new Set([
  "family", "early", "italy", "anomaly", "assembly", "butterfly", "jelly", "belly", "holly", "rely",
]);
const NO_DOUBLE_UNDO = new Set(["l", "s", "z", "f"]);
const VOWEL_RE = /[aeiouy]/;

function undoubleConsonant(stem) {
  const n = stem.length;
  if (n < 4) return stem;
  const last = stem[n - 1];
  if (last === stem[n - 2] && !VOWEL_RE.test(last) && !NO_DOUBLE_UNDO.has(last)) return stem.slice(0, -1);
  return stem;
}

/**
 * Conservative English stemmer used on both the query and the index. It only folds
 * regular inflections (plurals, -ing, -ed, -ly, a silent final e), so "sorting" and
 * "sorted" meet "sort" while "tablespoon", "keyboard" and "projection" stay themselves.
 */
export function stemToken(token) {
  let t = String(token ?? "").toLowerCase();
  if (t.length <= 3 || /\d/.test(t) || !/^[a-z]+$/.test(t)) return t;

  if (t.endsWith("ies") && t.length > 4) t = `${t.slice(0, -3)}y`;
  else if (t.endsWith("sses")) t = t.slice(0, -2);
  else if (t.endsWith("uses") && t.length > 5) t = t.slice(0, -2);
  else if (/(?:ch|sh|x|z)es$/.test(t) && t.length > 4) t = t.slice(0, -2);
  else if (t.endsWith("s") && t.length > 3 && !/(?:ss|us|is)$/.test(t)) t = t.slice(0, -1);

  if (t.endsWith("ied") && t.length > 4) {
    t = `${t.slice(0, -3)}y`;
  } else if (t.endsWith("ing") && t.length > 5 && !ING_EXCEPTIONS.has(t)) {
    const stem = t.slice(0, -3);
    if (VOWEL_RE.test(stem)) t = undoubleConsonant(stem);
  } else if (t.endsWith("ed") && t.length > 4 && !t.endsWith("eed") && !ED_EXCEPTIONS.has(t)) {
    const stem = t.slice(0, -2);
    if (VOWEL_RE.test(stem)) t = undoubleConsonant(stem);
  } else if (t.endsWith("ly") && t.length > 5 && !t.endsWith("pply") && !LY_EXCEPTIONS.has(t)) {
    t = t.slice(0, -2);
  }

  if (t.length >= 4 && t.endsWith("e") && !t.endsWith("ee")) t = t.slice(0, -1);
  return t;
}

function stemSet(words) {
  return new Set(words.map(stemToken));
}

const GENERIC_TOKENS = stemSet(GENERIC_WORDS);
const WRITE_VERB_WORDS = new Set(WRITE_VERBS);
const DESTRUCTIVE_INTENT_STEMS = stemSet(DESTRUCTIVE_INTENT_WORDS);

function buildAliasMap(rows, generic) {
  const map = new Map();
  for (const [keys, targets, weight = 1] of rows) {
    for (const key of keys) {
      const stem = stemToken(key);
      const list = map.get(stem) ?? [];
      for (const target of targets) {
        const targetStem = stemToken(target);
        if (targetStem === stem || list.some((row) => row.token === targetStem)) continue;
        list.push({ token: targetStem, weight: generic ? 1 : weight, generic });
      }
      map.set(stem, list);
    }
  }
  return map;
}

const QUERY_ALIASES = buildAliasMap(DOMAIN_ALIASES, false);
const GENERIC_ACTION_ALIASES = buildAliasMap(GENERIC_ALIASES, true);

function aliasesFor(token) {
  return [...(QUERY_ALIASES.get(token) ?? []), ...(GENERIC_ACTION_ALIASES.get(token) ?? [])];
}

// ---- tokenizing -----------------------------------------------------------------

function splitIdentifiers(text) {
  return String(text ?? "")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/[_-]+/g, " ");
}

function phraseTokens(lower) {
  const extra = [];
  for (const [re, token] of QUERY_PHRASES) {
    re.lastIndex = 0;
    if (re.test(lower)) extra.push(token);
  }
  return extra;
}

function rawWords(text) {
  return String(text ?? "").toLowerCase().match(TOKEN_RE) ?? [];
}

function pushToken(out, seen, raw, shortAllow) {
  if (raw.length < 2) return;
  if (raw.length === 2) {
    if (!shortAllow || SHORT_STOP_WORDS.has(raw) || !shortAllow.has(raw)) return;
  } else if (STOP_WORDS.has(raw)) {
    return;
  }
  if (raw.length > 3 && raw.endsWith("s") && STOP_WORDS.has(raw.slice(0, -1))) return;
  const token = raw.length === 2 ? raw : stemToken(raw);
  if (seen.has(token)) return;
  seen.add(token);
  out.push(token);
}

/**
 * Lowercase stemmed tokens of free text, deduplicated. Two-letter tokens are kept only
 * when `shortAllow` (a Set) names them; the catalog derives that set from its own names.
 */
export function tokenize(text, { shortAllow = null, identifiers = false, phrases = true } = {}) {
  const source = identifiers ? splitIdentifiers(text) : String(text ?? "");
  const lower = source.toLowerCase();
  const out = [];
  const seen = new Set();
  for (const raw of lower.match(TOKEN_RE) ?? []) pushToken(out, seen, raw, shortAllow);
  if (phrases) for (const token of phraseTokens(lower)) pushToken(out, seen, token, shortAllow);
  return out;
}

function hasAnyStem(text, stems) {
  return rawWords(text).some((word) => stems.has(stemToken(word)));
}

/** True when the words ask to delete, clear, archive or otherwise undo things. */
export function isDestructiveIntent(text) {
  return hasAnyStem(text, DESTRUCTIVE_INTENT_STEMS);
}

// Only the plain verb counts: "connected" and "sorted" describe things, "connect" and
// "sort" ask for a change.
function hasWriteIntent(text) {
  if (rawWords(text).some((word) => WRITE_VERB_WORDS.has(word))) return true;
  return phraseTokens(String(text ?? "").toLowerCase()).some((token) => WRITE_VERB_WORDS.has(token));
}

/** True when the words ask about everything or all of something ("snooze all overdue tasks"). */
export function isBulkIntent(text) {
  return rawWords(text).some((word) => BULK_INTENT_WORDS.has(word));
}

/** True for questions and read requests that contain no clear writing verb. */
export function isReadIntent(text) {
  const lower = String(text ?? "").toLowerCase().replace(/[’']/g, "'");
  const asks = READ_CUE_RE.test(lower) || /\?\s*$/.test(lower.trim());
  return asks && !hasWriteIntent(text);
}

/** Short messages, or ones that point back at what was just done ("make it wider"). */
export function isFollowUpPrompt(text) {
  const words = rawWords(text);
  if (words.length === 0) return false;
  if (words.length <= 12) return true;
  return words.some((word) => FOLLOW_UP_WORDS.has(word));
}

export function isDestructiveToolName(name) {
  return String(name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((token) => DESTRUCTIVE_NAME_TOKENS.has(token));
}

/**
 * True for a tool that counts as destructive only because "bulk" is in its name
 * (bt_bulk_snooze). Never true for a tool its author marked destructive or confirm
 * "always", or one whose name also says delete, remove, clear, archive and the like.
 */
export function isBulkOnlyDestructive(tool) {
  if (!tool || tool.confirm === "always") return false;
  const declared = "declaredDestructive" in tool ? tool.declaredDestructive === true : tool.destructive === true;
  if (declared) return false;
  const risky = String(tool.name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => DESTRUCTIVE_NAME_TOKENS.has(token));
  return risky.length > 0 && risky.every((token) => token === "bulk");
}

function isTemplateTool(tool) {
  return String(tool?.name ?? "").toLowerCase().includes("template");
}

// ---- small helpers --------------------------------------------------------------

/** What Roam's per-turn tool list says this chat may do. */
export function deriveChatAccess(roamToolNames) {
  const names = new Set(Array.isArray(roamToolNames) ? roamToolNames : []);
  if (names.has("update_block")) return "edit";
  if (names.has("create_block")) return "append";
  return "read";
}

function isToolAllowed(tool, access) {
  return tool.readOnly || access !== "read";
}

function sanitizeNamePart(text) {
  return String(text ?? "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
}

function lastPathSegment(text) {
  const cleaned = String(text ?? "").replace(/\/+$/, "");
  return cleaned.slice(cleaned.lastIndexOf("/") + 1) || cleaned;
}

function nativeDisplayName(extensionId) {
  const words = lastPathSegment(extensionId)
    .replace(/^roam[-_]/i, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1));
  return words.join(" ") || String(extensionId);
}

function firstSentence(text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  const match = clean.match(/^.+?[.!?](?=\s|$)/);
  return match ? match[0] : clean;
}

/** Cuts at a word boundary and adds an ellipsis; never splits a word. */
function clipWords(text, maxChars) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 1) return "";
  const cut = clean.slice(0, maxChars - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > maxChars * 0.4 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

function fitCapabilityList(prefix, items, maxChars) {
  let out = prefix;
  let used = 0;
  for (const item of items) {
    const next = used === 0 ? `${out}${item}` : `${out}, ${item}`;
    const reserve = used + 1 < items.length ? 3 : 0;
    if (next.length + reserve > maxChars) break;
    out = next;
    used += 1;
  }
  if (used === 0) return clipWords(`${prefix}${items.join(", ")}`, maxChars);
  return used < items.length ? `${out}, …` : out;
}

function nativeCapabilities(tools) {
  const groups = new Map();
  for (const tool of tools) {
    const phrase = tool.name.toLowerCase().replace(/[_-]+/g, " ").trim();
    if (!phrase) continue;
    const [verb, ...rest] = phrase.split(" ");
    if (!groups.has(verb)) groups.set(verb, []);
    const remainder = rest.join(" ");
    const bucket = groups.get(verb);
    if (remainder && !bucket.includes(remainder)) bucket.push(remainder);
  }
  return [...groups.entries()].map(([verb, rests]) => (rests.length ? `${verb} ${rests.join("/")}` : verb));
}

/**
 * Groups Roam's native `extensionAPI.ai` tools (the `extensionTools` list from
 * `data.ai.getGraphGuidelines`) into the same record shape the registry reader produces.
 * Tool Hub's own five native tools are left out.
 */
export function readNativeExtensions(rawTools) {
  const groups = new Map();
  for (const raw of Array.isArray(rawTools) ? rawTools : []) {
    const id = typeof raw?.tool === "string" ? raw.tool.trim() : "";
    if (!id) continue;
    const extensionId = typeof raw.extension === "string" && raw.extension
      ? raw.extension
      : id.slice(0, Math.max(0, id.lastIndexOf("/")));
    const name = (id.startsWith(extensionId) ? id.slice(extensionId.length) : lastPathSegment(id))
      .replace(/^\/+/, "");
    if (!name || !extensionId) continue;
    if (!groups.has(extensionId)) groups.set(extensionId, []);
    const description = typeof raw.description === "string" ? raw.description.trim() : "";
    const parameters = raw.inputSchema && typeof raw.inputSchema === "object" && !Array.isArray(raw.inputSchema)
      ? raw.inputSchema
      : { type: "object", properties: {} };
    groups.get(extensionId).push({
      id,
      name,
      description,
      shortDescription: truncateText(description, MAX_SHORT_DESCRIPTION_CHARS),
      readOnly: raw.scope === "read",
      scope: typeof raw.scope === "string" ? raw.scope : "edit",
      parameters,
      native: true,
    });
  }

  const extensions = [];
  for (const [extensionId, tools] of groups) {
    const names = new Set(tools.map((tool) => tool.name));
    if (HUB_SIGNATURE_NAMES.every((name) => names.has(name))) continue;
    const key = `${NATIVE_KEY_PREFIX}${extensionId}`;
    const name = nativeDisplayName(extensionId);
    for (const tool of tools) {
      tool.extensionKey = key;
      tool.extensionName = name;
    }
    const readCount = tools.filter((tool) => tool.readOnly).length;
    let summary;
    if (tools.length >= 3) {
      const lead = firstSentence(tools.find((tool) => /^(?:list|search|find|get)/i.test(tool.name))?.description ?? "");
      const list = fitCapabilityList("Tools: ", nativeCapabilities(tools), MAX_SUMMARY_CHARS);
      summary = lead && lead.length + list.length + 1 <= MAX_SUMMARY_CHARS ? `${lead} ${list}` : list;
    } else {
      const sentences = [];
      for (const tool of tools) {
        const sentence = firstSentence(tool.description);
        if (sentence && !sentences.includes(sentence)) sentences.push(sentence);
      }
      summary = clipWords(sentences.join(" ") || `Tools: ${tools.map((t) => t.name).join(", ")}`, MAX_SUMMARY_CHARS);
    }
    extensions.push({
      key,
      name,
      version: null,
      group: null,
      native: true,
      guide: "",
      description: "",
      keywords: [],
      examples: [],
      summary,
      tools,
      toolCount: tools.length,
      readCount,
      writeCount: tools.length - readCount,
    });
  }
  extensions.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.key.localeCompare(b.key));
  return extensions;
}

// ---- provider-safe schemas --------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value, visiting, depth) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return undefined;
  if (visiting.has(value) || depth > MAX_SCHEMA_DEPTH) return {};
  visiting.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const next = cloneJson(item, visiting, depth + 1);
        return next === undefined ? null : next;
      });
    }
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      const next = cloneJson(child, visiting, depth + 1);
      if (next !== undefined) out[key] = next;
    }
    return out;
  } finally {
    visiting.delete(value);
  }
}

function resolvesLocally(root, ref) {
  const match = /^#\/(\$defs|definitions)\/([^/]+)$/.exec(ref);
  if (!match) return false;
  const bucket = root[match[1]];
  const name = match[2].replace(/~1/g, "/").replace(/~0/g, "~");
  return isPlainObject(bucket) && Object.prototype.hasOwnProperty.call(bucket, name);
}

// Keywords whose value is data, not a schema: never look inside them for $ref.
const LITERAL_SCHEMA_KEYS = new Set(["default", "const", "enum", "examples"]);
// Keywords whose value maps names to schemas: the names are data, the values are schemas.
const SCHEMA_MAP_KEYS = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);

function stripDanglingRefs(node, root, depth = 0) {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) stripDanglingRefs(item, root, depth + 1);
    return;
  }
  if (!isPlainObject(node)) return;
  if (Object.prototype.hasOwnProperty.call(node, "$ref")
    && (typeof node.$ref !== "string" || !resolvesLocally(root, node.$ref))) {
    delete node.$ref;
  }
  for (const [key, child] of Object.entries(node)) {
    if (LITERAL_SCHEMA_KEYS.has(key)) continue;
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject(child)) {
      for (const schema of Object.values(child)) stripDanglingRefs(schema, root, depth + 2);
      continue;
    }
    stripDanglingRefs(child, root, depth + 1);
  }
}

function compactDescriptions(node, maxChars, { keepTop, depth = 0 }) {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) compactDescriptions(item, maxChars, { keepTop, depth: depth + 1 });
    return;
  }
  if (!isPlainObject(node)) return;
  if (typeof node.description === "string" && !(keepTop && depth === 0)) {
    if (maxChars <= 0) delete node.description;
    else node.description = clipWords(node.description, maxChars);
  }
  for (const [key, child] of Object.entries(node)) {
    if (LITERAL_SCHEMA_KEYS.has(key) || key === "required") continue;
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject(child)) {
      for (const schema of Object.values(child)) compactDescriptions(schema, maxChars, { keepTop, depth: depth + 2 });
      continue;
    }
    compactDescriptions(child, maxChars, { keepTop, depth: depth + 1 });
  }
}

function enumValueType(values) {
  const types = new Set(values.map((value) => (
    value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value
  )));
  if (types.size !== 1) return null;
  const [type] = types;
  return ["string", "integer", "number", "boolean", "null"].includes(type) ? type : null;
}

/**
 * Replaces large enums with their type (and, when `hint` is set, a short "one of" note).
 * Tool Hub still validates against the full enum; only the copy sent to the provider shrinks.
 */
function trimEnums(node, { all, hint }, depth = 0) {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) trimEnums(item, { all, hint }, depth + 1);
    return;
  }
  if (!isPlainObject(node)) return;
  if (Array.isArray(node.enum)) {
    const size = JSON.stringify(node.enum).length;
    if (all || node.enum.length > MAX_PROVIDER_ENUM_VALUES || size > MAX_PROVIDER_ENUM_CHARS) {
      const values = node.enum;
      delete node.enum;
      if (node.type === undefined) {
        const type = enumValueType(values);
        if (type) node.type = type;
      }
      if (hint) {
        const sample = values.filter((value) => typeof value === "string").slice(0, 6);
        node.description = clipWords(sample.length ? `One of: ${sample.join(", ")}, …` : "", 80);
        if (!node.description) delete node.description;
      } else {
        delete node.description;
      }
    }
  }
  for (const [key, child] of Object.entries(node)) {
    if (LITERAL_SCHEMA_KEYS.has(key) || key === "required") continue;
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject(child)) {
      for (const schema of Object.values(child)) trimEnums(schema, { all, hint }, depth + 2);
      continue;
    }
    trimEnums(child, { all, hint }, depth + 1);
  }
}

function shallowType(prop) {
  if (typeof prop?.type === "string") return prop.type;
  if (Array.isArray(prop?.type) && prop.type.length > 0 && prop.type.every((type) => typeof type === "string")) {
    return [...prop.type];
  }
  return "object";
}

const fits = (schema, maxChars) => JSON.stringify(schema).length <= maxChars;

/**
 * A copy of a tool's input schema that chat providers accept: plain JSON, a top-level
 * object with properties, no top-level oneOf/anyOf/allOf, no $ref that points nowhere,
 * and never more than `maxChars` (4000) characters once serialized. Descriptions are
 * shortened first, then large enums dropped, then nested schemas collapsed to their type,
 * then optional properties left out.
 */
export function sanitizeSchemaForProvider(parameters, { maxChars = MAX_PROVIDER_SCHEMA_CHARS } = {}) {
  let schema = cloneJson(parameters ?? {}, new Set(), 0);
  if (!isPlainObject(schema)) schema = {};
  delete schema.oneOf;
  delete schema.anyOf;
  delete schema.allOf;
  if (schema.type !== "object") schema.type = "object";
  if (!isPlainObject(schema.properties)) schema.properties = {};
  if (schema.required !== undefined) {
    schema.required = Array.isArray(schema.required)
      ? schema.required.filter((key) => typeof key === "string")
      : [];
    if (schema.required.length === 0) delete schema.required;
  }
  stripDanglingRefs(schema, schema);
  if (fits(schema, maxChars)) return schema;
  for (const [limit, keepTop] of [[160, true], [80, true], [40, true], [0, true], [0, false]]) {
    compactDescriptions(schema, limit, { keepTop });
    if (fits(schema, maxChars)) return schema;
  }
  trimEnums(schema, { all: false, hint: true });
  if (fits(schema, maxChars)) return schema;
  trimEnums(schema, { all: false, hint: false });
  if (fits(schema, maxChars)) return schema;
  trimEnums(schema, { all: true, hint: false });
  if (fits(schema, maxChars)) return schema;

  // Collapse every property to its type; keep only what a provider needs at the top.
  const properties = {};
  for (const [key, prop] of Object.entries(schema.properties)) properties[key] = { type: shallowType(prop) };
  const collapsed = { type: "object", properties };
  if (Array.isArray(schema.required)) {
    const required = schema.required.filter((key) => Object.prototype.hasOwnProperty.call(properties, key));
    if (required.length > 0) collapsed.required = required;
  }
  if (typeof schema.additionalProperties === "boolean") collapsed.additionalProperties = schema.additionalProperties;
  if (fits(collapsed, maxChars)) return collapsed;

  // Leave out optional properties from the end, then required ones, until it fits.
  const required = new Set(collapsed.required ?? []);
  const keys = Object.keys(properties);
  const dropOrder = [...keys.filter((key) => !required.has(key)).reverse(), ...keys.filter((key) => required.has(key)).reverse()];
  for (const key of dropOrder) {
    if (fits(collapsed, maxChars)) break;
    delete properties[key];
    if (required.has(key)) {
      required.delete(key);
      if (required.size > 0) collapsed.required = [...required];
      else delete collapsed.required;
    }
  }
  if (!fits(collapsed, maxChars)) return { type: "object", properties: {} };
  return collapsed;
}

function cloneSchema(parameters) {
  try {
    return sanitizeSchemaForProvider(parameters);
  } catch {
    return { type: "object", properties: {} };
  }
}

/** A full plain-JSON copy of a tool's schema, for Tool Hub's own validation and search. */
function cloneValidationSchema(parameters) {
  try {
    const schema = cloneJson(parameters ?? {}, new Set(), 0);
    return isPlainObject(schema) ? schema : { type: "object", properties: {} };
  } catch {
    return { type: "object", properties: {} };
  }
}

// ---- search index ----------------------------------------------------------------

const TOOL_FIELD_WEIGHTS = { name: 3, keywords: 2.5, enums: 2, description: 1, params: 0.8 };
const EXT_FIELD_WEIGHTS = { keywords: 2.5, name: 2.2, description: 0.55 };

function addPostings(postings, frequency, key, tokens, weight) {
  for (const token of tokens) {
    let row = postings.get(token);
    if (!row) {
      row = new Map();
      postings.set(token, row);
    }
    const previous = row.get(key);
    if (previous === undefined) frequency.set(token, (frequency.get(token) ?? 0) + 1);
    if (previous === undefined || weight > previous) row.set(key, weight);
  }
}

function extensionKeySegments(ext) {
  const raw = ext.native ? lastPathSegment(ext.key.slice(NATIVE_KEY_PREFIX.length)) : ext.key;
  return splitIdentifiers(raw);
}

function safeEnumStrings(schema) {
  try {
    return extractSchemaEnumStrings(schema);
  } catch {
    return [];
  }
}

function collectShortTokens(extensions, tools) {
  const allow = new Set();
  const add = (text) => {
    for (const word of rawWords(splitIdentifiers(text))) {
      if (word.length === 2 && !SHORT_STOP_WORDS.has(word)) allow.add(word);
    }
  };
  for (const ext of extensions) {
    add(extensionKeySegments(ext));
    add(ext.name);
    for (const keyword of ext.keywords ?? []) add(keyword);
  }
  for (const tool of tools) {
    add(tool.name);
    for (const keyword of tool.keywords ?? []) add(keyword);
  }
  return allow;
}

function buildSearchIndex(extensions, tools) {
  const allTwo = { shortAllow: { has: () => true } };
  const idTokens = (text) => tokenize(text, { ...allTwo, identifiers: true });
  const textTokens = (text) => tokenize(text, allTwo);
  const shortAllow = collectShortTokens(extensions, tools);

  const extIndex = new Map(extensions.map((ext, i) => [ext.key, i]));
  const extPostings = new Map();
  const extFrequency = new Map();
  extensions.forEach((ext, i) => {
    addPostings(extPostings, extFrequency, i, textTokens([...(ext.keywords ?? []), ...(ext.examples ?? [])].join(" ")), EXT_FIELD_WEIGHTS.keywords);
    addPostings(extPostings, extFrequency, i, idTokens(`${ext.name} ${extensionKeySegments(ext)}`), EXT_FIELD_WEIGHTS.name);
    addPostings(extPostings, extFrequency, i, textTokens(`${ext.description ?? ""} ${ext.summary ?? ""} ${ext.guide ?? ""}`), EXT_FIELD_WEIGHTS.description);
  });

  const toolPostings = new Map();
  const toolFrequency = new Map();
  const docs = tools.map((tool, i) => {
    addPostings(toolPostings, toolFrequency, i, idTokens(`${tool.name} ${tool.chatName}`), TOOL_FIELD_WEIGHTS.name);
    addPostings(toolPostings, toolFrequency, i, textTokens([...(tool.keywords ?? []), ...(tool.examples ?? [])].join(" ")), TOOL_FIELD_WEIGHTS.keywords);
    const schema = tool.validationParameters ?? tool.parameters;
    addPostings(toolPostings, toolFrequency, i, textTokens(safeEnumStrings(schema).join(" ")), TOOL_FIELD_WEIGHTS.enums);
    addPostings(toolPostings, toolFrequency, i, textTokens(tool.description), TOOL_FIELD_WEIGHTS.description);
    const paramKeys = Object.keys(isPlainObject(schema?.properties) ? schema.properties : {});
    // A tool with a huge schema should not win on parameter names alone.
    const paramScale = Math.min(1, 12 / Math.max(12, paramKeys.length));
    addPostings(toolPostings, toolFrequency, i, idTokens(paramKeys.join(" ")), TOOL_FIELD_WEIGHTS.params * paramScale);
    return { tool, ext: extIndex.get(tool.extensionKey) ?? -1 };
  });

  const toolTotal = Math.max(1, docs.length);
  const extTotal = Math.max(1, extensions.length);
  const toolMax = Math.log(1 + toolTotal);
  const extMax = Math.log(1 + extTotal);
  const toolIdf = (token) => Math.log(1 + toolTotal / (toolFrequency.get(token) ?? toolTotal)) / toolMax;
  const extIdf = (token) => Math.log(1 + extTotal / (extFrequency.get(token) ?? extTotal)) / extMax;
  const docsByExt = new Map();
  docs.forEach((doc, i) => {
    if (!docsByExt.has(doc.ext)) docsByExt.set(doc.ext, []);
    docsByExt.get(doc.ext).push(i);
  });
  return { docs, toolPostings, extPostings, toolIdf, extIdf, docsByExt, shortAllow };
}

/** Stemmed tokens of a person's message, using the catalog's own short-token list. */
export function queryTokens(catalog, text) {
  const all = tokenize(text, { shortAllow: catalog?.searchIndex?.shortAllow ?? null });
  if (all.length <= MAX_QUERY_TOKENS) return all;
  return [...all.slice(0, MAX_QUERY_HEAD_TOKENS), ...all.slice(-MAX_QUERY_TAIL_TOKENS)];
}

function scoreDocs(index, tokens, { genericFull = false, docFilter = null, promote = null } = {}) {
  const totals = new Map();
  const present = new Set(tokens);
  for (const token of tokens) {
    // `generic` lowers a term's weight; `specific` says whether it can make a tool count as
    // clearly matched. A promoted verb weighs fully but still cannot pick an extension alone.
    const terms = [{
      token,
      weight: 1,
      generic: GENERIC_TOKENS.has(token) && !promote?.has(token),
      specific: !GENERIC_TOKENS.has(token),
    }];
    for (const alias of aliasesFor(token)) {
      if (present.has(alias.token)) continue;
      const generic = alias.generic || GENERIC_TOKENS.has(alias.token);
      terms.push({
        token: alias.token,
        weight: alias.weight,
        generic: generic && !promote?.has(alias.token),
        specific: !generic,
      });
    }
    const best = new Map();
    const consider = (docIndex, level, value, specific) => {
      if (docFilter && !docFilter(index.docs[docIndex])) return;
      let row = best.get(docIndex);
      if (!row) {
        row = { tool: 0, toolSpecific: false, ext: 0, extSpecific: false };
        best.set(docIndex, row);
      }
      if (value > row[level]) {
        row[level] = value;
        row[`${level}Specific`] = specific;
      }
    };
    for (const term of terms) {
      const factor = term.weight * (term.generic && !genericFull ? GENERIC_TOKEN_WEIGHT : 1);
      const { specific } = term;
      const toolRow = index.toolPostings.get(term.token);
      if (toolRow) {
        const idf = index.toolIdf(term.token);
        for (const [docIndex, weight] of toolRow) consider(docIndex, "tool", idf * weight * factor, specific);
      }
      const extRow = index.extPostings.get(term.token);
      if (extRow) {
        const idf = index.extIdf(term.token);
        for (const [extIdx, weight] of extRow) {
          for (const docIndex of index.docsByExt.get(extIdx) ?? []) consider(docIndex, "ext", idf * weight * factor, specific);
        }
      }
    }
    for (const [docIndex, row] of best) {
      const high = Math.max(row.tool, row.ext);
      const low = Math.min(row.tool, row.ext);
      const highSpecific = row.tool >= row.ext ? row.toolSpecific : row.extSpecific;
      let total = totals.get(docIndex);
      if (!total) {
        total = { score: 0, specific: false, toolSpecific: false, specificScore: 0 };
        totals.set(docIndex, total);
      }
      total.score += high + SECONDARY_LEVEL_SHARE * low;
      // Generic words plus one weak description hit never make a clear match.
      if (highSpecific) {
        total.specificScore += high;
        if (total.specificScore >= MIN_SPECIFIC_SCORE) total.specific = true;
      }
      if (row.tool > 0 && row.toolSpecific) total.toolSpecific = true;
    }
  }
  const ranked = [];
  for (const [docIndex, total] of totals) {
    if (total.score <= 0) continue;
    ranked.push({ tool: index.docs[docIndex].tool, score: total.score, specific: total.specific, toolSpecific: total.toolSpecific });
  }
  ranked.sort((a, b) => b.score - a.score || a.tool.order - b.tool.order);
  return ranked;
}

/** Scores every enabled catalog tool against free text. Highest first; zero scores dropped. */
export function rankTools(catalog, text, { includeDisabled = false } = {}) {
  const tokens = queryTokens(catalog, text);
  if (tokens.length === 0 || !catalog?.searchIndex) return [];
  return scoreDocs(catalog.searchIndex, tokens, {
    docFilter: includeDisabled ? null : (doc) => !doc.tool.disabled,
  });
}

// ---- catalog ---------------------------------------------------------------------

function assignChatNames(tools, reservedNames) {
  const used = new Set(reservedNames);
  for (const tool of tools) {
    const base = sanitizeNamePart(tool.name).slice(0, 64);
    let candidate = base;
    if (!CHAT_TOOL_NAME_RE.test(candidate) || used.has(candidate)) {
      const prefix = sanitizeNamePart(
        tool.native ? lastPathSegment(tool.extensionKey.slice(NATIVE_KEY_PREFIX.length)) : tool.extensionKey,
      ) || "ext";
      candidate = `${prefix}__${base || "tool"}`.slice(0, 64);
    }
    let unique = candidate;
    for (let n = 2; used.has(unique) || !CHAT_TOOL_NAME_RE.test(unique); n += 1) {
      const suffix = `_${n}`;
      unique = `${candidate.slice(0, 64 - suffix.length)}${suffix}`;
      if (n > 999) break;
    }
    used.add(unique);
    tool.chatName = unique;
  }
}

function normalizeNativeId(text) {
  return String(text ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

function nativeIds(ext) {
  const fullId = normalizeNativeId(ext.key.startsWith(NATIVE_KEY_PREFIX) ? ext.key.slice(NATIVE_KEY_PREFIX.length) : ext.key);
  return { fullId, lastSegment: normalizeNativeId(lastPathSegment(fullId)) };
}

/**
 * The registry entry that describes a native extension: an exact id match, or else a match
 * on the last path segment when exactly one native extension has that segment. Only an
 * exact match may rename the extension.
 */
function findNativeMeta(nativeMeta, ext, natives) {
  if (!ext?.native || !Array.isArray(nativeMeta) || nativeMeta.length === 0) return null;
  const { fullId, lastSegment } = nativeIds(ext);
  const exact = nativeMeta.find((meta) => normalizeNativeId(meta?.nativeExtension) === fullId);
  if (exact) return { meta: exact, exact: true };
  const sharing = natives.filter((other) => other?.native && nativeIds(other).lastSegment === lastSegment).length;
  if (sharing !== 1) return null;
  const bySegment = nativeMeta.find((meta) => normalizeNativeId(meta?.nativeExtension) === lastSegment);
  return bySegment ? { meta: bySegment, exact: false } : null;
}

function stringList(raw) {
  return Array.isArray(raw) ? raw.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim()) : [];
}

function mergeNativeMeta(ext, match) {
  if (!match) return ext;
  const { meta, exact } = match;
  const name = exact && typeof meta.name === "string" && meta.name.trim() && meta.name !== meta.key ? meta.name.trim() : ext.name;
  return {
    ...ext,
    name,
    description: meta.description || ext.description || "",
    guide: meta.guide || ext.guide || "",
    keywords: [...new Set([...stringList(ext.keywords), ...stringList(meta.keywords)])],
    examples: [...new Set([...stringList(ext.examples), ...stringList(meta.examples)])],
  };
}

function makeEntry(tool, record, order, disabled) {
  return {
    id: tool.id,
    name: tool.name,
    chatName: "",
    native: record.native,
    extensionKey: record.key,
    extensionName: record.name,
    description: tool.description || "",
    shortDescription: tool.shortDescription || truncateText(tool.description || "", MAX_SHORT_DESCRIPTION_CHARS),
    readOnly: tool.readOnly === true,
    destructive: tool.destructive === true || tool.confirm === "always" || isDestructiveToolName(tool.name),
    declaredDestructive: tool.destructive === true,
    confirm: tool.confirm ?? null,
    keywords: stringList(tool.keywords),
    examples: stringList(tool.examples),
    parameters: cloneSchema(tool.parameters),
    validationParameters: cloneValidationSchema(tool.parameters),
    disabled,
    order,
  };
}

/**
 * Builds what the chat may see: one entry per callable tool of every switched-on
 * extension. Writing tools whose switch is off are kept as metadata on
 * `disabledTools` so the chat can name the setting; they are never callable.
 */
export function buildChatCatalog({
  registryExtensions = [],
  nativeExtensions = [],
  nativeMeta = [],
  extensionAPI,
  reservedNames = [],
} = {}) {
  const extensions = [];
  const tools = [];
  const disabledTools = [];
  const everyTool = [];
  const nativeList = (Array.isArray(nativeExtensions) ? nativeExtensions : []).filter(Boolean);
  const natives = nativeList.map((ext) => mergeNativeMeta(ext, findNativeMeta(nativeMeta, ext, nativeList)));
  for (const ext of [...(Array.isArray(registryExtensions) ? registryExtensions : []), ...natives]) {
    if (!ext || !Array.isArray(ext.tools)) continue;
    if (!isExtensionEnabled(extensionAPI, ext.key)) continue;
    const writeEnabled = isExtensionWriteEnabled(extensionAPI, ext.key);
    const visible = ext.tools.filter((tool) => tool.readOnly || writeEnabled);
    const disabled = ext.tools.filter((tool) => !tool.readOnly && !writeEnabled);
    if (visible.length === 0 && disabled.length === 0) continue;
    const record = {
      key: ext.key,
      name: ext.name,
      native: ext.native === true,
      summary: ext.summary || "",
      description: truncateText(typeof ext.description === "string" ? ext.description : "", MAX_DESCRIPTION_CHARS),
      guide: truncateText(typeof ext.guide === "string" ? ext.guide : "", MAX_GUIDE_CHARS),
      keywords: stringList(ext.keywords),
      examples: stringList(ext.examples),
      writeEnabled,
      hiddenWriteCount: disabled.length,
      tools: [],
      disabledTools: [],
    };
    for (const tool of ext.tools) {
      const isDisabled = !tool.readOnly && !writeEnabled;
      const entry = makeEntry(tool, record, everyTool.length, isDisabled);
      everyTool.push(entry);
      if (isDisabled) {
        record.disabledTools.push(entry);
        disabledTools.push(entry);
      } else {
        record.tools.push(entry);
        tools.push(entry);
      }
    }
    extensions.push(record);
  }

  const reserved = [FIND_TOOL_NAME, RUN_TOOL_NAME, ...ROAM_CHAT_TOOL_NAMES, ...reservedNames];
  const reservedSet = new Set(reserved);
  assignChatNames(everyTool, reserved);

  const byName = new Map(tools.map((tool) => [tool.chatName, tool]));
  // A tool whose plain name is one of Roam's own (get_page) is reachable only by its chat
  // name (ext__get_page) or id (ext/get_page), never by the bare name.
  const aliases = new Map();
  for (const tool of tools) {
    if (!reservedSet.has(tool.id)) aliases.set(tool.id, tool);
    if (!reservedSet.has(tool.name) && !aliases.has(tool.name)) aliases.set(tool.name, tool);
  }
  const disabledByName = new Map();
  for (const tool of disabledTools) {
    disabledByName.set(tool.chatName, tool);
    if (!reservedSet.has(tool.id)) disabledByName.set(tool.id, tool);
    if (!reservedSet.has(tool.name) && !disabledByName.has(tool.name)) disabledByName.set(tool.name, tool);
  }
  const signature = JSON.stringify(extensions.map((ext) => [
    ext.key,
    ext.name,
    ext.summary,
    ext.description,
    ext.guide,
    ext.keywords,
    ext.examples,
    ext.hiddenWriteCount,
    ext.tools.map((tool) => [
      tool.chatName, tool.id, tool.readOnly, tool.destructive, tool.confirm, tool.description, tool.keywords, tool.examples,
      tool.parameters, tool.validationParameters,
    ]),
    ext.writeEnabled,
    ext.disabledTools.map((tool) => [tool.chatName, tool.id, tool.destructive, tool.confirm]),
  ]));

  return {
    extensions,
    tools,
    disabledTools,
    byName,
    aliases,
    disabledByName,
    signature,
    searchIndex: buildSearchIndex(extensions, everyTool),
  };
}

export function emptyChatCatalog() {
  return buildChatCatalog({});
}

/** The Settings switch that turns an extension's writing tools on, as Roam labels it. */
export function writeSettingName(extensionName) {
  return `${extensionName} — allow writing tools`;
}

/** Finds a switched-off writing tool by chat name, tool id or plain name. */
export function findDisabledTool(catalog, name) {
  const clean = String(name ?? "").trim().replace(/\*$/, "");
  return catalog?.disabledByName?.get(clean) ?? null;
}

// ---- prompt section ----------------------------------------------------------------

function indexToolNames(tools, limit) {
  const shown = tools.slice(0, limit).map((tool) => (tool.readOnly ? tool.chatName : `${tool.chatName}*`));
  const more = tools.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
}

function renderExtensionBlock(ext, { access, perExtension, compact }) {
  const tools = ext.tools.filter((tool) => isToolAllowed(tool, access));
  const lines = [];
  const about = clipWords(ext.description || ext.summary || "", compact ? 140 : MAX_INDEX_SUMMARY_CHARS);
  lines.push(`- ${ext.name}${about ? `: ${about}` : ""}`);
  if (!compact && ext.keywords.length > 0) {
    lines.push(`  Use for: ${ext.keywords.slice(0, MAX_INDEX_KEYWORDS).join(", ")}`);
  }
  const notes = [];
  if (access === "read") {
    const hidden = ext.tools.filter((tool) => !tool.readOnly).length + ext.hiddenWriteCount;
    if (hidden > 0) notes.push(`(read-only chat: ${hidden} write tool${hidden === 1 ? " requires" : "s require"} an edit chat)`);
  } else if (ext.hiddenWriteCount > 0) {
    const sample = ext.disabledTools.slice(0, compact ? 2 : 5).map((tool) => tool.chatName).join(", ");
    notes.push(
      `(${ext.hiddenWriteCount} write tool${ext.hiddenWriteCount === 1 ? "" : "s"} switched off, e.g. ${sample} — ask the user to enable "${writeSettingName(ext.name)}" in Roam Settings → Tool Hub)`,
    );
  }
  const toolText = tools.length > 0 ? indexToolNames(tools, perExtension) : "none callable";
  lines.push(`  Tools: ${toolText}${notes.length ? ` ${notes.join(" ")}` : ""}`);
  if (!compact && ext.guide) {
    const lead = clipWords(firstSentence(ext.guide), 200);
    if (lead) lines.push(`  How it works: ${lead}`);
  }
  return lines.join("\n");
}

const joinedLength = (parts) => parts.reduce((sum, part) => sum + part.length, 0) + Math.max(0, parts.length - 1);

function moreExtensionsLine(count) {
  return `- ...and ${count} more extension${count === 1 ? "" : "s"} (call ${FIND_TOOL_NAME} with load: false to list all).`;
}

/**
 * Extension blocks that fit `budget` characters (newlines between blocks included): full
 * blocks, then compact ones with fewer tool names, then as many compact blocks as fit and
 * one line counting the rest.
 */
function fitExtensionBlocks(extensions, access, budget) {
  const total = extensions.reduce((sum, ext) => sum + ext.tools.filter((tool) => isToolAllowed(tool, access)).length, 0);
  let perExtension = total > MAX_INDEX_NAMES_TOTAL
    ? Math.max(6, Math.floor(MAX_INDEX_NAMES_TOTAL / extensions.length))
    : MAX_INDEX_NAMES_PER_EXTENSION;
  const render = (compact) => extensions.map((ext) => renderExtensionBlock(ext, { access, perExtension, compact }));
  let blocks = render(false);
  if (joinedLength(blocks) <= budget) return blocks;
  blocks = render(true);
  while (joinedLength(blocks) > budget && perExtension > 4) {
    perExtension = Math.max(4, Math.floor(perExtension * 0.7));
    blocks = render(true);
  }
  if (joinedLength(blocks) <= budget) return blocks;
  const kept = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const rest = blocks.length - kept.length - 1;
    const tail = rest > 0 ? [moreExtensionsLine(rest)] : [];
    if (joinedLength([...kept, blocks[i], ...tail]) > budget) break;
    kept.push(blocks[i]);
  }
  return kept.length < blocks.length ? [...kept, moreExtensionsLine(blocks.length - kept.length)] : kept;
}

/** Full guides of the extensions in use, cut at word boundaries to fit `budget` characters. */
function fitGuides(guides, budget) {
  const title = "Notes from the extensions whose tools you have loaded:";
  // A blank line and the title come first.
  const room = budget - title.length - 2;
  if (guides.length === 0 || room < 60) return [];
  const shown = guides.slice(0, MAX_ACTIVE_GUIDES);
  const perGuide = Math.floor(room / shown.length) - 1;
  if (perGuide < 40) return [];
  return ["", title, ...shown.map((guide) => clipWords(`- ${guide}`, perGuide))];
}

/**
 * The always-on prompt section: which extensions exist and what their tools are called.
 * Everything up to the rules depends only on the catalog and the chat's access, so it stays
 * byte-identical from turn to turn (prompt caching). Guides of loaded extensions and the
 * turn hint come last. The whole section stays within `maxChars` (4800).
 */
export function renderIndexSection(catalog, {
  access = "edit",
  loadedNames = [],
  activeExtensions = [],
  turnHint = "",
  maxChars = MAX_INDEX_SECTION_CHARS,
} = {}) {
  const extensions = (catalog?.extensions ?? []).filter((ext) => (
    ext.tools.some((tool) => isToolAllowed(tool, access)) || ext.disabledTools.length > 0 || ext.tools.length > 0
  ));
  if (extensions.length === 0) return undefined;

  const header = [
    "Extension tools. The person installed these Roam extensions and switched their tools on for you. They are supplied Roam tools, part of your normal toolset here, not outside apps or plugins.",
    "",
  ];
  const rules = [
    "",
    "A name marked * changes the graph.",
    "When a request touches something one of these extensions manages, use its tools; do not write its block format by hand and do not tell the person to do it in the extension's own interface.",
    `A tool that is already in your tool list can be called directly. To use any other, first call ${FIND_TOOL_NAME} with its names from the lists above, or with a few words describing the task; the tools are then added to your tool list for your next step. If you need one in this same step, call ${RUN_TOOL_NAME} with {"name", "args"} instead; prefer direct calls when the tool is already in your list.`,
    "Tools are put in your list by matching words in the person's message, so a tool being there does not mean it is wanted. Use one only when the request is really about what that extension manages.",
    "When a needed tool is switched off, tell the person the exact Tool Hub setting to turn on instead of saying it cannot be done.",
    "When no extension tool covers the request, say so plainly and use normal Roam blocks.",
    "On a follow-up (\"make it wider\", \"sort it too\"), keep using the extension you just used.",
    "Undo a change only when a tool offers it; otherwise explain what changed.",
  ];
  if (access === "read") rules.push("This chat is read-only, so only tools that read are listed.");

  // Static part: its size never depends on what is loaded this turn.
  const fixed = joinedLength([...header, ...rules]) + 1;
  const blocks = fitExtensionBlocks(extensions, access, maxChars - fixed - INDEX_DYNAMIC_RESERVE);
  const staticText = [...header, ...blocks, ...rules].join("\n");

  // Dynamic part: the turn hint is kept whole (clipped only if it alone would break the cap);
  // guides share what is left, up to MAX_INDEX_GUIDES_CHARS.
  let hint = String(turnHint ?? "").trim();
  const hintRoom = maxChars - staticText.length - 2 - "For this message: ".length;
  if (hint && hint.length > hintRoom) hint = clipWords(hint, Math.max(0, hintRoom));
  const hintLines = hint ? ["", `For this message: ${hint}`] : [];
  const hintLength = hintLines.length ? joinedLength(hintLines) + 1 : 0;

  const loaded = new Set(loadedNames);
  const active = new Set(activeExtensions);
  const guides = extensions
    .filter((ext) => ext.guide && (active.has(ext.key) || ext.tools.some((tool) => loaded.has(tool.chatName))))
    .map((ext) => `${ext.name}: ${ext.guide}`);
  const guideBudget = Math.min(MAX_INDEX_GUIDES_CHARS, maxChars - staticText.length - hintLength - 1);
  const guideLines = fitGuides(guides, guideBudget);

  return [staticText, ...guideLines, ...hintLines].join("\n");
}

// ---- preload ---------------------------------------------------------------------------

function extensionMatches(tool, filter) {
  const needle = String(filter ?? "").trim().toLowerCase();
  if (!needle) return true;
  return tool.extensionKey.toLowerCase().includes(needle) || tool.extensionName.toLowerCase().includes(needle);
}

function companionRank(tool) {
  const lower = tool.name.toLowerCase();
  if (lower.includes("template")) return 0;
  return Math.max(0, ...lower.split(/[^a-z0-9]+/).map((token) => COMPANION_NAME_TOKENS.get(token) ?? 0));
}

function intentRank(tool, intent) {
  if (intent === "write") return !tool.readOnly && !tool.destructive ? 0 : 1;
  if (intent === "read") {
    const rank = companionRank(tool);
    return tool.readOnly ? (rank === 2 ? 0 : rank === 1 ? 1 : 2) : 3;
  }
  return 0;
}

function adjustForIntent(rows, catalog, { readIntent, writeIntent, destructiveIntent = false }) {
  const hasReads = new Set(catalog.tools.filter((tool) => tool.readOnly).map((tool) => tool.extensionKey));
  return rows.map((row) => {
    let { score } = row;
    if (!row.tool.readOnly) {
      // A write tool only loses to a read tool from the same extension.
      if (readIntent && hasReads.has(row.tool.extensionKey)) score *= READ_INTENT_WRITE_FACTOR;
      else if (writeIntent && (!row.tool.destructive || destructiveIntent) && row.specific) score *= WRITE_INTENT_BOOST;
    }
    return { ...row, score };
  }).sort((a, b) => b.score - a.score || a.tool.order - b.tool.order);
}

function orderTies(rows, intent) {
  if (rows.length <= 2 || !intent) return rows;
  const best = rows[0].score;
  const tied = rows.filter((row) => row.score >= best * TIE_RATIO);
  if (tied.length <= 2) return rows;
  const rest = rows.slice(tied.length);
  tied.sort((a, b) => intentRank(a.tool, intent) - intentRank(b.tool, intent) || b.score - a.score || a.tool.order - b.tool.order);
  return [...tied, ...rest];
}

function addCompanions(catalog, picked, extensionKeys, skip, scoreByName, max) {
  const pickedNames = new Set(picked.map((tool) => tool.chatName));
  for (const extensionKey of extensionKeys) {
    if (picked.length >= max) break;
    // One locator (search/list/find) and one reader (get/read) per extension, unless one is
    // already in primary or already loaded in this conversation.
    const present = catalog.tools.filter((tool) => (
      tool.extensionKey === extensionKey && tool.readOnly && (pickedNames.has(tool.chatName) || skip.has(tool.chatName))
    ));
    const hasLocator = present.some((tool) => companionRank(tool) === 2);
    const hasReader = present.some((tool) => companionRank(tool) === 1);
    const candidates = catalog.tools
      .filter((tool) => (
        tool.extensionKey === extensionKey && tool.readOnly && !pickedNames.has(tool.chatName) && !skip.has(tool.chatName)
      ))
      .map((tool) => ({ tool, rank: companionRank(tool) }))
      .filter((row) => row.rank > 0);
    const byScore = (a, b) => (scoreByName.get(b.tool.chatName) ?? 0) - (scoreByName.get(a.tool.chatName) ?? 0) || a.tool.order - b.tool.order;
    const locator = hasLocator ? null : candidates.filter((row) => row.rank === 2).sort(byScore)[0];
    const reader = hasReader ? null : candidates.filter((row) => row.rank === 1 && row !== locator).sort(byScore)[0];
    for (const row of [locator, reader]) {
      if (!row || picked.length >= max) continue;
      picked.push(row.tool);
      pickedNames.add(row.tool.chatName);
    }
  }
  return picked;
}

// Asking about all or every one of something consents to loading a bulk tool such as
// bt_bulk_snooze (it still asks before it runs), never to a deleting one.
function eligibleForPreload(row, { access, destructiveIntent, bulkIntent = false, wantsTemplate }) {
  return isToolAllowed(row.tool, access)
    && (!row.tool.destructive || destructiveIntent || (bulkIntent && isBulkOnlyDestructive(row.tool)))
    && (!isTemplateTool(row.tool) || wantsTemplate);
}

function topMatchSummary(rows) {
  return rows.slice(0, 5).map((row) => ({
    name: row.tool.chatName,
    extension: row.tool.extensionName,
    score: Math.round(row.score * 100) / 100,
    ...(row.tool.disabled ? { disabled: true } : {}),
  }));
}

/**
 * Tools worth putting in front of the model before it asks, judged from the person's own
 * words, plus hints: a switched-off writing tool that matched, the top matches and the
 * mode used ("global", "follow-up" or "none").
 */
export function suggestToolsWithHints(catalog, text, {
  access = "edit",
  exclude = [],
  max = MAX_PRELOAD,
  activeExtensions = [],
} = {}) {
  const empty = { tools: [], disabledMatch: null, topMatches: [], tokens: [], mode: "none" };
  if (!catalog?.searchIndex) return empty;
  const tokens = queryTokens(catalog, text);
  if (tokens.length === 0) return empty;
  const skip = new Set(exclude);
  const readIntent = isReadIntent(text);
  const writeIntent = hasWriteIntent(text);
  const destructiveIntent = isDestructiveIntent(text);
  const intent = readIntent ? "read" : writeIntent ? "write" : null;
  const wantsTemplate = tokens.includes(stemToken("template"));
  const bulkIntent = isBulkIntent(text);
  const filters = { access, destructiveIntent, bulkIntent, wantsTemplate };

  // Asked to delete or clear something, the verb itself says which tool fits.
  const promote = destructiveIntent ? DESTRUCTIVE_INTENT_STEMS : null;
  const raw = scoreDocs(catalog.searchIndex, tokens, { promote });
  const rawScore = new Map(raw.map((row) => [row.tool, row.score]));
  const scored = adjustForIntent(raw, catalog, { readIntent, writeIntent, destructiveIntent });
  const ranked = scored.filter((row) => !row.tool.disabled && row.specific && eligibleForPreload(row, filters));
  // Whether an extension is relevant at all is decided on the words alone; intent only
  // reorders tools inside it. For a question, an extension that has read tools is judged
  // by those read tools.
  const relevance = new Map();
  const hasReads = readIntent ? new Set(catalog.tools.filter((tool) => tool.readOnly).map((tool) => tool.extensionKey)) : null;
  for (const row of ranked) {
    if (hasReads && !row.tool.readOnly && hasReads.has(row.tool.extensionKey)) continue;
    const value = rawScore.get(row.tool) ?? row.score;
    if (value > (relevance.get(row.tool.extensionKey) ?? 0)) relevance.set(row.tool.extensionKey, value);
  }
  const topRelevance = Math.max(0, ...relevance.values());
  const topMatches = topMatchSummary(scored);

  let disabledMatch = null;
  if (!readIntent && access !== "read") {
    const disabledRows = scored.filter((row) => row.tool.disabled && row.specific);
    const bestDisabled = disabledRows[0];
    const bestEnabled = ranked[0];
    const enabledClear = topRelevance >= PRELOAD_MIN_SCORE;
    // A switched-off writing tool counts when nothing enabled matched clearly, or when the
    // person asked for a change and the switched-off tool fits better than anything enabled.
    if (bestDisabled && bestDisabled.score >= PRELOAD_MIN_SCORE
      && (!enabledClear || (writeIntent && bestDisabled.score > bestEnabled.score))) {
      const ext = catalog.extensions.find((row) => row.key === bestDisabled.tool.extensionKey);
      const extensionName = ext?.name ?? bestDisabled.tool.extensionName;
      disabledMatch = {
        extensionKey: bestDisabled.tool.extensionKey,
        extensionName,
        tools: disabledRows
          .filter((row) => row.tool.extensionKey === bestDisabled.tool.extensionKey && row.score >= bestDisabled.score * PRELOAD_RELATIVE_SCORE)
          .slice(0, 3)
          .map((row) => row.tool.chatName),
        settingName: writeSettingName(extensionName),
      };
    }
  }

  if (disabledMatch) {
    // The person asked for something only a switched-off writing tool does. Loading other
    // tools would tempt the model to do something else; the prompt names the setting instead.
    return { tools: [], disabledMatch, topMatches, tokens, mode: "disabled" };
  }

  if (ranked.length > 0 && topRelevance >= PRELOAD_MIN_SCORE) {
    const groups = new Map();
    for (const row of ranked) {
      if (!groups.has(row.tool.extensionKey)) groups.set(row.tool.extensionKey, []);
      groups.get(row.tool.extensionKey).push(row);
    }
    const ordered = [...groups.entries()].sort((a, b) => (
      relevance.get(b[0]) - relevance.get(a[0]) || b[1][0].score - a[1][0].score
    ));
    const chosen = [ordered[0]];
    const second = ordered.slice(1).find(([key]) => (
      relevance.get(key) >= Math.max(PRELOAD_MIN_SCORE, topRelevance * SECOND_EXTENSION_RELATIVE)
    ));
    if (second) chosen.push(second);

    const primaryBudget = Math.max(1, max - 2);
    const primary = [];
    chosen.forEach(([, rows], i) => {
      const cutoff = rows[0].score * PRELOAD_RELATIVE_SCORE;
      const above = orderTies(rows.filter((row) => row.score >= cutoff), intent);
      const room = i === 0 && chosen.length > 1 ? Math.max(1, primaryBudget - 1) : primaryBudget - primary.length;
      for (const row of above.slice(0, Math.max(0, room))) primary.push(row.tool);
    });
    const scoreByName = new Map(scored.map((row) => [row.tool.chatName, row.score]));
    const picked = addCompanions(catalog, [...primary], chosen.map(([key]) => key), skip, scoreByName, max);
    return {
      tools: picked.filter((tool) => !skip.has(tool.chatName)),
      disabledMatch,
      topMatches,
      tokens,
      mode: "global",
    };
  }

  const active = new Set(Array.isArray(activeExtensions) ? activeExtensions : []);
  if (active.size > 0 && isFollowUpPrompt(text)) {
    const followRows = adjustForIntent(
      scoreDocs(catalog.searchIndex, tokens, {
        genericFull: true,
        promote,
        docFilter: (doc) => !doc.tool.disabled && active.has(doc.tool.extensionKey),
      }),
      catalog,
      { readIntent, writeIntent, destructiveIntent },
    ).filter((row) => eligibleForPreload(row, filters));
    const floor = PRELOAD_MIN_SCORE * FOLLOW_UP_FLOOR_FACTOR;
    if (followRows.length > 0 && followRows[0].score >= floor) {
      const cutoff = Math.max(floor, followRows[0].score * PRELOAD_RELATIVE_SCORE);
      const picks = orderTies(followRows.filter((row) => row.score >= cutoff), intent)
        .slice(0, Math.min(MAX_FOLLOW_UP_TOOLS, max))
        .map((row) => row.tool)
        .filter((tool) => !skip.has(tool.chatName));
      return { tools: picks, disabledMatch, topMatches: topMatchSummary(followRows), tokens, mode: "follow-up" };
    }
  }

  return { tools: [], disabledMatch, topMatches, tokens, mode: disabledMatch ? "disabled" : "none" };
}

/**
 * Tools worth putting in front of the model before it asks, judged from the person's own words.
 * Returns nothing unless at least one tool matches clearly.
 */
export function suggestTools(catalog, text, options = {}) {
  return suggestToolsWithHints(catalog, text, options).tools;
}

// ---- find_extension_tools ----------------------------------------------------------------

function safeSummary(schema) {
  try {
    return formatSchemaSummary(schema);
  } catch {
    return "(parameters unavailable)";
  }
}

function disabledRow(tool) {
  return {
    name: tool.chatName,
    extension: tool.extensionName,
    reason: `Writing tools are switched off for ${tool.extensionName}.`,
    enable_setting: `${writeSettingName(tool.extensionName)} (Roam Settings → Tool Hub)`,
  };
}

function directory(catalog, access) {
  return catalog.extensions.map((ext) => {
    const callable = ext.tools.filter((tool) => isToolAllowed(tool, access));
    return {
      key: ext.key,
      name: ext.name,
      summary: ext.summary,
      description: ext.description,
      guide: ext.guide,
      readCount: ext.tools.filter((tool) => tool.readOnly).length,
      writeCount: ext.tools.filter((tool) => !tool.readOnly).length,
      writeEnabled: ext.writeEnabled,
      disabledWriteCount: ext.hiddenWriteCount,
      tools: callable.length,
    };
  });
}

function rankWithinExtension(tools) {
  const rank = (tool) => {
    if (tool.readOnly) {
      const companion = companionRank(tool);
      return companion === 2 ? 0 : companion === 1 ? 1 : 2;
    }
    return tool.destructive ? 4 : 3;
  };
  return [...tools].sort((a, b) => rank(a) - rank(b) || a.order - b.order);
}

/**
 * The `find_extension_tools` tool body. Returns what the model reads (`payload`) and the
 * chat tool names to load (`load`).
 */
export function findExtensionTools(rawArgs, { catalog, access = "edit", guidesSent = new Set(), offered = null } = {}) {
  let args = rawArgs;
  try {
    args = coerceArgsToSchema(rawArgs ?? {}, FIND_TOOL_PARAMETERS).value;
  } catch {
    args = rawArgs;
  }
  if (!isPlainObject(args)) args = {};
  const rawNames = typeof args.names === "string" ? [args.names] : args.names;
  const requestedNames = Array.isArray(rawNames)
    ? rawNames.filter((name) => typeof name === "string" && name.trim()).map((name) => name.trim())
    : [];
  const query = typeof args?.query === "string" ? args.query.trim() : "";
  const extension = typeof args?.extension === "string" ? args.extension.trim() : "";
  const rawLimit = Number.isInteger(args?.limit) ? args.limit : DEFAULT_LOAD_LIMIT;
  const limit = Math.max(1, Math.min(MAX_LOAD_LIMIT, rawLimit));
  const offset = Number.isInteger(args?.offset) && args.offset > 0 ? args.offset : 0;
  const loadWanted = args?.load !== false;
  const includeGuide = args?.include_guide === true;
  const offeredSet = offered instanceof Set ? offered : Array.isArray(offered) ? new Set(offered) : null;

  if (!loadWanted && requestedNames.length === 0 && !query && !extension) {
    return {
      payload: {
        loaded: [],
        extensions: directory(catalog, access),
        note: `Directory only; nothing was loaded. Call ${FIND_TOOL_NAME} with names, a query or an extension to load tools.`,
      },
      load: [],
    };
  }

  const selected = [];
  const notLoaded = [];
  const disabled = [];
  let totalMatched = 0;
  let consideredCount = 0;

  const reportUnoffered = (tool) => {
    if (notLoaded.some((row) => row.name === tool.chatName)) return;
    notLoaded.push({ name: tool.chatName, reason: NOT_OFFERED_REASON, callable_via: RUN_TOOL_NAME, tool });
  };

  if (requestedNames.length > 0) {
    for (const rawName of requestedNames.slice(0, MAX_LOAD_LIMIT)) {
      const name = rawName.replace(/\*$/, "");
      const tool = catalog.byName.get(name) ?? catalog.aliases.get(name);
      if (!tool) {
        const off = findDisabledTool(catalog, name);
        if (off) {
          if (access === "read") {
            notLoaded.push({ name: off.chatName, reason: "This chat is read-only and that tool changes the graph." });
          } else if (!disabled.some((row) => row.name === off.chatName)) {
            disabled.push(disabledRow(off));
          }
        } else {
          notLoaded.push({ name: rawName, reason: "No such tool. Use a name from the extension tools list." });
        }
      } else if (!isToolAllowed(tool, access)) {
        notLoaded.push({ name: tool.chatName, reason: "This chat is read-only and that tool changes the graph." });
      } else if (!loadWanted || (offeredSet && !offeredSet.has(tool.chatName))) {
        if (loadWanted) reportUnoffered(tool);
        else if (!selected.includes(tool)) selected.push(tool);
      } else if (!selected.includes(tool)) {
        selected.push(tool);
      }
    }
    totalMatched = selected.length;
    consideredCount = selected.length;
  } else {
    let candidates;
    if (query) {
      const rows = rankTools(catalog, query, { includeDisabled: true });
      candidates = rows.filter((row) => !row.tool.disabled).map((row) => row.tool);
      if (access !== "read") {
        const top = rows[0]?.score ?? 0;
        for (const row of rows) {
          if (!row.tool.disabled || !extensionMatches(row.tool, extension)) continue;
          if (row.score < Math.max(PRELOAD_MIN_SCORE * 0.5, top * PRELOAD_RELATIVE_SCORE)) continue;
          if (disabled.length < 5) disabled.push(disabledRow(row.tool));
        }
      }
      if (candidates.length === 0) {
        const needle = query.toLowerCase();
        candidates = catalog.tools.filter((tool) => (
          `${tool.chatName} ${tool.extensionName} ${tool.description}`.toLowerCase().includes(needle)
        ));
      }
    } else {
      candidates = [...catalog.tools];
      if (extension) {
        candidates = rankWithinExtension(candidates);
        if (loadWanted) candidates = candidates.filter((tool) => !tool.destructive && !isTemplateTool(tool));
      }
    }
    candidates = candidates.filter((tool) => extensionMatches(tool, extension) && isToolAllowed(tool, access));
    totalMatched = candidates.length;
    const considered = candidates.slice(offset, offset + limit);
    consideredCount = Math.min(totalMatched, offset + considered.length);
    for (const tool of considered) {
      if (loadWanted && offeredSet && !offeredSet.has(tool.chatName)) reportUnoffered(tool);
      else selected.push(tool);
    }
  }

  const guides = {};
  const guideExtensions = new Set(selected.map((tool) => tool.extensionKey));
  for (const row of notLoaded) if (row.tool) guideExtensions.add(row.tool.extensionKey);
  if (extension) {
    for (const ext of catalog.extensions) {
      if (ext.key.toLowerCase().includes(extension.toLowerCase()) || ext.name.toLowerCase().includes(extension.toLowerCase())) {
        guideExtensions.add(ext.key);
      }
    }
  }
  for (const key of guideExtensions) {
    const ext = catalog.extensions.find((row) => row.key === key);
    if (!ext?.guide) continue;
    if (includeGuide || extension || !guidesSent.has(ext.key)) {
      guides[ext.name] = ext.guide;
      guidesSent.add(ext.key);
    }
  }

  const loadable = loadWanted ? selected : [];
  const payload = {
    loaded: loadable.map((tool) => tool.chatName),
    tools: selected.map((tool) => ({
      name: tool.chatName,
      extension: tool.extensionName,
      changes_graph: !tool.readOnly,
      description: tool.shortDescription,
      params: safeSummary(tool.validationParameters ?? tool.parameters),
    })),
  };
  if (Object.keys(guides).length > 0) payload.guides = guides;
  if (notLoaded.length > 0) {
    let schemas = 0;
    payload.not_loaded = notLoaded.map((row) => {
      if (!row.tool) return row;
      const out = {
        name: row.name,
        reason: row.reason,
        callable_via: row.callable_via,
        params: safeSummary(row.tool.validationParameters ?? row.tool.parameters),
      };
      if (schemas < MAX_NOT_LOADED_SCHEMAS) {
        out.parameters = row.tool.parameters;
        schemas += 1;
      }
      return out;
    });
  }
  if (disabled.length > 0) payload.disabled = disabled;
  if (totalMatched > consideredCount) {
    payload.more = `${totalMatched - consideredCount} more matched. Narrow the query, name an extension, pass exact names, or use offset ${consideredCount}.`;
  }
  const disabledNote = disabled.length > 0
    ? ` Some matching writing tools are switched off; tell the person to turn on ${[...new Set(disabled.map((row) => `"${writeSettingName(row.extension)}"`))].join(", ")} in Roam Settings → Tool Hub.`
    : "";
  if (!loadWanted) {
    payload.note = `Browsing only; nothing was loaded. Call again without load:false to load these tools.${disabledNote}`;
  } else if (selected.length > 0) {
    payload.note = `These tools are in your tool list from your next step, with their full parameters. Call them directly.${disabledNote}`;
  } else if (notLoaded.some((row) => row.callable_via)) {
    payload.note = `No tools were added to your list this turn. Call ${RUN_TOOL_NAME} with the name and args to run one of not_loaded now.${disabledNote}`;
  } else if (notLoaded.length > 0) {
    payload.note = `No tools were loaded in this turn. See not_loaded for details.${disabledNote}`;
  } else if (disabled.length > 0) {
    payload.note = `The matching tools are writing tools that are switched off.${disabledNote}`;
  } else {
    payload.note = `Nothing matched. Extensions available: ${catalog.extensions.map((ext) => ext.name).join(", ") || "none"}.`;
  }

  return { payload, load: loadable.map((tool) => tool.chatName) };
}

export const FIND_TOOL_DESCRIPTION =
  "Load tools from the person's installed Roam extensions into your tool list. Pass `names` (exact names from the extension tools list in your instructions) or `query` (a few words about the task), optionally `extension` to stay inside one extension. Pass load:false to browse extensions and tool summaries without loading. Returns each tool's description and parameters; loaded tools are callable from your next step.";

export const FIND_TOOL_PARAMETERS = Object.freeze({
  type: "object",
  properties: {
    names: {
      type: "array",
      items: { type: "string" },
      maxItems: MAX_LOAD_LIMIT,
      description: "Exact tool names to load.",
    },
    query: { type: "string", description: "A few words about the task, used when you do not know the names." },
    extension: { type: "string", description: "Limit the search to one extension, by name." },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: MAX_LOAD_LIMIT,
      description: `How many tools a search may load (default ${DEFAULT_LOAD_LIMIT}).`,
    },
    load: {
      type: "boolean",
      description: "When false, browse extensions and tool summaries without loading schemas into your tool list (default true).",
    },
    include_guide: {
      type: "boolean",
      description: "Include extension guides in the response even if shown earlier in this conversation.",
    },
    offset: {
      type: "integer",
      minimum: 0,
      description: "Skip the first N matching tools when paging through a large extension.",
    },
  },
  additionalProperties: false,
});

export const RUN_TOOL_DESCRIPTION =
  `Run one extension tool by name right now, even when it is not in your tool list yet. Pass \`name\` (a tool name from the extension tools list or from ${FIND_TOOL_NAME}) and \`args\` (that tool's arguments). Prefer calling a tool directly when it is already in your tool list. Writing tools still ask the person first.`;

export const RUN_TOOL_PARAMETERS = Object.freeze({
  type: "object",
  properties: {
    name: { type: "string", description: "The extension tool's name." },
    args: { type: "object", description: "The tool's arguments, as its parameters describe." },
  },
  required: ["name"],
  additionalProperties: false,
});
