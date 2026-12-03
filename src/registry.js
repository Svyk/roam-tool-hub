import {
  MAX_DESCRIPTION_CHARS,
  MAX_EXAMPLE_CHARS,
  MAX_EXAMPLES,
  MAX_GUIDE_CHARS,
  MAX_KEYWORD_CHARS,
  MAX_KEYWORDS,
  MAX_SUMMARY_CHARS,
  MAX_TOOL_DESCRIPTION_CHARS,
} from "./constants.js";

function collapseWhitespace(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

export function safeSlice(text, maxChars) {
  if (typeof text !== "string" || maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  let end = maxChars;
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * Collapses whitespace and cuts to `maxChars` with an ellipsis. Cuts at a word boundary
 * when one falls in the back half of the window; only a single long word is cut mid-word.
 */
export function truncateText(text, maxChars) {
  const clean = collapseWhitespace(text);
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 1) return safeSlice(clean, maxChars);
  const cut = safeSlice(clean, maxChars - 1);
  if (/\s/.test(clean[cut.length] ?? "")) return `${cut.trimEnd()}…`;
  const space = cut.lastIndexOf(" ");
  if (space >= Math.floor(cut.length / 2)) return `${cut.slice(0, space).replace(/[\s,;:]+$/, "")}…`;
  return `${cut}…`;
}

function firstSentence(text) {
  const clean = collapseWhitespace(text);
  if (!clean) return "";
  const match = clean.match(/^.+?[.!?](?=\s|$)/);
  return match ? match[0] : clean;
}

const KNOWN_TOOL_PREFIXES = [
  "bt_", "rg_", "ac_", "tbo_", "hq_", "at_", "px_", "t3_", "os_", "caret_", "strata_", "compass_",
];

const OVERVIEW_VERBS = new Set(["list", "search", "find", "get", "query", "overview", "browse"]);

function sharedNamePrefix(tools) {
  const first = /^([a-z0-9]+_)/i.exec(tools[0]?.name || "");
  if (!first) return "";
  const prefix = first[1].toLowerCase();
  return tools.every((tool) => tool.name.toLowerCase().startsWith(prefix)) ? prefix : "";
}

function toolCapabilityPhrase(name, sharedPrefix) {
  let base = name.toLowerCase();
  if (sharedPrefix && base.startsWith(sharedPrefix) && base.length > sharedPrefix.length) {
    base = base.slice(sharedPrefix.length);
  } else {
    const known = KNOWN_TOOL_PREFIXES.find((prefix) => base.startsWith(prefix) && base.length > prefix.length);
    if (known) base = base.slice(known.length);
  }
  return base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Groups phrases by their first word: "get projects", "get waiting for" -> "get projects/waiting for". */
function groupCapabilities(phrases) {
  const groups = new Map();
  for (const phrase of phrases) {
    if (!phrase) continue;
    const [verb, ...rest] = phrase.split(" ");
    if (!groups.has(verb)) groups.set(verb, []);
    const remainder = rest.join(" ");
    const bucket = groups.get(verb);
    if (remainder && !bucket.includes(remainder)) bucket.push(remainder);
  }
  return [...groups.entries()].map(([verb, rests]) => (rests.length ? `${verb} ${rests.join("/")}` : verb));
}

function fitList(prefix, items, maxChars) {
  let out = prefix;
  let used = 0;
  for (const item of items) {
    const next = used === 0 ? `${out}${item}` : `${out}, ${item}`;
    const reserve = used + 1 < items.length ? 2 : 0;
    if (next.length + reserve > maxChars) break;
    out = next;
    used += 1;
  }
  if (used === 0) return truncateText(`${prefix}${items.join(", ")}`, maxChars);
  return used < items.length ? `${out}, …` : out;
}

function deriveExtensionSummary(ext, tools) {
  if (typeof ext?.description === "string" && ext.description.trim()) {
    return truncateText(ext.description, MAX_SUMMARY_CHARS);
  }
  if (tools.length === 0) return "No callable tools.";
  if (tools.length === 1) {
    const desc = firstSentence(tools[0].description);
    return truncateText(desc || tools[0].name, MAX_SUMMARY_CHARS);
  }
  if (tools.length === 2) {
    const snippets = [];
    for (const tool of tools) {
      const sentence = firstSentence(tool.description);
      if (sentence && !snippets.includes(sentence)) snippets.push(sentence);
    }
    if (snippets.length === 0) {
      return truncateText(`Tools: ${tools.map((t) => t.name).join(", ")}`, MAX_SUMMARY_CHARS);
    }
    return truncateText(snippets.join(" "), MAX_SUMMARY_CHARS);
  }

  // Three or more tools: one short lead sentence plus the breadth of what the tools do.
  const prefix = sharedNamePrefix(tools);
  const phrases = tools.map((tool) => toolCapabilityPhrase(tool.name, prefix));
  const capabilities = groupCapabilities(phrases);
  const leadIndex = phrases.findIndex((phrase) => OVERVIEW_VERBS.has(phrase.split(" ")[0]));
  const leadTool = tools[leadIndex >= 0 ? leadIndex : 0];
  const lead = firstSentence(leadTool.description);
  const listOnly = `Tools: ${capabilities.join(", ")}`;
  if (lead && lead.length <= Math.floor(MAX_SUMMARY_CHARS / 2)) {
    const withLead = `${lead} ${listOnly}`;
    if (withLead.length <= MAX_SUMMARY_CHARS) return withLead;
  }
  // Breadth beats the lead sentence when both do not fit.
  return fitList("Tools: ", capabilities, MAX_SUMMARY_CHARS);
}

function normalizeStringList(raw, maxItems, maxChars) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (out.length >= maxItems) break;
    if (typeof item !== "string") continue;
    const clean = truncateText(item, maxChars);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function normalizeDescription(raw) {
  return typeof raw === "string" && raw.trim() ? truncateText(raw, MAX_DESCRIPTION_CHARS) : "";
}

function normalizeGuide(raw) {
  return typeof raw === "string" && raw.trim() ? truncateText(raw, MAX_GUIDE_CHARS) : "";
}

export function isToolReadOnly(rawTool) {
  return rawTool?.readOnly === true && rawTool?.isMutating !== true;
}

export function defaultRegistryGetter() {
  if (typeof globalThis.window !== "undefined" && globalThis.window.RoamExtensionTools) {
    return globalThis.window.RoamExtensionTools;
  }
  if (globalThis.RoamExtensionTools) {
    return globalThis.RoamExtensionTools;
  }
  return {};
}

export function readRegistrySnapshot(getRegistry = defaultRegistryGetter) {
  let rawRegistry;
  try {
    rawRegistry = typeof getRegistry === "function" ? getRegistry() : getRegistry;
  } catch {
    rawRegistry = null;
  }
  if (!rawRegistry || typeof rawRegistry !== "object") {
    return { extensions: [], byKey: new Map(), toolsById: new Map(), nativeMeta: [] };
  }

  const extensions = [];
  const byKey = new Map();
  const toolsById = new Map();
  const nativeMeta = [];

  for (const [extKey, ext] of Object.entries(rawRegistry)) {
    if (!extKey || extKey.includes("/") || !ext || typeof ext !== "object") continue;
    // "native:" keys belong to Roam's own extension tools and their settings.
    if (extKey.trim().toLowerCase().startsWith("native:")) continue;
    const nativeExtension = typeof ext.nativeExtension === "string" ? ext.nativeExtension.trim() : "";
    if (!Array.isArray(ext.tools) && !nativeExtension) continue;
    const rawTools = Array.isArray(ext.tools) ? ext.tools : [];

    const rawName = collapseWhitespace(ext.name);
    const name = rawName || extKey;
    const version = collapseWhitespace(ext.version) || null;
    const group = collapseWhitespace(ext.group) || null;

    const seenNames = new Set();
    const tools = [];
    for (const rawTool of rawTools) {
      if (!rawTool || typeof rawTool !== "object") continue;
      if (typeof rawTool.name !== "string") continue;
      const toolName = rawTool.name.trim();
      if (!toolName || toolName.includes("/")) continue;
      if (typeof rawTool.execute !== "function") continue;
      if (seenNames.has(toolName)) continue;
      seenNames.add(toolName);

      const id = `${extKey}/${toolName}`;
      const description = typeof rawTool.description === "string" ? rawTool.description.trim() : "";
      const parameters = rawTool.parameters && typeof rawTool.parameters === "object" && !Array.isArray(rawTool.parameters)
        ? rawTool.parameters
        : { type: "object", properties: {} };

      const normalizedTool = {
        id,
        extensionKey: extKey,
        extensionName: name,
        name: toolName,
        description,
        shortDescription: truncateText(description, MAX_TOOL_DESCRIPTION_CHARS),
        readOnly: isToolReadOnly(rawTool),
        destructive: rawTool.destructive === true,
        confirm: rawTool.confirm === "always" ? "always" : rawTool.confirm === "default" ? "default" : null,
        keywords: normalizeStringList(rawTool.keywords, MAX_KEYWORDS, MAX_KEYWORD_CHARS),
        examples: normalizeStringList(rawTool.examples, MAX_EXAMPLES, MAX_EXAMPLE_CHARS),
        parameters,
        execute: (args, context) => rawTool.execute(args, context),
      };
      tools.push(normalizedTool);
      toolsById.set(id, normalizedTool);
    }

    const description = normalizeDescription(ext.description);
    const guide = normalizeGuide(ext.guide);
    const keywords = normalizeStringList(ext.keywords, MAX_KEYWORDS, MAX_KEYWORD_CHARS);
    const examples = normalizeStringList(ext.examples, MAX_EXAMPLES, MAX_EXAMPLE_CHARS);

    if (tools.length === 0) {
      if (nativeExtension && (rawName || description || guide || keywords.length || examples.length)) {
        nativeMeta.push({ key: extKey, nativeExtension, name, description, guide, keywords, examples });
      }
      continue;
    }

    const readCount = tools.filter((t) => t.readOnly).length;
    const writeCount = tools.length - readCount;
    const summary = deriveExtensionSummary(ext, tools);

    const record = {
      key: extKey,
      name,
      version,
      group,
      summary,
      description,
      guide,
      keywords,
      examples,
      nativeExtension: nativeExtension || null,
      tools,
      toolCount: tools.length,
      readCount,
      writeCount,
    };
    extensions.push(record);
    byKey.set(extKey, record);
  }

  extensions.sort((a, b) => (
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    || a.key.localeCompare(b.key)
  ));

  return { extensions, byKey, toolsById, nativeMeta };
}
