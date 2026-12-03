/* Tool Hub v0.5.0 | MIT | generated; edit src/ */

// src/constants.js
var HUB_VERSION = "0.5.0";
var LOG_PREFIX = "[roam-tool-hub]";
var RUNTIME_VERSION_KEY = "__ROAM_TOOL_HUB_VERSION";
var MAX_TOOL_DESCRIPTION_CHARS = 300;
var MAX_SUMMARY_CHARS = 140;
var MAX_DESCRIBE_TOOLS = 5;
var DEFAULT_FIND_LIMIT = 25;
var MAX_FIND_LIMIT = 100;
var MAX_RESULT_CHARS = 4e4;
var MAX_GUIDE_CHARS = 900;
var MAX_DESCRIPTION_CHARS = 220;
var MAX_KEYWORDS = 24;
var MAX_KEYWORD_CHARS = 48;
var MAX_EXAMPLES = 12;
var MAX_EXAMPLE_CHARS = 120;
var GUIDELINES_PAGE_TITLE = "roam/agent guidelines";
var GUIDELINES_SUMMARY_THRESHOLD = 20;
var SETTING_IDS = Object.freeze({
  refreshButton: "refresh-extensions",
  guidelinesEnabled: "guidelines-index-enabled",
  guidelinesBlockUid: "guidelines-block-uid",
  chatBridgeEnabled: "chat-bridge-enabled",
  chatAutoLoad: "chat-auto-load"
});

// src/registry.js
function collapseWhitespace(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}
function safeSlice(text, maxChars) {
  if (typeof text !== "string" || maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  let end = maxChars;
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 55296 && lastCode <= 56319) {
    end -= 1;
  }
  return text.slice(0, end);
}
function truncateText(text, maxChars) {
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
var KNOWN_TOOL_PREFIXES = [
  "bt_",
  "rg_",
  "ac_",
  "tbo_",
  "hq_",
  "at_",
  "px_",
  "t3_",
  "os_",
  "caret_",
  "strata_",
  "compass_"
];
var OVERVIEW_VERBS = /* @__PURE__ */ new Set(["list", "search", "find", "get", "query", "overview", "browse"]);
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
function groupCapabilities(phrases) {
  const groups = /* @__PURE__ */ new Map();
  for (const phrase of phrases) {
    if (!phrase) continue;
    const [verb, ...rest] = phrase.split(" ");
    if (!groups.has(verb)) groups.set(verb, []);
    const remainder = rest.join(" ");
    const bucket = groups.get(verb);
    if (remainder && !bucket.includes(remainder)) bucket.push(remainder);
  }
  return [...groups.entries()].map(([verb, rests]) => rests.length ? `${verb} ${rests.join("/")}` : verb);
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
  return fitList("Tools: ", capabilities, MAX_SUMMARY_CHARS);
}
function normalizeStringList(raw, maxItems, maxChars) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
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
function isToolReadOnly(rawTool) {
  return rawTool?.readOnly === true && rawTool?.isMutating !== true;
}
function defaultRegistryGetter() {
  if (typeof globalThis.window !== "undefined" && globalThis.window.RoamExtensionTools) {
    return globalThis.window.RoamExtensionTools;
  }
  if (globalThis.RoamExtensionTools) {
    return globalThis.RoamExtensionTools;
  }
  return {};
}
function readRegistrySnapshot(getRegistry = defaultRegistryGetter) {
  let rawRegistry;
  try {
    rawRegistry = typeof getRegistry === "function" ? getRegistry() : getRegistry;
  } catch {
    rawRegistry = null;
  }
  if (!rawRegistry || typeof rawRegistry !== "object") {
    return { extensions: [], byKey: /* @__PURE__ */ new Map(), toolsById: /* @__PURE__ */ new Map(), nativeMeta: [] };
  }
  const extensions = [];
  const byKey = /* @__PURE__ */ new Map();
  const toolsById = /* @__PURE__ */ new Map();
  const nativeMeta = [];
  for (const [extKey, ext] of Object.entries(rawRegistry)) {
    if (!extKey || extKey.includes("/") || !ext || typeof ext !== "object") continue;
    if (extKey.trim().toLowerCase().startsWith("native:")) continue;
    const nativeExtension = typeof ext.nativeExtension === "string" ? ext.nativeExtension.trim() : "";
    if (!Array.isArray(ext.tools) && !nativeExtension) continue;
    const rawTools = Array.isArray(ext.tools) ? ext.tools : [];
    const rawName = collapseWhitespace(ext.name);
    const name = rawName || extKey;
    const version = collapseWhitespace(ext.version) || null;
    const group = collapseWhitespace(ext.group) || null;
    const seenNames = /* @__PURE__ */ new Set();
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
      const description2 = typeof rawTool.description === "string" ? rawTool.description.trim() : "";
      const parameters = rawTool.parameters && typeof rawTool.parameters === "object" && !Array.isArray(rawTool.parameters) ? rawTool.parameters : { type: "object", properties: {} };
      const normalizedTool = {
        id,
        extensionKey: extKey,
        extensionName: name,
        name: toolName,
        description: description2,
        shortDescription: truncateText(description2, MAX_TOOL_DESCRIPTION_CHARS),
        readOnly: isToolReadOnly(rawTool),
        destructive: rawTool.destructive === true,
        confirm: rawTool.confirm === "always" ? "always" : rawTool.confirm === "default" ? "default" : null,
        keywords: normalizeStringList(rawTool.keywords, MAX_KEYWORDS, MAX_KEYWORD_CHARS),
        examples: normalizeStringList(rawTool.examples, MAX_EXAMPLES, MAX_EXAMPLE_CHARS),
        parameters,
        execute: (args, context) => rawTool.execute(args, context)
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
      writeCount
    };
    extensions.push(record);
    byKey.set(extKey, record);
  }
  extensions.sort((a, b) => a.name.localeCompare(b.name, void 0, { sensitivity: "base" }) || a.key.localeCompare(b.key));
  return { extensions, byKey, toolsById, nativeMeta };
}

// src/schema-validator.js
function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
var MAX_VALIDATION_DEPTH = 64;
function deepEqual(a, b, depth = 0, seenA = null) {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (depth >= MAX_VALIDATION_DEPTH) return false;
  const active = seenA || /* @__PURE__ */ new Set();
  if (active.has(a)) return false;
  active.add(a);
  try {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!deepEqual(a[i], b[i], depth + 1, active)) return false;
      }
      return true;
    }
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!deepEqual(a[key], b[key], depth + 1, active)) return false;
    }
    return true;
  } finally {
    active.delete(a);
  }
}
function matchesSingleType(value, expectedType) {
  switch (expectedType) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return isPlainObject(value);
    default:
      return true;
  }
}
function describeType(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number" && Number.isNaN(value)) return "NaN";
  if (typeof value === "object" && !isPlainObject(value)) {
    return value.constructor?.name || "object";
  }
  return typeof value;
}
function renderJson(value) {
  try {
    const out = JSON.stringify(value);
    return out === void 0 ? String(value) : out;
  } catch {
    return String(value);
  }
}
function validateNode(value, schema, path, errors, visitingSchemas, depth) {
  if (schema === void 0 || schema === null || schema === true) return;
  if (schema === false) {
    errors.push(`${path}: value is disallowed by schema`);
    return;
  }
  if (typeof schema !== "object" || Array.isArray(schema)) return;
  if (depth >= MAX_VALIDATION_DEPTH || visitingSchemas.has(schema)) return;
  visitingSchemas.add(schema);
  try {
    if (schema.type !== void 0) {
      const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
      const ok = allowed.some((typeName) => matchesSingleType(value, typeName));
      if (!ok) {
        errors.push(`${path}: expected ${allowed.join(" or ")}, got ${describeType(value)}`);
        return;
      }
    }
    if (Object.prototype.hasOwnProperty.call(schema, "const") && !deepEqual(value, schema.const)) {
      errors.push(`${path}: must be equal to ${renderJson(schema.const)}`);
    }
    if (Array.isArray(schema.enum)) {
      const inEnum = schema.enum.some((candidate) => deepEqual(value, candidate));
      if (!inEnum) {
        const rendered = schema.enum.map((item) => {
          try {
            return JSON.stringify(item);
          } catch {
            return String(item);
          }
        }).join(", ");
        errors.push(`${path}: must be one of [${rendered}]`);
      }
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      if (typeof schema.minimum === "number" && value < schema.minimum) {
        errors.push(`${path}: must be >= ${schema.minimum}`);
      }
      if (typeof schema.maximum === "number" && value > schema.maximum) {
        errors.push(`${path}: must be <= ${schema.maximum}`);
      }
    }
    if (typeof value === "string") {
      const length = [...value].length;
      if (typeof schema.minLength === "number" && length < schema.minLength) {
        errors.push(`${path}: length must be >= ${schema.minLength}`);
      }
      if (typeof schema.maxLength === "number" && length > schema.maxLength) {
        errors.push(`${path}: length must be <= ${schema.maxLength}`);
      }
    }
    if (Array.isArray(value)) {
      if (typeof schema.minItems === "number" && value.length < schema.minItems) {
        errors.push(`${path}: must have at least ${schema.minItems} item(s)`);
      }
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
        errors.push(`${path}: must have at most ${schema.maxItems} item(s)`);
      }
      if (schema.items !== void 0) {
        if (Array.isArray(schema.items)) {
          const limit = Math.min(value.length, schema.items.length);
          for (let i = 0; i < limit; i += 1) {
            validateNode(value[i], schema.items[i], `${path}[${i}]`, errors, visitingSchemas, depth + 1);
          }
        } else if (typeof schema.items === "object" || typeof schema.items === "boolean") {
          for (let i = 0; i < value.length; i += 1) {
            validateNode(value[i], schema.items, `${path}[${i}]`, errors, visitingSchemas, depth + 1);
          }
        }
      }
    }
    if (isPlainObject(value)) {
      if (Array.isArray(schema.required)) {
        for (const reqKey of schema.required) {
          if (typeof reqKey !== "string") continue;
          if (!Object.prototype.hasOwnProperty.call(value, reqKey) || value[reqKey] === void 0) {
            errors.push(`${path}: missing required property "${reqKey}"`);
          }
        }
      }
      const properties = isPlainObject(schema.properties) ? schema.properties : null;
      const hasPatternProps = isPlainObject(schema.patternProperties) && Object.keys(schema.patternProperties).length > 0;
      for (const [key, propValue] of Object.entries(value)) {
        const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
        if (properties && Object.prototype.hasOwnProperty.call(properties, key)) {
          validateNode(propValue, properties[key], childPath, errors, visitingSchemas, depth + 1);
        } else if (hasPatternProps) {
        } else if (schema.additionalProperties === false) {
          errors.push(`${childPath}: additional property is not allowed`);
        } else if (isPlainObject(schema.additionalProperties)) {
          validateNode(propValue, schema.additionalProperties, childPath, errors, visitingSchemas, depth + 1);
        }
      }
    }
  } finally {
    visitingSchemas.delete(schema);
  }
}
function validateAgainstSchema(value, schema) {
  const errors = [];
  validateNode(value, schema, "$", errors, /* @__PURE__ */ new Set(), 0);
  return { valid: errors.length === 0, errors };
}
function allowedTypes(schema) {
  if (schema.type === void 0) return [];
  return (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((t) => typeof t === "string");
}
var NUMERIC_STRING = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
function coerceString(raw, types) {
  if (types.length === 0 || types.includes("string")) return { ok: false };
  const text = raw.trim();
  if ((types.includes("array") || types.includes("object")) && /^[[{]/.test(text)) {
    try {
      const parsed = JSON.parse(text);
      if (types.includes("array") && Array.isArray(parsed)) return { ok: true, value: parsed };
      if (types.includes("object") && isPlainObject(parsed)) return { ok: true, value: parsed };
    } catch {
    }
  }
  if ((types.includes("integer") || types.includes("number")) && NUMERIC_STRING.test(text)) {
    const n = Number(text);
    const unsafe = /^-?\d+$/.test(text) && !Number.isSafeInteger(n);
    if (Number.isFinite(n) && !unsafe) {
      if (types.includes("number") || Number.isInteger(n)) return { ok: true, value: n };
    }
  }
  if (types.includes("null") && text === "null") return { ok: true, value: null };
  if (types.includes("boolean")) {
    const lower = text.toLowerCase();
    if (lower === "true") return { ok: true, value: true };
    if (lower === "false") return { ok: true, value: false };
  }
  return { ok: false };
}
function coerceNode(value, schema, path, coerced, visitingSchemas, depth) {
  if (!isPlainObject(schema) || depth >= MAX_VALIDATION_DEPTH || visitingSchemas.has(schema)) return value;
  visitingSchemas.add(schema);
  try {
    let current = value;
    if (typeof current === "string") {
      const attempt = coerceString(current, allowedTypes(schema));
      if (!attempt.ok) return current;
      current = attempt.value;
      coerced.push(path);
    }
    if (Array.isArray(current)) {
      const items = schema.items;
      if (items === void 0 || items === null || typeof items !== "object") return current;
      let copy = null;
      for (let i = 0; i < current.length; i += 1) {
        const itemSchema = Array.isArray(items) ? items[i] : items;
        if (itemSchema === void 0) continue;
        const next = coerceNode(current[i], itemSchema, `${path}[${i}]`, coerced, visitingSchemas, depth + 1);
        if (next !== current[i]) {
          if (!copy) copy = current.slice();
          copy[i] = next;
        }
      }
      return copy || current;
    }
    if (isPlainObject(current)) {
      const properties = isPlainObject(schema.properties) ? schema.properties : null;
      const extra = isPlainObject(schema.additionalProperties) ? schema.additionalProperties : null;
      if (!properties && !extra) return current;
      let copy = null;
      for (const [key, child] of Object.entries(current)) {
        const childSchema = properties && Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : extra;
        if (!childSchema) continue;
        const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
        const next = coerceNode(child, childSchema, childPath, coerced, visitingSchemas, depth + 1);
        if (next !== child) {
          if (!copy) copy = { ...current };
          copy[key] = next;
        }
      }
      return copy || current;
    }
    return current;
  } finally {
    visitingSchemas.delete(schema);
  }
}
function coerceArgsToSchema(args, schema) {
  const coerced = [];
  let value = args;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("{") && text.endsWith("}")) {
      try {
        const parsed = JSON.parse(text);
        if (isPlainObject(parsed)) {
          value = parsed;
          coerced.push("$");
        }
      } catch {
      }
    }
    if (typeof value === "string") return { value, coerced };
  }
  value = coerceNode(value, schema, "$", coerced, /* @__PURE__ */ new Set(), 0);
  return { value, coerced };
}
var MAX_SUMMARY_ENUM_VALUES = 8;
var MAX_SUMMARY_TYPE_DEPTH = 6;
function formatEnumValue(value) {
  return typeof value === "string" ? value : renderJson(value);
}
function formatTypeSummary(schema, visiting, depth) {
  if (schema === true || schema === void 0 || schema === null) return "any";
  if (!isPlainObject(schema)) return "any";
  if (depth >= MAX_SUMMARY_TYPE_DEPTH || visiting.has(schema)) return "…";
  visiting.add(schema);
  try {
    if (Object.prototype.hasOwnProperty.call(schema, "const")) {
      return `const=${renderJson(schema.const)}`;
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      const shown = schema.enum.slice(0, MAX_SUMMARY_ENUM_VALUES).map(formatEnumValue);
      if (schema.enum.length > MAX_SUMMARY_ENUM_VALUES) shown.push("...");
      return `enum[${shown.join("|")}]`;
    }
    let types = allowedTypes(schema);
    if (types.length === 0) {
      if (isPlainObject(schema.properties)) types = ["object"];
      else if (schema.items !== void 0) types = ["array"];
      else return "any";
    }
    return types.map((typeName) => {
      if (typeName !== "array") return typeName;
      const items = schema.items;
      if (isPlainObject(items)) return `array<${formatTypeSummary(items, visiting, depth + 1)}>`;
      if (Array.isArray(items) && items.length > 0) {
        return `array<[${items.map((item) => formatTypeSummary(item, visiting, depth + 1)).join(", ")}]>`;
      }
      return "array";
    }).join("|");
  } finally {
    visiting.delete(schema);
  }
}
function formatSchemaSummary(schema, { maxChars = 600 } = {}) {
  const empty = "(no parameters)";
  if (!isPlainObject(schema) || !isPlainObject(schema.properties)) return empty;
  const keys = Object.keys(schema.properties);
  if (keys.length === 0) return empty;
  const requiredSet = new Set(Array.isArray(schema.required) ? schema.required.filter((k) => typeof k === "string") : []);
  const ordered = [
    ...keys.filter((key) => requiredSet.has(key)),
    ...keys.filter((key) => !requiredSet.has(key))
  ];
  const parts = ordered.map((key) => `${key}${requiredSet.has(key) ? "*" : ""}: ${formatTypeSummary(schema.properties[key], /* @__PURE__ */ new Set([schema]), 1)}`);
  const full = parts.join(", ");
  const limit = Math.max(1, Math.floor(maxChars));
  if (full.length <= limit) return full;
  const kept = [];
  for (let i = 0; i < parts.length; i += 1) {
    const remaining = parts.length - (kept.length + 1);
    const tail = remaining > 0 ? `, … (+${remaining} more)` : "";
    const candidate = [...kept, parts[i]].join(", ");
    if (candidate.length + tail.length > limit) break;
    kept.push(parts[i]);
  }
  if (kept.length === 0) {
    return limit <= 1 ? "…" : `${full.slice(0, limit - 1)}…`;
  }
  const omitted = parts.length - kept.length;
  return `${kept.join(", ")}, … (+${omitted} more)`;
}
var SCHEMA_CHILD_LIST_KEYS = ["anyOf", "oneOf", "allOf", "prefixItems"];
var SCHEMA_CHILD_MAP_KEYS = ["properties", "patternProperties", "definitions", "$defs"];
var SCHEMA_CHILD_KEYS = ["items", "additionalProperties", "additionalItems", "contains", "not", "if", "then", "else"];
function extractSchemaEnumStrings(schema, { maxValues = 64 } = {}) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const visiting = /* @__PURE__ */ new Set();
  const cap = Math.max(0, Math.floor(maxValues));
  const add = (value) => {
    if (typeof value !== "string" || out.length >= cap) return;
    const clean = value.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  const walk = (node, depth) => {
    if (out.length >= cap) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (!isPlainObject(node) || depth >= MAX_VALIDATION_DEPTH || visiting.has(node)) return;
    visiting.add(node);
    try {
      if (Object.prototype.hasOwnProperty.call(node, "const")) add(node.const);
      if (Array.isArray(node.enum)) for (const value of node.enum) add(value);
      for (const key of SCHEMA_CHILD_KEYS) {
        if (node[key] !== void 0) walk(node[key], depth + 1);
      }
      for (const key of SCHEMA_CHILD_LIST_KEYS) {
        if (Array.isArray(node[key])) walk(node[key], depth + 1);
      }
      for (const key of SCHEMA_CHILD_MAP_KEYS) {
        if (isPlainObject(node[key])) {
          for (const child of Object.values(node[key])) walk(child, depth + 1);
        }
      }
    } finally {
      visiting.delete(node);
    }
  };
  walk(schema, 0);
  return out;
}

// src/settings.js
function encodeSettingKeySegment(raw) {
  return String(raw).replace(/[~.#$[\]/\x00-\x1f\x7f]/g, (ch) => `~${ch.charCodeAt(0).toString(16).padStart(2, "0")}`);
}
function extensionEnabledSettingId(extKey) {
  return `ext:${encodeSettingKeySegment(extKey)}:enabled`;
}
function extensionWriteSettingId(extKey) {
  return `ext:${encodeSettingKeySegment(extKey)}:write`;
}
function extensionChatAutoSettingId(extKey) {
  return `ext:${encodeSettingKeySegment(extKey)}:chat-auto`;
}
function isExtensionEnabled(extensionAPI, extKey) {
  const value = extensionAPI?.settings?.get?.(extensionEnabledSettingId(extKey));
  return value === null || value === void 0 ? true : Boolean(value);
}
function isExtensionWriteEnabled(extensionAPI, extKey) {
  const value = extensionAPI?.settings?.get?.(extensionWriteSettingId(extKey));
  return value === null || value === void 0 ? false : Boolean(value);
}
function isGuidelinesIndexEnabled(extensionAPI) {
  const value = extensionAPI?.settings?.get?.(SETTING_IDS.guidelinesEnabled);
  return value === true;
}
function isChatBridgeEnabled(extensionAPI) {
  return extensionAPI?.settings?.get?.(SETTING_IDS.chatBridgeEnabled) === true;
}
function isChatAutoLoadEnabled(extensionAPI) {
  return extensionAPI?.settings?.get?.(SETTING_IDS.chatAutoLoad) !== false;
}
function isChatAutoApproved(extensionAPI, extKey) {
  return extensionAPI?.settings?.get?.(extensionChatAutoSettingId(extKey)) === true;
}
function describeChatBridgeStatus(status) {
  switch (status?.phase) {
    case "waiting":
      return "On. Roam's assistant has not loaded in this window yet; open the AI chat once.";
    case "starting":
      return "On. Starting.";
    case "ready":
      return "On. Attaches at the next chat turn.";
    case "attached": {
      const tools = Number(status.tools) || 0;
      const extensions = Number(status.extensions) || 0;
      const base = `On and attached: ${tools} tool${tools === 1 ? "" : "s"} from ${extensions} extension${extensions === 1 ? "" : "s"}.`;
      return status.verified === true ? `${base} Confirmed in a chat turn.` : base;
    }
    case "failed":
      return `Turned itself off: ${status.detail || "unknown reason"}.`;
    default:
      return "Off.";
  }
}
function getGuidelinesBlockUid(extensionAPI) {
  const value = extensionAPI?.settings?.get?.(SETTING_IDS.guidelinesBlockUid);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
async function setGuidelinesBlockUid(extensionAPI, uid) {
  if (extensionAPI?.settings?.canSet === false) return;
  await extensionAPI?.settings?.set?.(SETTING_IDS.guidelinesBlockUid, uid || null);
}
async function seedExtensionDefaults(extensionAPI, extensions) {
  if (extensionAPI?.settings?.canSet === false) return;
  if (extensionAPI.settings.get(SETTING_IDS.guidelinesEnabled) == null) {
    await extensionAPI.settings.set(SETTING_IDS.guidelinesEnabled, false);
  }
  if (extensionAPI.settings.get(SETTING_IDS.chatBridgeEnabled) == null) {
    await extensionAPI.settings.set(SETTING_IDS.chatBridgeEnabled, false);
  }
  if (extensionAPI.settings.get(SETTING_IDS.chatAutoLoad) == null) {
    await extensionAPI.settings.set(SETTING_IDS.chatAutoLoad, true);
  }
  for (const ext of extensions) {
    const enabledId = extensionEnabledSettingId(ext.key);
    if (extensionAPI.settings.get(enabledId) == null) {
      await extensionAPI.settings.set(enabledId, true);
    }
    const writeId = extensionWriteSettingId(ext.key);
    if (extensionAPI.settings.get(writeId) == null) {
      await extensionAPI.settings.set(writeId, false);
    }
    const chatAutoId = extensionChatAutoSettingId(ext.key);
    if (extensionAPI.settings.get(chatAutoId) == null) {
      await extensionAPI.settings.set(chatAutoId, false);
    }
  }
}
function createSettingsPanel({
  extensions = [],
  nativeExtensions = [],
  chatStatus,
  onRefresh,
  onToggleExtension,
  onToggleGuidelines,
  onToggleChatBridge,
  onToggleChatAutoLoad
} = {}) {
  const settings = [
    {
      id: SETTING_IDS.refreshButton,
      name: "Refresh discovered extensions",
      description: extensions.length ? `Currently seeing ${extensions.length} extension${extensions.length === 1 ? "" : "s"} in window.RoamExtensionTools.` : "No extensions found in window.RoamExtensionTools yet. Click Refresh after other extensions finish loading.",
      action: {
        type: "button",
        content: "Refresh",
        onClick: () => {
          void onRefresh?.();
        }
      }
    },
    {
      id: SETTING_IDS.guidelinesEnabled,
      name: "Publish index on roam/agent guidelines",
      description: "Maintain one generated Tool Hub summary block on [[roam/agent guidelines]] for Local MCP clients (scoped so built-in Cmd-J ignores it). Click Refresh to sync late-loading extensions. Turning this off removes that block.",
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleGuidelines?.(Boolean(event?.target?.checked));
        }
      }
    },
    {
      id: SETTING_IDS.chatBridgeEnabled,
      name: "Built-in chat bridge (experimental)",
      description: `Let Roam's own AI chat (Cmd-J, Ask AI) use these extensions' tools. Uses an undocumented part of Roam and turns itself off if Roam changes it. Status: ${describeChatBridgeStatus(chatStatus)}`,
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleChatBridge?.(Boolean(event?.target?.checked));
        }
      }
    },
    {
      id: SETTING_IDS.chatAutoLoad,
      name: "Chat: load matching tools automatically",
      description: "Before each chat turn, put the tools that match your message in front of the model so it does not have to look for them.",
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleChatAutoLoad?.(Boolean(event?.target?.checked));
        }
      }
    }
  ];
  const chatAutoRow = (ext, name, description) => ({
    id: extensionChatAutoSettingId(ext.key),
    name: `${name} — chat may change the graph without asking`,
    description,
    action: {
      type: "switch",
      onChange: (event) => {
        void onToggleExtension?.(ext.key, "chatAuto", Boolean(event?.target?.checked));
      }
    }
  });
  for (const ext of extensions) {
    const counts = `${ext.toolCount} tool${ext.toolCount === 1 ? "" : "s"} (${ext.readCount} read, ${ext.writeCount} write)`;
    settings.push({
      id: extensionEnabledSettingId(ext.key),
      name: `${ext.name} — expose tools`,
      description: `Let AI surfaces (Local MCP and the built-in chat bridge) discover and run tools from ${ext.key} (${counts}). Turning this off hides both its reading and writing tools.`,
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleExtension?.(ext.key, "enabled", Boolean(event?.target?.checked));
        }
      }
    });
    settings.push({
      id: extensionWriteSettingId(ext.key),
      name: `${ext.name} — allow writing tools`,
      description: ext.writeCount > 0 ? `Allow Local MCP (run_tool) and the built-in chat bridge to invoke ${ext.writeCount} non-read-only tool${ext.writeCount === 1 ? "" : "s"} from ${ext.key}. Default off.` : `Allow Local MCP (run_tool) and the built-in chat bridge to invoke non-read-only tools from ${ext.key} if any are added later. Default off.`,
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleExtension?.(ext.key, "write", Boolean(event?.target?.checked));
        }
      }
    });
    if (ext.writeCount > 0) {
      settings.push(chatAutoRow(
        ext,
        ext.name,
        `Skip the confirm dialog when the built-in chat runs a writing tool from ${ext.key}. Tools that delete, or change things in bulk, still ask. Default off.`
      ));
    }
  }
  for (const ext of nativeExtensions) {
    const counts = `${ext.toolCount} tool${ext.toolCount === 1 ? "" : "s"} (${ext.readCount} read, ${ext.writeCount} write)`;
    const label = `${ext.name} (native AI tools)`;
    settings.push({
      id: extensionEnabledSettingId(ext.key),
      name: `${label} — expose tools`,
      description: `Allow the built-in chat bridge to offer read-only tools from ${ext.key} (${counts}). The switch applies to the built-in chat bridge only, since MCP clients already see native tools directly.`,
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleExtension?.(ext.key, "enabled", Boolean(event?.target?.checked));
        }
      }
    });
    settings.push({
      id: extensionWriteSettingId(ext.key),
      name: `${label} — allow writing tools`,
      description: `Allow the built-in chat bridge to offer ${ext.writeCount} non-read-only tool${ext.writeCount === 1 ? "" : "s"} from ${ext.key}. The switch applies to the built-in chat bridge only, since MCP clients already see native tools directly. Default off.`,
      action: {
        type: "switch",
        onChange: (event) => {
          void onToggleExtension?.(ext.key, "write", Boolean(event?.target?.checked));
        }
      }
    });
    if (ext.writeCount > 0) {
      settings.push(chatAutoRow(
        ext,
        label,
        `Skip the confirm dialog when the built-in chat runs a writing tool from ${ext.key}. Tools that delete, or change things in bulk, still ask. The switch applies to the built-in chat bridge only, since MCP clients already see native tools directly. Default off.`
      ));
    }
  }
  return {
    tabTitle: "Tool Hub",
    settings
  };
}

// src/chat-catalog.js
var FIND_TOOL_NAME = "find_extension_tools";
var RUN_TOOL_NAME = "run_extension_tool";
var NATIVE_KEY_PREFIX = "native:";
var DEFAULT_LOAD_LIMIT = 8;
var MAX_LOAD_LIMIT = 15;
var MAX_PRELOAD = 6;
var MAX_CHAT_DESCRIPTION_CHARS = 1800;
var PRELOAD_MIN_SCORE = 1.5;
var PRELOAD_RELATIVE_SCORE = 0.55;
var MAX_PROVIDER_SCHEMA_CHARS = 4e3;
var SECOND_EXTENSION_RELATIVE = 0.6;
var FOLLOW_UP_FLOOR_FACTOR = 0.45;
var MAX_FOLLOW_UP_TOOLS = 3;
var MAX_ACTIVE_GUIDES = 6;
var MAX_INDEX_SECTION_CHARS = 4800;
var MAX_INDEX_SUMMARY_CHARS = 220;
var MAX_INDEX_KEYWORDS = 6;
var MAX_NOT_LOADED_SCHEMAS = 5;
var READ_INTENT_WRITE_FACTOR = 0.35;
var WRITE_INTENT_BOOST = 1.2;
var TIE_RATIO = 0.95;
var SECONDARY_LEVEL_SHARE = 0.3;
var MAX_SCHEMA_DEPTH = 24;
var MIN_SPECIFIC_SCORE = 0.6;
var MAX_INDEX_GUIDES_CHARS = 1800;
var INDEX_DYNAMIC_RESERVE = 1200;
var MAX_PROVIDER_ENUM_VALUES = 12;
var MAX_PROVIDER_ENUM_CHARS = 240;
var MAX_SHORT_DESCRIPTION_CHARS = 300;
var MAX_SUMMARY_CHARS2 = 140;
var MAX_INDEX_NAMES_PER_EXTENSION = 40;
var MAX_INDEX_NAMES_TOTAL = 160;
var MAX_QUERY_TOKENS = 120;
var MAX_QUERY_HEAD_TOKENS = 50;
var MAX_QUERY_TAIL_TOKENS = MAX_QUERY_TOKENS - MAX_QUERY_HEAD_TOKENS;
var CHAT_TOOL_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
var TOKEN_RE = /[\p{L}\p{N}]+/gu;
var HUB_SIGNATURE_NAMES = ["list_extensions", "describe_tools", "run_read_tool"];
var COMPANION_NAME_TOKENS = /* @__PURE__ */ new Map([["search", 2], ["list", 2], ["find", 2], ["get", 1], ["read", 1]]);
var DESTRUCTIVE_NAME_TOKENS = /* @__PURE__ */ new Set([
  "delete",
  "remove",
  "clear",
  "drop",
  "destroy",
  "purge",
  "wipe",
  "reset",
  "restore",
  "archive",
  "bulk"
]);
var DESTRUCTIVE_INTENT_WORDS = [
  "delete",
  "remove",
  "clear",
  "drop",
  "destroy",
  "purge",
  "wipe",
  "reset",
  "restore",
  "archive",
  "bulk",
  "trash",
  "erase"
];
var WRITE_VERBS = [
  "create",
  "add",
  "make",
  "new",
  "insert",
  "set",
  "change",
  "update",
  "edit",
  "modify",
  "sort",
  "fill",
  "merge",
  "delete",
  "remove",
  "archive",
  "snooze",
  "organize",
  "reschedule",
  "connect",
  "arrange",
  "mark",
  "resize",
  "put",
  "turn",
  "convert",
  "apply",
  "write",
  "newreminder"
];
var BULK_INTENT_WORDS = /* @__PURE__ */ new Set(["all", "every", "everything", "each", "bulk", "batch", "mass"]);
var READ_CUE_RE = /\b(?:what|what's|whats|which|show|list|how many|where|who|why|check|view|inspect|find|any|is there|are there|do i have)\b/;
var FOLLOW_UP_WORDS = /* @__PURE__ */ new Set([
  "it",
  "its",
  "this",
  "that",
  "them",
  "another",
  "also",
  "now",
  "instead",
  "more",
  "same",
  "again",
  "wider",
  "narrower",
  "bigger",
  "smaller",
  "column",
  "columns",
  "row",
  "rows",
  "sort",
  "color",
  "colour",
  "style",
  "undo"
]);
var SHORT_STOP_WORDS = /* @__PURE__ */ new Set([
  "to",
  "of",
  "in",
  "on",
  "at",
  "by",
  "as",
  "is",
  "it",
  "or",
  "an",
  "be",
  "do",
  "go",
  "if",
  "me",
  "my",
  "no",
  "so",
  "up",
  "us",
  "we",
  "he",
  "am"
]);
var NOT_OFFERED_REASON = `Not in your tool list this turn. Run it now with ${RUN_TOOL_NAME} ({"name": "<tool>", "args": {...}}), using params below.`;
var GENERIC_WORDS = [
  "list",
  "get",
  "create",
  "add",
  "set",
  "delete",
  "remove",
  "find",
  "search",
  "update",
  "modify",
  "insert",
  "apply",
  "return",
  "read",
  "write",
  "change",
  "edit",
  "open",
  "run",
  "export",
  "name",
  "value",
  "text",
  "item",
  "thing",
  "first",
  "last",
  "next",
  "current",
  "today",
  "day",
  "detailed",
  "detail",
  "suggest",
  "suggestion",
  "manage",
  "summary",
  "graph",
  "save",
  "copy",
  "move",
  "check",
  "view",
  "display",
  "print",
  "send",
  "keep",
  "make",
  "new",
  "build",
  // Everyday verbs that also name things in some extensions ("caret_get_look", a "sound" enum).
  "look",
  "sound",
  "seem",
  "feel",
  // Number words: "two" is an arrow-end enum value, "add two numbers" is not about arrows.
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "none",
  "zero",
  "both",
  "half",
  "couple",
  "few",
  "several"
];
var GENERIC_TOKEN_WEIGHT = 0.4;
var DOMAIN_ALIASES = [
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
  [["cooccur"], ["similar"], 0.75]
];
var GENERIC_ALIASES = [
  [["graph"], ["chart", "series"]],
  [["add"], ["create", "insert"]],
  [["make", "new", "build", "newreminder"], ["create"]],
  [["remove", "erase", "trash"], ["delete"]],
  [["delete"], ["remove"]],
  [["change", "modify", "edit", "adjust", "tweak"], ["update", "set", "modify"]],
  [["tidy", "cleanup", "reorganize"], ["organize"]],
  [["wider", "narrower", "width", "height", "size"], ["resize"]]
];
var QUERY_PHRASES = [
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
  [/^\s*(?:please\s+)?(?:graph|chart)\s+(?:my|the|our|this|these|those|how|a)\b/g, "plot"]
];
var ROAM_CHAT_TOOL_NAMES = Object.freeze([
  "get_block",
  "get_page",
  "get_backlinks",
  "search",
  "get_comments",
  "search_templates",
  "roam_query",
  "datalog_query",
  "get_open_windows",
  "get_selection",
  "suggest_links",
  "semantic_search",
  "file_get",
  "create_page",
  "create_block",
  "append_to_daily_note",
  "update_block",
  "delete_block",
  "move_block",
  "add_comment",
  "delete_page",
  "update_page",
  "open_main_window",
  "open_sidebar",
  "add_shortcut",
  "remove_shortcut",
  "file_delete",
  "web_search",
  "get_graph_guidelines",
  "call_extension_tool",
  "file_upload"
]);
var STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "your",
  "you",
  "are",
  "can",
  "use",
  "all",
  "any",
  "not",
  "but",
  "via",
  "one",
  "please",
  "want",
  "need",
  "show",
  "give",
  "tell",
  "what",
  "which",
  "how",
  "when",
  "where",
  "there",
  "have",
  "has",
  "some",
  "then",
  "them",
  "they",
  "their",
  "about",
  "also",
  "just",
  "like",
  "would",
  "should",
  "could",
  "its",
  "out",
  "who",
  "was",
  "were",
  "will",
  "does",
  "did",
  "our",
  "her",
  "his",
  "him",
  "she",
  "here",
  "each",
  "every",
  "more",
  "most",
  "than",
  "roam",
  "block",
  "blocks",
  "page",
  "pages",
  "uid",
  "tool",
  "tools"
]);
var ED_EXCEPTIONS = /* @__PURE__ */ new Set([
  "embed",
  "bed",
  "shed",
  "red",
  "seed",
  "speed",
  "need",
  "feed",
  "bleed",
  "breed",
  "proceed",
  "exceed",
  "succeed",
  "hundred",
  "sacred",
  "naked",
  "wicked",
  "bred",
  "fled",
  "led",
  "wed",
  "sled"
]);
var ING_EXCEPTIONS = /* @__PURE__ */ new Set([
  "during",
  "morning",
  "evening",
  "string",
  "spring",
  "bring",
  "thing",
  "something",
  "nothing",
  "anything",
  "everything",
  "king",
  "ring",
  "wing",
  "sing",
  "sting",
  "swing",
  "ceiling",
  "pudding",
  "wedding"
]);
var LY_EXCEPTIONS = /* @__PURE__ */ new Set([
  "family",
  "early",
  "italy",
  "anomaly",
  "assembly",
  "butterfly",
  "jelly",
  "belly",
  "holly",
  "rely"
]);
var NO_DOUBLE_UNDO = /* @__PURE__ */ new Set(["l", "s", "z", "f"]);
var VOWEL_RE = /[aeiouy]/;
function undoubleConsonant(stem) {
  const n = stem.length;
  if (n < 4) return stem;
  const last = stem[n - 1];
  if (last === stem[n - 2] && !VOWEL_RE.test(last) && !NO_DOUBLE_UNDO.has(last)) return stem.slice(0, -1);
  return stem;
}
function stemToken(token) {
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
var GENERIC_TOKENS = stemSet(GENERIC_WORDS);
var WRITE_VERB_WORDS = new Set(WRITE_VERBS);
var DESTRUCTIVE_INTENT_STEMS = stemSet(DESTRUCTIVE_INTENT_WORDS);
function buildAliasMap(rows, generic) {
  const map = /* @__PURE__ */ new Map();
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
var QUERY_ALIASES = buildAliasMap(DOMAIN_ALIASES, false);
var GENERIC_ACTION_ALIASES = buildAliasMap(GENERIC_ALIASES, true);
function aliasesFor(token) {
  return [...QUERY_ALIASES.get(token) ?? [], ...GENERIC_ACTION_ALIASES.get(token) ?? []];
}
function splitIdentifiers(text) {
  return String(text ?? "").replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2").replace(/[_-]+/g, " ");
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
function tokenize(text, { shortAllow = null, identifiers = false, phrases = true } = {}) {
  const source = identifiers ? splitIdentifiers(text) : String(text ?? "");
  const lower = source.toLowerCase();
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of lower.match(TOKEN_RE) ?? []) pushToken(out, seen, raw, shortAllow);
  if (phrases) for (const token of phraseTokens(lower)) pushToken(out, seen, token, shortAllow);
  return out;
}
function hasAnyStem(text, stems) {
  return rawWords(text).some((word) => stems.has(stemToken(word)));
}
function isDestructiveIntent(text) {
  return hasAnyStem(text, DESTRUCTIVE_INTENT_STEMS);
}
function hasWriteIntent(text) {
  if (rawWords(text).some((word) => WRITE_VERB_WORDS.has(word))) return true;
  return phraseTokens(String(text ?? "").toLowerCase()).some((token) => WRITE_VERB_WORDS.has(token));
}
function isBulkIntent(text) {
  return rawWords(text).some((word) => BULK_INTENT_WORDS.has(word));
}
function isReadIntent(text) {
  const lower = String(text ?? "").toLowerCase().replace(/[’']/g, "'");
  const asks = READ_CUE_RE.test(lower) || /\?\s*$/.test(lower.trim());
  return asks && !hasWriteIntent(text);
}
function isFollowUpPrompt(text) {
  const words = rawWords(text);
  if (words.length === 0) return false;
  if (words.length <= 12) return true;
  return words.some((word) => FOLLOW_UP_WORDS.has(word));
}
function isDestructiveToolName(name) {
  return String(name ?? "").toLowerCase().split(/[^a-z0-9]+/).some((token) => DESTRUCTIVE_NAME_TOKENS.has(token));
}
function isBulkOnlyDestructive(tool) {
  if (!tool || tool.confirm === "always") return false;
  const declared = "declaredDestructive" in tool ? tool.declaredDestructive === true : tool.destructive === true;
  if (declared) return false;
  const risky = String(tool.name ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((token) => DESTRUCTIVE_NAME_TOKENS.has(token));
  return risky.length > 0 && risky.every((token) => token === "bulk");
}
function isTemplateTool(tool) {
  return String(tool?.name ?? "").toLowerCase().includes("template");
}
function deriveChatAccess(roamToolNames) {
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
  const words = lastPathSegment(extensionId).replace(/^roam[-_]/i, "").split(/[^A-Za-z0-9]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1));
  return words.join(" ") || String(extensionId);
}
function firstSentence2(text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  const match = clean.match(/^.+?[.!?](?=\s|$)/);
  return match ? match[0] : clean;
}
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
  const groups = /* @__PURE__ */ new Map();
  for (const tool of tools) {
    const phrase = tool.name.toLowerCase().replace(/[_-]+/g, " ").trim();
    if (!phrase) continue;
    const [verb, ...rest] = phrase.split(" ");
    if (!groups.has(verb)) groups.set(verb, []);
    const remainder = rest.join(" ");
    const bucket = groups.get(verb);
    if (remainder && !bucket.includes(remainder)) bucket.push(remainder);
  }
  return [...groups.entries()].map(([verb, rests]) => rests.length ? `${verb} ${rests.join("/")}` : verb);
}
function readNativeExtensions(rawTools) {
  const groups = /* @__PURE__ */ new Map();
  for (const raw of Array.isArray(rawTools) ? rawTools : []) {
    const id = typeof raw?.tool === "string" ? raw.tool.trim() : "";
    if (!id) continue;
    const extensionId = typeof raw.extension === "string" && raw.extension ? raw.extension : id.slice(0, Math.max(0, id.lastIndexOf("/")));
    const name = (id.startsWith(extensionId) ? id.slice(extensionId.length) : lastPathSegment(id)).replace(/^\/+/, "");
    if (!name || !extensionId) continue;
    if (!groups.has(extensionId)) groups.set(extensionId, []);
    const description = typeof raw.description === "string" ? raw.description.trim() : "";
    const parameters = raw.inputSchema && typeof raw.inputSchema === "object" && !Array.isArray(raw.inputSchema) ? raw.inputSchema : { type: "object", properties: {} };
    groups.get(extensionId).push({
      id,
      name,
      description,
      shortDescription: truncateText(description, MAX_SHORT_DESCRIPTION_CHARS),
      readOnly: raw.scope === "read",
      scope: typeof raw.scope === "string" ? raw.scope : "edit",
      parameters,
      native: true
    });
  }
  const extensions = [];
  for (const [extensionId, tools] of groups) {
    const names = new Set(tools.map((tool) => tool.name));
    if (HUB_SIGNATURE_NAMES.every((name2) => names.has(name2))) continue;
    const key = `${NATIVE_KEY_PREFIX}${extensionId}`;
    const name = nativeDisplayName(extensionId);
    for (const tool of tools) {
      tool.extensionKey = key;
      tool.extensionName = name;
    }
    const readCount = tools.filter((tool) => tool.readOnly).length;
    let summary;
    if (tools.length >= 3) {
      const lead = firstSentence2(tools.find((tool) => /^(?:list|search|find|get)/i.test(tool.name))?.description ?? "");
      const list = fitCapabilityList("Tools: ", nativeCapabilities(tools), MAX_SUMMARY_CHARS2);
      summary = lead && lead.length + list.length + 1 <= MAX_SUMMARY_CHARS2 ? `${lead} ${list}` : list;
    } else {
      const sentences = [];
      for (const tool of tools) {
        const sentence = firstSentence2(tool.description);
        if (sentence && !sentences.includes(sentence)) sentences.push(sentence);
      }
      summary = clipWords(sentences.join(" ") || `Tools: ${tools.map((t) => t.name).join(", ")}`, MAX_SUMMARY_CHARS2);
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
      writeCount: tools.length - readCount
    });
  }
  extensions.sort((a, b) => a.name.localeCompare(b.name, void 0, { sensitivity: "base" }) || a.key.localeCompare(b.key));
  return extensions;
}
function isPlainObject2(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function cloneJson(value, visiting, depth) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return void 0;
  if (visiting.has(value) || depth > MAX_SCHEMA_DEPTH) return {};
  visiting.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const next = cloneJson(item, visiting, depth + 1);
        return next === void 0 ? null : next;
      });
    }
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      const next = cloneJson(child, visiting, depth + 1);
      if (next !== void 0) out[key] = next;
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
  return isPlainObject2(bucket) && Object.prototype.hasOwnProperty.call(bucket, name);
}
var LITERAL_SCHEMA_KEYS = /* @__PURE__ */ new Set(["default", "const", "enum", "examples"]);
var SCHEMA_MAP_KEYS = /* @__PURE__ */ new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
function stripDanglingRefs(node, root, depth = 0) {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) stripDanglingRefs(item, root, depth + 1);
    return;
  }
  if (!isPlainObject2(node)) return;
  if (Object.prototype.hasOwnProperty.call(node, "$ref") && (typeof node.$ref !== "string" || !resolvesLocally(root, node.$ref))) {
    delete node.$ref;
  }
  for (const [key, child] of Object.entries(node)) {
    if (LITERAL_SCHEMA_KEYS.has(key)) continue;
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject2(child)) {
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
  if (!isPlainObject2(node)) return;
  if (typeof node.description === "string" && !(keepTop && depth === 0)) {
    if (maxChars <= 0) delete node.description;
    else node.description = clipWords(node.description, maxChars);
  }
  for (const [key, child] of Object.entries(node)) {
    if (LITERAL_SCHEMA_KEYS.has(key) || key === "required") continue;
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject2(child)) {
      for (const schema of Object.values(child)) compactDescriptions(schema, maxChars, { keepTop, depth: depth + 2 });
      continue;
    }
    compactDescriptions(child, maxChars, { keepTop, depth: depth + 1 });
  }
}
function enumValueType(values) {
  const types = new Set(values.map((value) => value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value));
  if (types.size !== 1) return null;
  const [type] = types;
  return ["string", "integer", "number", "boolean", "null"].includes(type) ? type : null;
}
function trimEnums(node, { all, hint }, depth = 0) {
  if (depth > MAX_SCHEMA_DEPTH) return;
  if (Array.isArray(node)) {
    for (const item of node) trimEnums(item, { all, hint }, depth + 1);
    return;
  }
  if (!isPlainObject2(node)) return;
  if (Array.isArray(node.enum)) {
    const size = JSON.stringify(node.enum).length;
    if (all || node.enum.length > MAX_PROVIDER_ENUM_VALUES || size > MAX_PROVIDER_ENUM_CHARS) {
      const values = node.enum;
      delete node.enum;
      if (node.type === void 0) {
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
    if (SCHEMA_MAP_KEYS.has(key) && isPlainObject2(child)) {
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
var fits = (schema, maxChars) => JSON.stringify(schema).length <= maxChars;
function sanitizeSchemaForProvider(parameters, { maxChars = MAX_PROVIDER_SCHEMA_CHARS } = {}) {
  let schema = cloneJson(parameters ?? {}, /* @__PURE__ */ new Set(), 0);
  if (!isPlainObject2(schema)) schema = {};
  delete schema.oneOf;
  delete schema.anyOf;
  delete schema.allOf;
  if (schema.type !== "object") schema.type = "object";
  if (!isPlainObject2(schema.properties)) schema.properties = {};
  if (schema.required !== void 0) {
    schema.required = Array.isArray(schema.required) ? schema.required.filter((key) => typeof key === "string") : [];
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
  const properties = {};
  for (const [key, prop] of Object.entries(schema.properties)) properties[key] = { type: shallowType(prop) };
  const collapsed = { type: "object", properties };
  if (Array.isArray(schema.required)) {
    const required2 = schema.required.filter((key) => Object.prototype.hasOwnProperty.call(properties, key));
    if (required2.length > 0) collapsed.required = required2;
  }
  if (typeof schema.additionalProperties === "boolean") collapsed.additionalProperties = schema.additionalProperties;
  if (fits(collapsed, maxChars)) return collapsed;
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
function cloneValidationSchema(parameters) {
  try {
    const schema = cloneJson(parameters ?? {}, /* @__PURE__ */ new Set(), 0);
    return isPlainObject2(schema) ? schema : { type: "object", properties: {} };
  } catch {
    return { type: "object", properties: {} };
  }
}
var TOOL_FIELD_WEIGHTS = { name: 3, keywords: 2.5, enums: 2, description: 1, params: 0.8 };
var EXT_FIELD_WEIGHTS = { keywords: 2.5, name: 2.2, description: 0.55 };
function addPostings(postings, frequency, key, tokens, weight) {
  for (const token of tokens) {
    let row = postings.get(token);
    if (!row) {
      row = /* @__PURE__ */ new Map();
      postings.set(token, row);
    }
    const previous = row.get(key);
    if (previous === void 0) frequency.set(token, (frequency.get(token) ?? 0) + 1);
    if (previous === void 0 || weight > previous) row.set(key, weight);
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
  const allow = /* @__PURE__ */ new Set();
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
  const extPostings = /* @__PURE__ */ new Map();
  const extFrequency = /* @__PURE__ */ new Map();
  extensions.forEach((ext, i) => {
    addPostings(extPostings, extFrequency, i, textTokens([...ext.keywords ?? [], ...ext.examples ?? []].join(" ")), EXT_FIELD_WEIGHTS.keywords);
    addPostings(extPostings, extFrequency, i, idTokens(`${ext.name} ${extensionKeySegments(ext)}`), EXT_FIELD_WEIGHTS.name);
    addPostings(extPostings, extFrequency, i, textTokens(`${ext.description ?? ""} ${ext.summary ?? ""} ${ext.guide ?? ""}`), EXT_FIELD_WEIGHTS.description);
  });
  const toolPostings = /* @__PURE__ */ new Map();
  const toolFrequency = /* @__PURE__ */ new Map();
  const docs = tools.map((tool, i) => {
    addPostings(toolPostings, toolFrequency, i, idTokens(`${tool.name} ${tool.chatName}`), TOOL_FIELD_WEIGHTS.name);
    addPostings(toolPostings, toolFrequency, i, textTokens([...tool.keywords ?? [], ...tool.examples ?? []].join(" ")), TOOL_FIELD_WEIGHTS.keywords);
    const schema = tool.validationParameters ?? tool.parameters;
    addPostings(toolPostings, toolFrequency, i, textTokens(safeEnumStrings(schema).join(" ")), TOOL_FIELD_WEIGHTS.enums);
    addPostings(toolPostings, toolFrequency, i, textTokens(tool.description), TOOL_FIELD_WEIGHTS.description);
    const paramKeys = Object.keys(isPlainObject2(schema?.properties) ? schema.properties : {});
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
  const docsByExt = /* @__PURE__ */ new Map();
  docs.forEach((doc, i) => {
    if (!docsByExt.has(doc.ext)) docsByExt.set(doc.ext, []);
    docsByExt.get(doc.ext).push(i);
  });
  return { docs, toolPostings, extPostings, toolIdf, extIdf, docsByExt, shortAllow };
}
function queryTokens(catalog, text) {
  const all = tokenize(text, { shortAllow: catalog?.searchIndex?.shortAllow ?? null });
  if (all.length <= MAX_QUERY_TOKENS) return all;
  return [...all.slice(0, MAX_QUERY_HEAD_TOKENS), ...all.slice(-MAX_QUERY_TAIL_TOKENS)];
}
function scoreDocs(index, tokens, { genericFull = false, docFilter = null, promote = null } = {}) {
  const totals = /* @__PURE__ */ new Map();
  const present = new Set(tokens);
  for (const token of tokens) {
    const terms = [{
      token,
      weight: 1,
      generic: GENERIC_TOKENS.has(token) && !promote?.has(token),
      specific: !GENERIC_TOKENS.has(token)
    }];
    for (const alias of aliasesFor(token)) {
      if (present.has(alias.token)) continue;
      const generic = alias.generic || GENERIC_TOKENS.has(alias.token);
      terms.push({
        token: alias.token,
        weight: alias.weight,
        generic: generic && !promote?.has(alias.token),
        specific: !generic
      });
    }
    const best = /* @__PURE__ */ new Map();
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
function rankTools(catalog, text, { includeDisabled = false } = {}) {
  const tokens = queryTokens(catalog, text);
  if (tokens.length === 0 || !catalog?.searchIndex) return [];
  return scoreDocs(catalog.searchIndex, tokens, {
    docFilter: includeDisabled ? null : (doc) => !doc.tool.disabled
  });
}
function assignChatNames(tools, reservedNames) {
  const used = new Set(reservedNames);
  for (const tool of tools) {
    const base = sanitizeNamePart(tool.name).slice(0, 64);
    let candidate = base;
    if (!CHAT_TOOL_NAME_RE.test(candidate) || used.has(candidate)) {
      const prefix = sanitizeNamePart(
        tool.native ? lastPathSegment(tool.extensionKey.slice(NATIVE_KEY_PREFIX.length)) : tool.extensionKey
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
    keywords: [.../* @__PURE__ */ new Set([...stringList(ext.keywords), ...stringList(meta.keywords)])],
    examples: [.../* @__PURE__ */ new Set([...stringList(ext.examples), ...stringList(meta.examples)])]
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
    order
  };
}
function buildChatCatalog({
  registryExtensions = [],
  nativeExtensions = [],
  nativeMeta = [],
  extensionAPI,
  reservedNames = []
} = {}) {
  const extensions = [];
  const tools = [];
  const disabledTools = [];
  const everyTool = [];
  const nativeList = (Array.isArray(nativeExtensions) ? nativeExtensions : []).filter(Boolean);
  const natives = nativeList.map((ext) => mergeNativeMeta(ext, findNativeMeta(nativeMeta, ext, nativeList)));
  for (const ext of [...Array.isArray(registryExtensions) ? registryExtensions : [], ...natives]) {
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
      disabledTools: []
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
  const aliases = /* @__PURE__ */ new Map();
  for (const tool of tools) {
    if (!reservedSet.has(tool.id)) aliases.set(tool.id, tool);
    if (!reservedSet.has(tool.name) && !aliases.has(tool.name)) aliases.set(tool.name, tool);
  }
  const disabledByName = /* @__PURE__ */ new Map();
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
      tool.chatName,
      tool.id,
      tool.readOnly,
      tool.destructive,
      tool.confirm,
      tool.description,
      tool.keywords,
      tool.examples,
      tool.parameters,
      tool.validationParameters
    ]),
    ext.writeEnabled,
    ext.disabledTools.map((tool) => [tool.chatName, tool.id, tool.destructive, tool.confirm])
  ]));
  return {
    extensions,
    tools,
    disabledTools,
    byName,
    aliases,
    disabledByName,
    signature,
    searchIndex: buildSearchIndex(extensions, everyTool)
  };
}
function emptyChatCatalog() {
  return buildChatCatalog({});
}
function writeSettingName(extensionName) {
  return `${extensionName} — allow writing tools`;
}
function findDisabledTool(catalog, name) {
  const clean = String(name ?? "").trim().replace(/\*$/, "");
  return catalog?.disabledByName?.get(clean) ?? null;
}
function indexToolNames(tools, limit) {
  const shown = tools.slice(0, limit).map((tool) => tool.readOnly ? tool.chatName : `${tool.chatName}*`);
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
      `(${ext.hiddenWriteCount} write tool${ext.hiddenWriteCount === 1 ? "" : "s"} switched off, e.g. ${sample} — ask the user to enable "${writeSettingName(ext.name)}" in Roam Settings → Tool Hub)`
    );
  }
  const toolText = tools.length > 0 ? indexToolNames(tools, perExtension) : "none callable";
  lines.push(`  Tools: ${toolText}${notes.length ? ` ${notes.join(" ")}` : ""}`);
  if (!compact && ext.guide) {
    const lead = clipWords(firstSentence2(ext.guide), 200);
    if (lead) lines.push(`  How it works: ${lead}`);
  }
  return lines.join("\n");
}
var joinedLength = (parts) => parts.reduce((sum, part) => sum + part.length, 0) + Math.max(0, parts.length - 1);
function moreExtensionsLine(count) {
  return `- ...and ${count} more extension${count === 1 ? "" : "s"} (call ${FIND_TOOL_NAME} with load: false to list all).`;
}
function fitExtensionBlocks(extensions, access, budget) {
  const total = extensions.reduce((sum, ext) => sum + ext.tools.filter((tool) => isToolAllowed(tool, access)).length, 0);
  let perExtension = total > MAX_INDEX_NAMES_TOTAL ? Math.max(6, Math.floor(MAX_INDEX_NAMES_TOTAL / extensions.length)) : MAX_INDEX_NAMES_PER_EXTENSION;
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
function fitGuides(guides, budget) {
  const title = "Notes from the extensions whose tools you have loaded:";
  const room = budget - title.length - 2;
  if (guides.length === 0 || room < 60) return [];
  const shown = guides.slice(0, MAX_ACTIVE_GUIDES);
  const perGuide = Math.floor(room / shown.length) - 1;
  if (perGuide < 40) return [];
  return ["", title, ...shown.map((guide) => clipWords(`- ${guide}`, perGuide))];
}
function renderIndexSection(catalog, {
  access = "edit",
  loadedNames = [],
  activeExtensions = [],
  turnHint = "",
  maxChars = MAX_INDEX_SECTION_CHARS
} = {}) {
  const extensions = (catalog?.extensions ?? []).filter((ext) => ext.tools.some((tool) => isToolAllowed(tool, access)) || ext.disabledTools.length > 0 || ext.tools.length > 0);
  if (extensions.length === 0) return void 0;
  const header = [
    "Extension tools. The person installed these Roam extensions and switched their tools on for you. They are supplied Roam tools, part of your normal toolset here, not outside apps or plugins.",
    ""
  ];
  const rules = [
    "",
    "A name marked * changes the graph.",
    "When a request touches something one of these extensions manages, use its tools; do not write its block format by hand and do not tell the person to do it in the extension's own interface.",
    `A tool that is already in your tool list can be called directly. To use any other, first call ${FIND_TOOL_NAME} with its names from the lists above, or with a few words describing the task; the tools are then added to your tool list for your next step. If you need one in this same step, call ${RUN_TOOL_NAME} with {"name", "args"} instead; prefer direct calls when the tool is already in your list.`,
    "Tools are put in your list by matching words in the person's message, so a tool being there does not mean it is wanted. Use one only when the request is really about what that extension manages.",
    "When a needed tool is switched off, tell the person the exact Tool Hub setting to turn on instead of saying it cannot be done.",
    "When no extension tool covers the request, say so plainly and use normal Roam blocks.",
    'On a follow-up ("make it wider", "sort it too"), keep using the extension you just used.',
    "Undo a change only when a tool offers it; otherwise explain what changed."
  ];
  if (access === "read") rules.push("This chat is read-only, so only tools that read are listed.");
  const fixed = joinedLength([...header, ...rules]) + 1;
  const blocks = fitExtensionBlocks(extensions, access, maxChars - fixed - INDEX_DYNAMIC_RESERVE);
  const staticText = [...header, ...blocks, ...rules].join("\n");
  let hint = String(turnHint ?? "").trim();
  const hintRoom = maxChars - staticText.length - 2 - "For this message: ".length;
  if (hint && hint.length > hintRoom) hint = clipWords(hint, Math.max(0, hintRoom));
  const hintLines = hint ? ["", `For this message: ${hint}`] : [];
  const hintLength = hintLines.length ? joinedLength(hintLines) + 1 : 0;
  const loaded = new Set(loadedNames);
  const active = new Set(activeExtensions);
  const guides = extensions.filter((ext) => ext.guide && (active.has(ext.key) || ext.tools.some((tool) => loaded.has(tool.chatName)))).map((ext) => `${ext.name}: ${ext.guide}`);
  const guideBudget = Math.min(MAX_INDEX_GUIDES_CHARS, maxChars - staticText.length - hintLength - 1);
  const guideLines = fitGuides(guides, guideBudget);
  return [staticText, ...guideLines, ...hintLines].join("\n");
}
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
    return tool.readOnly ? rank === 2 ? 0 : rank === 1 ? 1 : 2 : 3;
  }
  return 0;
}
function adjustForIntent(rows, catalog, { readIntent, writeIntent, destructiveIntent = false }) {
  const hasReads = new Set(catalog.tools.filter((tool) => tool.readOnly).map((tool) => tool.extensionKey));
  return rows.map((row) => {
    let { score } = row;
    if (!row.tool.readOnly) {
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
    const present = catalog.tools.filter((tool) => tool.extensionKey === extensionKey && tool.readOnly && (pickedNames.has(tool.chatName) || skip.has(tool.chatName)));
    const hasLocator = present.some((tool) => companionRank(tool) === 2);
    const hasReader = present.some((tool) => companionRank(tool) === 1);
    const candidates = catalog.tools.filter((tool) => tool.extensionKey === extensionKey && tool.readOnly && !pickedNames.has(tool.chatName) && !skip.has(tool.chatName)).map((tool) => ({ tool, rank: companionRank(tool) })).filter((row) => row.rank > 0);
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
function eligibleForPreload(row, { access, destructiveIntent, bulkIntent = false, wantsTemplate }) {
  return isToolAllowed(row.tool, access) && (!row.tool.destructive || destructiveIntent || bulkIntent && isBulkOnlyDestructive(row.tool)) && (!isTemplateTool(row.tool) || wantsTemplate);
}
function topMatchSummary(rows) {
  return rows.slice(0, 5).map((row) => ({
    name: row.tool.chatName,
    extension: row.tool.extensionName,
    score: Math.round(row.score * 100) / 100,
    ...row.tool.disabled ? { disabled: true } : {}
  }));
}
function suggestToolsWithHints(catalog, text, {
  access = "edit",
  exclude = [],
  max = MAX_PRELOAD,
  activeExtensions = []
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
  const promote = destructiveIntent ? DESTRUCTIVE_INTENT_STEMS : null;
  const raw = scoreDocs(catalog.searchIndex, tokens, { promote });
  const rawScore = new Map(raw.map((row) => [row.tool, row.score]));
  const scored = adjustForIntent(raw, catalog, { readIntent, writeIntent, destructiveIntent });
  const ranked = scored.filter((row) => !row.tool.disabled && row.specific && eligibleForPreload(row, filters));
  const relevance = /* @__PURE__ */ new Map();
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
    if (bestDisabled && bestDisabled.score >= PRELOAD_MIN_SCORE && (!enabledClear || writeIntent && bestDisabled.score > bestEnabled.score)) {
      const ext = catalog.extensions.find((row) => row.key === bestDisabled.tool.extensionKey);
      const extensionName = ext?.name ?? bestDisabled.tool.extensionName;
      disabledMatch = {
        extensionKey: bestDisabled.tool.extensionKey,
        extensionName,
        tools: disabledRows.filter((row) => row.tool.extensionKey === bestDisabled.tool.extensionKey && row.score >= bestDisabled.score * PRELOAD_RELATIVE_SCORE).slice(0, 3).map((row) => row.tool.chatName),
        settingName: writeSettingName(extensionName)
      };
    }
  }
  if (disabledMatch) {
    return { tools: [], disabledMatch, topMatches, tokens, mode: "disabled" };
  }
  if (ranked.length > 0 && topRelevance >= PRELOAD_MIN_SCORE) {
    const groups = /* @__PURE__ */ new Map();
    for (const row of ranked) {
      if (!groups.has(row.tool.extensionKey)) groups.set(row.tool.extensionKey, []);
      groups.get(row.tool.extensionKey).push(row);
    }
    const ordered = [...groups.entries()].sort((a, b) => relevance.get(b[0]) - relevance.get(a[0]) || b[1][0].score - a[1][0].score);
    const chosen = [ordered[0]];
    const second = ordered.slice(1).find(([key]) => relevance.get(key) >= Math.max(PRELOAD_MIN_SCORE, topRelevance * SECOND_EXTENSION_RELATIVE));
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
      mode: "global"
    };
  }
  const active = new Set(Array.isArray(activeExtensions) ? activeExtensions : []);
  if (active.size > 0 && isFollowUpPrompt(text)) {
    const followRows = adjustForIntent(
      scoreDocs(catalog.searchIndex, tokens, {
        genericFull: true,
        promote,
        docFilter: (doc) => !doc.tool.disabled && active.has(doc.tool.extensionKey)
      }),
      catalog,
      { readIntent, writeIntent, destructiveIntent }
    ).filter((row) => eligibleForPreload(row, filters));
    const floor = PRELOAD_MIN_SCORE * FOLLOW_UP_FLOOR_FACTOR;
    if (followRows.length > 0 && followRows[0].score >= floor) {
      const cutoff = Math.max(floor, followRows[0].score * PRELOAD_RELATIVE_SCORE);
      const picks = orderTies(followRows.filter((row) => row.score >= cutoff), intent).slice(0, Math.min(MAX_FOLLOW_UP_TOOLS, max)).map((row) => row.tool).filter((tool) => !skip.has(tool.chatName));
      return { tools: picks, disabledMatch, topMatches: topMatchSummary(followRows), tokens, mode: "follow-up" };
    }
  }
  return { tools: [], disabledMatch, topMatches, tokens, mode: disabledMatch ? "disabled" : "none" };
}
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
    enable_setting: `${writeSettingName(tool.extensionName)} (Roam Settings → Tool Hub)`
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
      tools: callable.length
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
function findExtensionTools(rawArgs, { catalog, access = "edit", guidesSent = /* @__PURE__ */ new Set(), offered = null } = {}) {
  let args = rawArgs;
  try {
    args = coerceArgsToSchema(rawArgs ?? {}, FIND_TOOL_PARAMETERS).value;
  } catch {
    args = rawArgs;
  }
  if (!isPlainObject2(args)) args = {};
  const rawNames = typeof args.names === "string" ? [args.names] : args.names;
  const requestedNames = Array.isArray(rawNames) ? rawNames.filter((name) => typeof name === "string" && name.trim()).map((name) => name.trim()) : [];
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
        note: `Directory only; nothing was loaded. Call ${FIND_TOOL_NAME} with names, a query or an extension to load tools.`
      },
      load: []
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
      } else if (!loadWanted || offeredSet && !offeredSet.has(tool.chatName)) {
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
        candidates = catalog.tools.filter((tool) => `${tool.chatName} ${tool.extensionName} ${tool.description}`.toLowerCase().includes(needle));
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
      params: safeSummary(tool.validationParameters ?? tool.parameters)
    }))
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
        params: safeSummary(row.tool.validationParameters ?? row.tool.parameters)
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
  const disabledNote = disabled.length > 0 ? ` Some matching writing tools are switched off; tell the person to turn on ${[...new Set(disabled.map((row) => `"${writeSettingName(row.extension)}"`))].join(", ")} in Roam Settings → Tool Hub.` : "";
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
var FIND_TOOL_DESCRIPTION = "Load tools from the person's installed Roam extensions into your tool list. Pass `names` (exact names from the extension tools list in your instructions) or `query` (a few words about the task), optionally `extension` to stay inside one extension. Pass load:false to browse extensions and tool summaries without loading. Returns each tool's description and parameters; loaded tools are callable from your next step.";
var FIND_TOOL_PARAMETERS = Object.freeze({
  type: "object",
  properties: {
    names: {
      type: "array",
      items: { type: "string" },
      maxItems: MAX_LOAD_LIMIT,
      description: "Exact tool names to load."
    },
    query: { type: "string", description: "A few words about the task, used when you do not know the names." },
    extension: { type: "string", description: "Limit the search to one extension, by name." },
    limit: {
      type: "integer",
      minimum: 1,
      maximum: MAX_LOAD_LIMIT,
      description: `How many tools a search may load (default ${DEFAULT_LOAD_LIMIT}).`
    },
    load: {
      type: "boolean",
      description: "When false, browse extensions and tool summaries without loading schemas into your tool list (default true)."
    },
    include_guide: {
      type: "boolean",
      description: "Include extension guides in the response even if shown earlier in this conversation."
    },
    offset: {
      type: "integer",
      minimum: 0,
      description: "Skip the first N matching tools when paging through a large extension."
    }
  },
  additionalProperties: false
});
var RUN_TOOL_DESCRIPTION = `Run one extension tool by name right now, even when it is not in your tool list yet. Pass \`name\` (a tool name from the extension tools list or from ${FIND_TOOL_NAME}) and \`args\` (that tool's arguments). Prefer calling a tool directly when it is already in your tool list. Writing tools still ask the person first.`;
var RUN_TOOL_PARAMETERS = Object.freeze({
  type: "object",
  properties: {
    name: { type: "string", description: "The extension tool's name." },
    args: { type: "object", description: "The tool's arguments, as its parameters describe." }
  },
  required: ["name"],
  additionalProperties: false
});

// src/hub-tools.js
var HUB_TOOL_NAMES = Object.freeze([
  "list_extensions",
  "find_tools",
  "describe_tools",
  "run_read_tool",
  "run_tool"
]);
function formatError(error) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
function buildTruncatedEnvelope(toolId, serialized, previewLen, maxChars) {
  const preview = safeSlice(serialized, previewLen);
  return {
    tool: toolId,
    truncated: true,
    originalChars: serialized.length,
    maxChars,
    note: `Result truncated from ${serialized.length} to ${preview.length} characters.`,
    resultPreview: preview
  };
}
function finalizeToolResult(toolId, rawResult, maxChars = MAX_RESULT_CHARS) {
  const normalized = rawResult === void 0 ? null : rawResult;
  let serialized;
  try {
    serialized = JSON.stringify(normalized);
  } catch (error) {
    return {
      tool: toolId,
      code: "serialization-error",
      error: `Tool "${toolId}" returned a non-JSON-serializable value: ${formatError(error)}`
    };
  }
  if (serialized === void 0) {
    return { tool: toolId, result: null };
  }
  const fullEnvelope = { tool: toolId, result: normalized };
  if (JSON.stringify(fullEnvelope).length <= maxChars) {
    return fullEnvelope;
  }
  const emptyEnvelope = buildTruncatedEnvelope(toolId, serialized, 0, maxChars);
  if (JSON.stringify(emptyEnvelope).length > maxChars) {
    return buildTruncatedEnvelope(toolId, serialized, Math.max(0, maxChars), maxChars);
  }
  let lo = 0;
  let hi = Math.min(serialized.length, maxChars);
  let best = emptyEnvelope;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = buildTruncatedEnvelope(toolId, serialized, mid, maxChars);
    if (JSON.stringify(candidate).length <= maxChars) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
async function invokeWithAttribution(tool, args, context) {
  let pending;
  if (typeof context?.asTokenUser === "function") {
    pending = context.asTokenUser(() => tool.execute(args, context));
  } else {
    pending = tool.execute(args, context);
  }
  return await pending;
}
function safeEnumStrings2(schema) {
  try {
    return extractSchemaEnumStrings(schema);
  } catch {
    return [];
  }
}
function matchesQuery(tool, query, ext) {
  const tokens = String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    tool.id,
    tool.name,
    tool.extensionKey,
    tool.extensionName,
    tool.description,
    ...Array.isArray(tool.keywords) ? tool.keywords : [],
    ext?.description || "",
    ext?.guide || "",
    ...Array.isArray(ext?.keywords) ? ext.keywords : [],
    ...safeEnumStrings2(tool.parameters)
  ].join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}
function safeSchemaSummary(schema) {
  try {
    return formatSchemaSummary(schema);
  } catch {
    return "(parameters unavailable)";
  }
}
function matchesExtensionFilter(ext, filter) {
  const needle = String(filter ?? "").trim().toLowerCase();
  if (!needle) return true;
  return ext.key.toLowerCase().includes(needle) || ext.name.toLowerCase().includes(needle);
}
function createHubTools({
  extensionAPI,
  getRegistry = defaultRegistryGetter,
  maxResultChars = MAX_RESULT_CHARS,
  onSnapshot
} = {}) {
  function getFreshSnapshot() {
    const snapshot = readRegistrySnapshot(getRegistry);
    try {
      onSnapshot?.(snapshot);
    } catch {
    }
    return snapshot;
  }
  function enabledExtensions(snapshot) {
    return snapshot.extensions.filter((ext) => isExtensionEnabled(extensionAPI, ext.key));
  }
  async function executeRegistryTool(args, context, { readOnlyOnly = false, surface = "mcp" } = {}) {
    const chat = surface === "chat";
    const toolId = typeof args?.tool === "string" ? args.tool.trim() : "";
    if (!toolId) {
      return { tool: toolId, code: "invalid-tool-id", error: "tool id (<extKey>/<toolName>) is required." };
    }
    const snapshot = getFreshSnapshot();
    const tool = snapshot.toolsById.get(toolId);
    if (!tool) {
      return {
        tool: toolId,
        code: "tool-not-found",
        error: chat ? `Tool "${toolId}" was not found. Call find_extension_tools to see available tools.` : `Tool "${toolId}" was not found. Call list_extensions or find_tools to see available tools.`
      };
    }
    if (!isExtensionEnabled(extensionAPI, tool.extensionKey)) {
      return {
        tool: toolId,
        code: "extension-disabled",
        error: chat ? `Extension "${tool.extensionName}" is disabled. Ask the user to enable "${tool.extensionName} — expose tools" in Roam Settings → Tool Hub.` : `Extension "${tool.extensionName}" (${tool.extensionKey}) is disabled in Tool Hub settings.`
      };
    }
    if (readOnlyOnly && !tool.readOnly) {
      return {
        tool: toolId,
        code: "read-only-required",
        error: chat ? "This conversation has read-only access to the graph." : `Tool "${toolId}" is not marked readOnly: true and cannot run through run_read_tool. Use run_tool on an edit-scoped connection if writing tools are allowed for ${tool.extensionKey}.`
      };
    }
    if (!readOnlyOnly && !tool.readOnly && !isExtensionWriteEnabled(extensionAPI, tool.extensionKey)) {
      return {
        tool: toolId,
        code: "write-disabled",
        error: chat ? `Writing tools are switched off for "${tool.extensionName}". Tell the user to turn on "${tool.extensionName} — allow writing tools" in Roam Settings → Tool Hub.` : `Writing tools are disabled for "${tool.extensionName}" (${tool.extensionKey}). Enable "${tool.extensionName} — allow writing tools" in Tool Hub settings to run "${toolId}".`
      };
    }
    const rawToolArgs = args?.args === void 0 ? {} : args.args;
    let toolArgs;
    let coerced;
    try {
      ({ value: toolArgs, coerced } = coerceArgsToSchema(rawToolArgs, tool.parameters));
    } catch (error) {
      return {
        tool: toolId,
        code: "schema-error",
        error: `Parameter schema for "${toolId}" could not be applied: ${formatError(error)}`
      };
    }
    if (!isPlainObject(toolArgs)) {
      const expectedParams = safeSchemaSummary(tool.parameters);
      return {
        tool: toolId,
        code: "validation-failed",
        error: `Invalid arguments for "${toolId}": args must be a plain object. Expected parameters: ${expectedParams}`,
        expectedParams
      };
    }
    let validation;
    try {
      validation = validateAgainstSchema(toolArgs, tool.parameters);
    } catch (error) {
      return {
        tool: toolId,
        code: "schema-error",
        error: `Parameter schema for "${toolId}" could not be validated: ${formatError(error)}`
      };
    }
    if (!validation.valid) {
      const expectedParams = safeSchemaSummary(tool.parameters);
      return {
        tool: toolId,
        code: "validation-failed",
        error: `Arguments failed schema validation for "${toolId}": ${validation.errors.join("; ")}. Expected parameters: ${expectedParams}`,
        validationErrors: validation.errors,
        expectedParams
      };
    }
    let envelope;
    try {
      const rawResult = await invokeWithAttribution(tool, toolArgs, context);
      envelope = finalizeToolResult(toolId, rawResult, maxResultChars);
    } catch (error) {
      return {
        tool: toolId,
        code: "execution-error",
        error: `Tool "${toolId}" threw an error: ${formatError(error)}`
      };
    }
    if (coerced.length > 0 && envelope && typeof envelope === "object" && !envelope.code) {
      envelope.coerced = coerced;
    }
    return envelope;
  }
  const list_extensions = {
    name: "list_extensions",
    scope: "read",
    description: "List enabled extensions in window.RoamExtensionTools with tool counts and summaries. Start here or with find_tools, then call describe_tools before running a tool.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    },
    handler() {
      const snapshot = getFreshSnapshot();
      const enabled = enabledExtensions(snapshot);
      let totalTools = 0;
      const extensions = enabled.map((ext) => {
        totalTools += ext.toolCount;
        const row = {
          key: ext.key,
          name: ext.name,
          toolCount: ext.toolCount,
          readCount: ext.readCount,
          writeCount: ext.writeCount,
          writeEnabled: isExtensionWriteEnabled(extensionAPI, ext.key),
          summary: ext.summary
        };
        if (ext.version) row.version = ext.version;
        if (ext.guide) row.guide = ext.guide;
        return row;
      });
      return {
        extensions,
        totalExtensions: extensions.length,
        totalTools
      };
    }
  };
  const find_tools = {
    name: "find_tools",
    scope: "read",
    description: "Search enabled extension tools by extension or query (no schemas). Call describe_tools on 1-5 returned ids before calling run_read_tool or run_tool.",
    inputSchema: {
      type: "object",
      properties: {
        extension: {
          type: "string",
          description: "Optional extension key or name substring filter."
        },
        query: {
          type: "string",
          description: "Optional keywords matched against tool names, descriptions, keywords, enum values, and extension guides."
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_FIND_LIMIT,
          description: `Max tools to return (1-${MAX_FIND_LIMIT}, default ${DEFAULT_FIND_LIMIT}).`
        }
      },
      additionalProperties: false
    },
    handler(args = {}) {
      const snapshot = getFreshSnapshot();
      const enabled = enabledExtensions(snapshot);
      const rawLimit = args?.limit;
      const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(MAX_FIND_LIMIT, rawLimit)) : DEFAULT_FIND_LIMIT;
      const matched = [];
      for (const ext of enabled) {
        if (args?.extension && !matchesExtensionFilter(ext, args.extension)) continue;
        const writeEnabled = isExtensionWriteEnabled(extensionAPI, ext.key);
        for (const tool of ext.tools) {
          if (args?.query && !matchesQuery(tool, args.query, ext)) continue;
          matched.push({
            id: tool.id,
            extension: ext.key,
            extensionName: ext.name,
            name: tool.name,
            description: tool.shortDescription,
            readOnly: tool.readOnly,
            writeEnabled
          });
        }
      }
      const slice = matched.slice(0, limit);
      const response = {
        tools: slice,
        totalMatched: matched.length,
        truncated: matched.length > slice.length
      };
      const guides = {};
      for (const row of slice) {
        const ext = enabled.find((candidate) => candidate.key === row.extension);
        if (ext?.guide) guides[ext.key] = ext.guide;
      }
      if (Object.keys(guides).length > 0) response.guides = guides;
      return response;
    }
  };
  const describe_tools = {
    name: "describe_tools",
    scope: "read",
    description: "Return full descriptions and parameter schemas for 1-5 tool ids (<extKey>/<toolName>) from list_extensions or find_tools. Call before run_read_tool or run_tool.",
    inputSchema: {
      type: "object",
      properties: {
        tools: {
          type: "array",
          minItems: 1,
          maxItems: MAX_DESCRIBE_TOOLS,
          items: { type: "string" },
          description: `1 to ${MAX_DESCRIBE_TOOLS} tool ids (<extKey>/<toolName>).`
        }
      },
      required: ["tools"],
      additionalProperties: false
    },
    handler(args = {}) {
      const requested = args?.tools;
      if (!Array.isArray(requested) || requested.length < 1 || requested.length > MAX_DESCRIBE_TOOLS) {
        return {
          error: `tools must be an array of 1 to ${MAX_DESCRIBE_TOOLS} tool ids.`
        };
      }
      const snapshot = getFreshSnapshot();
      const tools = [];
      const errors = [];
      for (const rawId of requested) {
        const id = typeof rawId === "string" ? rawId.trim() : "";
        if (!id) {
          errors.push({ id: String(rawId ?? ""), error: "Tool id must be a non-empty string." });
          continue;
        }
        const tool = snapshot.toolsById.get(id);
        if (!tool) {
          errors.push({ id, error: "Tool not found." });
          continue;
        }
        if (!isExtensionEnabled(extensionAPI, tool.extensionKey)) {
          errors.push({ id, error: `Extension "${tool.extensionName}" (${tool.extensionKey}) is disabled.` });
          continue;
        }
        let safeParameters = tool.parameters;
        try {
          const serialized = JSON.stringify(tool.parameters);
          if (serialized && serialized.length > maxResultChars) {
            safeParameters = {
              _truncated: true,
              note: `Parameter schema exceeded ${maxResultChars} chars and was omitted.`
            };
          }
        } catch {
          safeParameters = {
            _serializationError: true,
            note: "Parameter schema was not JSON-serializable."
          };
        }
        tools.push({
          id: tool.id,
          extension: tool.extensionKey,
          extensionName: tool.extensionName,
          name: tool.name,
          description: tool.description,
          readOnly: tool.readOnly,
          writeEnabled: isExtensionWriteEnabled(extensionAPI, tool.extensionKey),
          paramsSummary: safeSchemaSummary(tool.parameters),
          parameters: safeParameters
        });
      }
      const response = { tools };
      const guides = {};
      for (const row of tools) {
        const guide = snapshot.byKey.get(row.extension)?.guide;
        if (guide) guides[row.extension] = guide;
      }
      if (Object.keys(guides).length > 0) response.guides = guides;
      if (errors.length > 0) response.errors = errors;
      return response;
    }
  };
  const run_read_tool = {
    name: "run_read_tool",
    scope: "read",
    description: "Run one read-only extension tool (<extKey>/<toolName>). Call describe_tools first to inspect its parameters. Refuses non-read-only tools.",
    inputSchema: {
      type: "object",
      properties: {
        tool: {
          type: "string",
          description: "Tool id (<extKey>/<toolName>)."
        },
        args: {
          type: "object",
          description: "Tool arguments matching describe_tools parameters."
        }
      },
      required: ["tool"],
      additionalProperties: false
    },
    handler(args, context) {
      return executeRegistryTool(args, context, { readOnlyOnly: true });
    }
  };
  const run_tool = {
    name: "run_tool",
    scope: "edit",
    description: "Run one enabled extension tool (<extKey>/<toolName>), including writing tools when allowed in settings. Call describe_tools first to inspect its parameters.",
    inputSchema: {
      type: "object",
      properties: {
        tool: {
          type: "string",
          description: "Tool id (<extKey>/<toolName>)."
        },
        args: {
          type: "object",
          description: "Tool arguments matching describe_tools parameters."
        }
      },
      required: ["tool"],
      additionalProperties: false
    },
    handler(args, context) {
      return executeRegistryTool(args, context, { readOnlyOnly: false });
    },
    /**
     * Same gates as handler, with error wording for the given surface ("mcp" or "chat").
     * Options: { surface = "mcp", readOnlyOnly = false }.
     */
    executeForSurface(args, context, { surface = "mcp", readOnlyOnly = false } = {}) {
      return executeRegistryTool(args, context, { readOnlyOnly, surface });
    }
  };
  return [list_extensions, find_tools, describe_tools, run_read_tool, run_tool];
}
function registerHubTools(extensionAPI, tools) {
  const ai = extensionAPI?.ai;
  if (typeof ai?.addTool !== "function") {
    console.warn(`${LOG_PREFIX} extensionAPI.ai.addTool is unavailable in this Roam version.`);
    return () => {
    };
  }
  const registered = [];
  const removeRegistered = () => {
    for (const name of registered.splice(0).reverse()) {
      try {
        ai.removeTool?.({ name });
      } catch {
      }
    }
  };
  try {
    for (const tool of tools) {
      ai.addTool({
        name: tool.name,
        description: tool.description,
        scope: tool.scope,
        inputSchema: tool.inputSchema,
        handler: tool.handler
      });
      registered.push(tool.name);
    }
  } catch (error) {
    removeRegistered();
    throw error;
  }
  return removeRegistered;
}

// src/chat-bridge.js
var CHAT_BRIDGE_STATE_KEY = "__roamToolHubChatBridge";
var CHAT_EXTENSION_NAME = "tool-hub";
var CHAT_SECTION_KEY = "toolhub";
var RUNTIME_GLOBAL = "PiHarness";
var ROAM_EXTENSION_NAME = "roam";
var ROAM_CHAT_MARKER_TOOLS = ["get_page", "search"];
var NATIVE_TOOLS_TTL_MS = 15e3;
var NATIVE_TOOLS_TIMEOUT_MS = 4e3;
var NATIVE_TOOLS_TURN_WAIT_MS = 1500;
var DISCOVERY_TIMEOUT_MS = 1e4;
var MAX_LOADED_PER_CONVERSATION = 24;
var MAX_TRACKED_CONVERSATIONS = 200;
var MAX_TRACKED_REGISTRIES = 4;
var MAX_TRACE_ENTRIES = 50;
var MAX_ACTIVE_EXTENSIONS = 4;
var PRUNE_LOADED_ABOVE = 12;
var PRUNE_IDLE_TURNS = 4;
var BLOCK_RUN_UID_RE = /user-authored Roam block with UID `([^`\s]{6,40})`/;
var READ_ONLY_MESSAGE = "This conversation has read-only access to the graph.";
var CONFIRM_TOKEN_TTL_MS = 3e4;
var MAX_CONFIRM_KEYS = 200;
var MAX_TRACE_TOKENS = 16;
var NO_CONVERSATION = "__none__";
function isPlainObject3(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === "string" ? error : String(error);
}
function canonicalJson(value) {
  const seen = /* @__PURE__ */ new Set();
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
        if (child === void 0 || typeof child === "function" || typeof child === "symbol") continue;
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
function needsConfirmation(entry) {
  return Boolean(entry) && (!entry.readOnly || entry.confirm === "always");
}
function toolSchema(entry) {
  return entry.validationParameters ?? entry.parameters;
}
function normalizeToolArgs(entry, rawArgs) {
  const args = rawArgs === void 0 || rawArgs === null ? {} : rawArgs;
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
  return content.map((part) => typeof part === "string" ? part : part?.type === "text" && typeof part.text === "string" ? part.text : "").filter(Boolean).join("\n");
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
function checkRuntimeShape(runtime) {
  const durable = runtime?.durable;
  const needed = [
    [durable?.createRegistry, "durable.createRegistry"],
    [durable?.defineExtension, "durable.defineExtension"],
    [durable?.section, "durable.section"],
    [durable?.hook, "durable.hook"],
    [durable?.Harness?.open, "durable.Harness.open"],
    [durable?.MemoryStorage, "durable.MemoryStorage"],
    [runtime?.createModels, "createModels"]
  ];
  for (const [value, label] of needed) {
    if (typeof value !== "function") return `${label} is missing`;
  }
  if (typeof durable.ToolTask?.definition?.name !== "string") return "durable.ToolTask is missing";
  if (durable.BACKGROUND_CONTEXT === void 0 || durable.BACKGROUND_CONTEXT === null) {
    return "durable.BACKGROUND_CONTEXT is missing";
  }
  return null;
}
function pageState(win) {
  let state = win[CHAT_BRIDGE_STATE_KEY];
  if (!state || typeof state !== "object") {
    state = {
      impl: null,
      registries: /* @__PURE__ */ new Set(),
      installed: /* @__PURE__ */ new WeakMap(),
      conversations: /* @__PURE__ */ new Map(),
      patches: null,
      trap: null,
      status: { phase: "off" },
      trace: []
    };
    Object.defineProperty(win, CHAT_BRIDGE_STATE_KEY, {
      value: state,
      configurable: true,
      enumerable: false,
      writable: true
    });
  }
  if (!Array.isArray(state.trace)) state.trace = [];
  return state;
}
function createChatBridge({
  windowRef = globalThis.window,
  extensionAPI,
  getRegistrySnapshot,
  getNativeTools: getNativeTools2 = async () => [],
  runRegistryTool,
  callNativeTool,
  confirmWrite,
  isAutoLoadEnabled = () => true,
  isChatAutoApproved: isChatAutoApproved2 = () => false,
  readBlockText: readBlockText2 = () => "",
  onStatus,
  maxResultChars = MAX_RESULT_CHARS,
  nativeToolsTimeoutMs = NATIVE_TOOLS_TIMEOUT_MS,
  nativeToolsTtlMs = NATIVE_TOOLS_TTL_MS,
  nativeToolsTurnWaitMs = NATIVE_TOOLS_TURN_WAIT_MS,
  logger = console
} = {}) {
  const hasWindow = Boolean(windowRef);
  if (!hasWindow) windowRef = {};
  const state = pageState(windowRef);
  const instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let attached = false;
  let runtime = null;
  let catalog = emptyChatCatalog();
  let installedNames = /* @__PURE__ */ new Set();
  let refreshing = null;
  let nativeCache = { at: 0, tools: [], ready: false };
  let nativeRefreshing = null;
  const warned = /* @__PURE__ */ new Set();
  const confirmTokens = /* @__PURE__ */ new Map();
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
      updatedAt: Date.now()
    };
    try {
      onStatus?.(state.status);
    } catch {
    }
  }
  function fail(detail, error) {
    if (error) warnOnce(detail, error);
    setStatus({ phase: "failed", detail });
  }
  function newConversation() {
    return {
      access: void 0,
      loaded: /* @__PURE__ */ new Set(),
      guidesSent: /* @__PURE__ */ new Set(),
      offered: /* @__PURE__ */ new Set(),
      approved: /* @__PURE__ */ new Set(),
      probed: false,
      turnCount: 0,
      lastUsedTurn: /* @__PURE__ */ new Map(),
      loadedTurn: /* @__PURE__ */ new Map(),
      activeExtensions: [],
      turnHint: ""
    };
  }
  function upgradeConversation(conv) {
    if (!(conv.offered instanceof Set)) conv.offered = /* @__PURE__ */ new Set();
    if (!(conv.approved instanceof Set)) conv.approved = /* @__PURE__ */ new Set();
    if (!(conv.lastUsedTurn instanceof Map)) conv.lastUsedTurn = /* @__PURE__ */ new Map();
    if (!(conv.loadedTurn instanceof Map)) conv.loadedTurn = /* @__PURE__ */ new Map();
    if (!Array.isArray(conv.activeExtensions)) conv.activeExtensions = [];
    if (typeof conv.turnCount !== "number") conv.turnCount = 0;
    if (typeof conv.turnHint !== "string") conv.turnHint = "";
    return conv;
  }
  function conversationState(id) {
    if (id === void 0 || id === null) return newConversation();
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
    const conv = id === void 0 || id === null ? void 0 : state.conversations.get(id);
    return conv ? upgradeConversation(conv) : void 0;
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
    conv.activeExtensions = [entry.extensionKey, ...conv.activeExtensions.filter((key) => key !== entry.extensionKey)].slice(0, MAX_ACTIVE_EXTENSIONS);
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
    }
  }
  function applyCatalog(nativeTools, { force = false } = {}) {
    if (!attached) return;
    const snapshot = getRegistrySnapshot();
    const next = buildChatCatalog({
      registryExtensions: snapshot?.extensions ?? [],
      nativeExtensions: readNativeExtensions(nativeTools),
      nativeMeta: snapshot?.nativeMeta ?? [],
      extensionAPI
    });
    const changed = next.signature !== catalog.signature;
    if (changed) {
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
    const out = /* @__PURE__ */ new Map();
    for (const ext of source.extensions ?? []) {
      out.set(ext.key, canonicalJson([
        ext.writeEnabled,
        ext.hiddenWriteCount,
        ext.tools.map((tool) => [tool.id, tool.chatName, tool.readOnly, tool.destructive, tool.confirm, tool.validationParameters ?? tool.parameters]),
        ext.disabledTools.map((tool) => tool.id)
      ]));
    }
    return out;
  }
  function fetchNativeTools() {
    if (nativeRefreshing) return nativeRefreshing;
    nativeRefreshing = (async () => {
      try {
        const tools = await withTimeout(
          Promise.resolve().then(() => getNativeTools2()),
          nativeToolsTimeoutMs,
          "Reading native extension tools"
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
    if (refreshing) return force ? refreshing.then(() => attached ? refresh({ force }) : void 0) : refreshing;
    refreshing = (async () => {
      const native = await readNativeTools(force);
      if (!attached) return;
      applyCatalog(native, { force });
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }
  async function runFind(args, context) {
    stats.finds += 1;
    const conv = conversationState(context?.conversationId);
    const offered = new Set([...conv.offered].filter((name) => installedNames.has(name)));
    const { payload, load } = findExtensionTools(args, {
      catalog,
      access: conv.access ?? "edit",
      guidesSent: conv.guidesSent,
      offered
    });
    const usable = load.filter((name) => offered.has(name));
    rememberLoaded(conv, usable);
    record({
      kind: "find",
      conversationId: context?.conversationId ?? null,
      queryTokens: typeof args?.query === "string" ? queryTokens(catalog, args.query).slice(0, MAX_TRACE_TOKENS) : void 0,
      names: Array.isArray(args?.names) ? args.names.slice(0, 15) : void 0,
      loaded: usable,
      notLoaded: (payload.not_loaded ?? []).map((row) => row.name),
      disabled: (payload.disabled ?? []).map((row) => row.name)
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
  function liveCatalog() {
    try {
      const snapshot = getRegistrySnapshot();
      return buildChatCatalog({
        registryExtensions: snapshot?.extensions ?? [],
        nativeExtensions: readNativeExtensions(nativeCache.tools),
        nativeMeta: snapshot?.nativeMeta ?? [],
        extensionAPI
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
      expectedParams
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
    if (needsConfirmation(entry) && !consumeConfirmation(conversationId, entry, toolArgs)) {
      stats.blocked += 1;
      record({ kind: "call", conversationId: conversationId ?? null, name: entry.chatName, via, ok: false, code: "not-confirmed" });
      return textResult({ error: "This action was not confirmed.", code: "not-confirmed" }, true);
    }
    let raw;
    try {
      if (!isPlainObject3(toolArgs)) {
        raw = validationFailure(entry, "args must be a JSON object");
      } else if (entry.native) {
        const validation = validateAgainstSchema(toolArgs, toolSchema(entry));
        if (!validation.valid) {
          raw = validationFailure(entry, validation.errors.join("; "));
        } else {
          const response = await callNativeTool(entry.id, toolArgs);
          const result = isPlainObject3(response) && "result" in response ? response.result : response;
          raw = finalizeToolResult(entry.id, result, maxResultChars);
        }
      } else {
        raw = await runRegistryTool(entry.id, toolArgs, {
          source: "roam-chat",
          conversationId,
          abortSignal: extra?.abortSignal ?? context?.abortSignal
        });
      }
    } catch (error) {
      raw = { tool: entry.id, code: "execution-error", error: errorMessage(error) };
    }
    const failed = isPlainObject3(raw) && typeof raw.error === "string" && typeof raw.code === "string";
    record({
      kind: "call",
      conversationId: context?.conversationId ?? null,
      name: entry.chatName,
      via,
      ok: !failed,
      ...failed ? { code: raw.code } : {}
    });
    if (failed) {
      const body2 = { error: raw.error, code: raw.code };
      if (typeof raw.expectedParams === "string" && raw.expectedParams) body2.expectedParams = raw.expectedParams;
      return textResult(body2, true);
    }
    markUsed(conv, entry);
    const body = isPlainObject3(raw) && "result" in raw && raw.truncated !== true ? raw.result : raw;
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
    const name = isPlainObject3(request) && typeof request.name === "string" ? request.name.trim() : "";
    if (!name) {
      return textResult({
        error: `${RUN_TOOL_NAME} needs {"name": "<tool name>", "args": {...}}.`,
        code: "validation-failed",
        expectedParams: formatSchemaSummary(RUN_TOOL_PARAMETERS)
      }, true);
    }
    const target = resolveTarget(name);
    if (!target) {
      record({ kind: "call", conversationId: context?.conversationId ?? null, name, via: RUN_TOOL_NAME, ok: false, code: "tool-not-found" });
      return textResult({
        error: `No extension tool is named "${name}". Call ${FIND_TOOL_NAME} to see what is available.`,
        code: "tool-not-found"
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
      const mayRemember = !entry.destructive && entry.confirm !== "always" && Boolean(conv?.access);
      if (mayRemember && (isChatAutoApproved2(entry.extensionKey) || conv.approved?.has(entry.extensionKey))) {
        return void 0;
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
        signal
      });
      if (decision === "chat" && mayRemember) {
        if (!(conv.approved instanceof Set)) conv.approved = /* @__PURE__ */ new Set();
        conv.approved.add(entry.extensionKey);
        return void 0;
      }
      if (decision === "once") return void 0;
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
  async function confirmCall(entry, rawArgs, conversationId, signal) {
    if (!needsConfirmation(entry)) return void 0;
    const args = normalizeToolArgs(entry, rawArgs);
    const verdict = await gateWrite(entry, args, conversationId, signal);
    if (!verdict) grantConfirmation(conversationId, entry, args);
    return verdict;
  }
  async function beforeTool(call, task, context) {
    const name = call?.name;
    if (typeof name !== "string" || !installedNames.has(name)) return void 0;
    const conversationId = task?.conversationId ?? context?.conversationId;
    const signal = context?.abortSignal ?? task?.signal;
    if (name === RUN_TOOL_NAME) {
      const request = parseJsonObject(call.arguments);
      const innerName = isPlainObject3(request) && typeof request.name === "string" ? request.name.trim() : "";
      const target = innerName ? resolveTarget(innerName) : null;
      if (!target) return void 0;
      if (target.disabled) {
        stats.blocked += 1;
        record({ kind: "block", conversationId: conversationId ?? null, name: target.disabled.chatName, reason: "write-disabled" });
        return { block: disabledMessage(target.disabled) };
      }
      return confirmCall(target.entry, parseJsonObject(request.args), conversationId, signal);
    }
    const entry = catalog.byName.get(name);
    if (!entry) return void 0;
    return confirmCall(entry, call.arguments, conversationId, signal);
  }
  function renderSection(sectionContext) {
    try {
      const conv = peekConversation(sectionContext?.conversationId);
      return renderIndexSection(catalog, {
        access: conv?.access ?? "edit",
        loadedNames: conv ? [...conv.loaded] : [],
        activeExtensions: conv?.activeExtensions ?? [],
        turnHint: conv?.turnHint ?? ""
      });
    } catch (error) {
      warnOnce("rendering the prompt section failed", error);
      return void 0;
    }
  }
  function buildExtension(roamNames) {
    if (!runtime || roamNames.has(FIND_TOOL_NAME)) return null;
    if (catalog.tools.length === 0 && catalog.disabledTools.length === 0) return null;
    const durable = runtime.durable;
    const names = /* @__PURE__ */ new Set([FIND_TOOL_NAME]);
    const tools = [{
      name: FIND_TOOL_NAME,
      label: "Find extension tools",
      description: FIND_TOOL_DESCRIPTION,
      parameters: FIND_TOOL_PARAMETERS,
      executionMode: "parallel",
      replay: "safe",
      execute: (args, context) => runFind(args, context)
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
        outputLimits: { maxBytes: 24e4, maxLines: 6e4 },
        execute: (args, context, extra) => runDispatcher(args, context, extra)
      });
    }
    for (const entry of catalog.tools) {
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
        outputLimits: { maxBytes: 24e4, maxLines: 6e4 },
        execute: (args, context, extra) => runTool(entry.chatName, args, context, extra)
      });
    }
    return {
      names,
      extension: durable.defineExtension({
        name: CHAT_EXTENSION_NAME,
        tools,
        sections: [durable.section(CHAT_SECTION_KEY, renderSection)],
        hooks: [durable.hook(durable.ToolTask, { beforeTool })]
      })
    };
  }
  function installInto(registry) {
    if (!attached || !runtime) return;
    try {
      const roam = registry.snapshot()?.extension?.(ROAM_EXTENSION_NAME);
      if (!roam) return;
      const roamNames = new Set((roam.tools ?? []).map((tool) => tool?.name).filter(Boolean));
      const key = `${instanceId}\0${catalog.signature}\0${[...roamNames].sort().join(",")}`;
      if (state.installed.get(registry) !== key) {
        const built = buildExtension(roamNames);
        if (!built) {
          registry.uninstall({ name: CHAT_EXTENSION_NAME });
          state.installed.delete(registry);
          installedNames = /* @__PURE__ */ new Set();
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
  async function augmentConfig(conversation, config, context) {
    if (!isPlainObject3(config) || !Array.isArray(config.tools)) return config;
    const roamNames = config.tools.map((tool) => tool?.name).filter((name) => typeof name === "string");
    if (!ROAM_CHAT_MARKER_TOOLS.some((name) => roamNames.includes(name))) return config;
    stats.turns += 1;
    const conv = conversationState(conversation.id);
    conv.access = deriveChatAccess(roamNames);
    conv.offered = /* @__PURE__ */ new Set();
    conv.turnHint = "";
    conv.turnCount += 1;
    pruneLoaded(conv);
    await refresh();
    if (!attached) return config;
    if (!conv.probed) {
      conv.probed = true;
      try {
        await conversation.agent(context);
        await Promise.resolve();
      } catch (error) {
        warnOnce("probing the conversation failed", error);
      }
      if (!attached) return config;
    }
    const taken = new Set(roamNames);
    const allowed = catalog.tools.filter((tool) => installedNames.has(tool.chatName) && !taken.has(tool.chatName) && (tool.readOnly || conv.access !== "read"));
    if (!installedNames.has(FIND_TOOL_NAME)) {
      conv.offered = /* @__PURE__ */ new Set();
      return config;
    }
    const offeredNames = allowed.map((tool) => tool.chatName);
    conv.offered = new Set(offeredNames);
    const hubNames = [FIND_TOOL_NAME];
    if (installedNames.has(RUN_TOOL_NAME) && !taken.has(RUN_TOOL_NAME)) hubNames.push(RUN_TOOL_NAME);
    const next = {
      ...config,
      tools: [...config.tools, ...hubNames.map((name) => ({ name })), ...offeredNames.map((name) => ({ name }))]
    };
    const loaded = [...conv.loaded].filter((name) => conv.offered.has(name));
    if (config.modelTools === void 0) {
      if (loaded.length > 0) next.modelTools = { add: loaded.map((name) => ({ name })) };
    } else if (isPlainObject3(config.modelTools) && loaded.length > 0) {
      const existing = Array.isArray(config.modelTools.add) ? config.modelTools.add : [];
      const have = new Set(existing.map((row) => typeof row === "string" ? row : row?.name));
      next.modelTools = {
        ...config.modelTools,
        add: [...existing, ...loaded.filter((name) => !have.has(name)).map((name) => ({ name }))]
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
    }
  }
  async function preload(conversation, input, context, originalConfigure) {
    if (input?.type !== "input") return;
    if (catalog.tools.length === 0 && catalog.disabledTools.length === 0) return;
    const conv = peekConversation(conversation.id);
    if (!conv?.access) return;
    const offered = conv.offered instanceof Set ? conv.offered : /* @__PURE__ */ new Set();
    let text = extractText(input.content);
    const blockRun = BLOCK_RUN_UID_RE.exec(text);
    if (blockRun) text = String(readBlockText2(blockRun[1]) ?? "");
    if (!text.trim()) return;
    const autoLoad = isAutoLoadEnabled();
    const hints = suggestToolsWithHints(catalog, text, {
      access: conv.access,
      exclude: [...conv.loaded],
      max: MAX_PRELOAD,
      activeExtensions: conv.activeExtensions
    });
    const match = hints.disabledMatch;
    if (match) {
      const sample = match.tools.length > 0 ? ` (${match.tools.join(", ")})` : "";
      conv.turnHint = `This request matches ${match.extensionName} writing tools${sample} that are switched off. Tell the person to turn on "${match.settingName}" in Roam Settings → Tool Hub; do not imitate those tools with hand-written blocks.`;
    }
    const picks = autoLoad ? hints.tools.map((tool) => tool.chatName).filter((name) => offered.has(name) && installedNames.has(name)) : [];
    record({
      kind: "preload",
      conversationId: conversation.id ?? null,
      mode: hints.mode,
      autoLoad,
      picks,
      top: hints.topMatches,
      disabled: match ? { extension: match.extensionName, tools: match.tools } : null,
      promptChars: text.length,
      tokens: hints.tokens.slice(0, MAX_TRACE_TOKENS)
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
      context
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
        if (conv) conv.offered = /* @__PURE__ */ new Set();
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
    }
  };
  function patchRegistryPrototype(proto) {
    const originalInstall = proto.install;
    const originalSnapshot = proto.snapshot;
    if (typeof originalInstall !== "function" || typeof originalSnapshot !== "function" || typeof proto.uninstall !== "function") {
      throw new Error("the chat registry no longer has install, snapshot and uninstall");
    }
    const install = function install2(extension) {
      const result = originalInstall.call(this, extension);
      try {
        if (extension?.name === ROAM_EXTENSION_NAME) state.impl?.onRegistry(this);
      } catch (error) {
        logger.warn?.(`${LOG_PREFIX} Chat bridge: registry install hook failed`, error);
      }
      return result;
    };
    const snapshot = function snapshot2() {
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
    const configure = function configure2(config, context) {
      const active = state.impl;
      if (!active) return originalConfigure.call(this, config, context);
      return active.configure(this, config, context, originalConfigure);
    };
    const submit = function submit2(input, context) {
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
        context
      );
      const conversation = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
      return Object.getPrototypeOf(conversation);
    } finally {
      if (harness && typeof harness.close === "function") {
        try {
          await harness.close(context);
        } catch {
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
          "Finding the chat conversation type"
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
          value
        });
        if (value) void state.impl?.onRuntime(value);
      }
    };
    Object.defineProperty(windowRef, RUNTIME_GLOBAL, {
      configurable: true,
      enumerable: true,
      get: trap.get,
      set: trap.set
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
        }
        state.installed.delete(registry);
      }
      installedNames = /* @__PURE__ */ new Set();
      confirmTokens.clear();
      forgetApprovals();
      state.trace = [];
      removeRuntimeTrap();
      restorePatches();
      runtime = null;
      setStatus({ phase: "off", detail: "", verified: false });
    },
    /** Re-read extensions and settings and update the chat. */
    refresh: (options) => attached ? refresh({ force: true, ...options }) : Promise.resolve(),
    status: () => state.status,
    /** Recent preload, find, call and block decisions, oldest first (a copy). */
    trace: () => [...state.trace],
    get attached() {
      return attached;
    }
  };
}

// src/chat-confirm.js
var MAX_ARGS_CHARS = 2e3;
function formatArgs(args) {
  let text;
  try {
    text = JSON.stringify(args ?? {}, null, 2);
  } catch {
    text = String(args);
  }
  if (typeof text !== "string") text = String(text);
  if (text.length <= MAX_ARGS_CHARS) return text;
  return `${text.slice(0, MAX_ARGS_CHARS)}
... (cut)`;
}
function createChatConfirm({ documentRef = globalThis.document } = {}) {
  const queue = [];
  let current = null;
  let disposed = false;
  let counter = 0;
  function element(tag, className, text) {
    const node = documentRef.createElement(tag);
    if (className) node.className = className;
    if (text !== void 0) node.textContent = text;
    return node;
  }
  function settle(entry, decision) {
    if (entry.done) return;
    entry.done = true;
    entry.signal?.removeEventListener?.("abort", entry.onAbort);
    try {
      entry.backdrop?.remove();
    } catch {
    }
    if (current === entry) current = null;
    entry.resolve(decision);
  }
  function finish(entry, decision) {
    settle(entry, decision);
    showNext();
  }
  function show(entry) {
    current = entry;
    const { request } = entry;
    const extensionName = String(request.extensionName || "An extension");
    const toolName = String(request.toolName || "a tool");
    const titleId = `rth-confirm-title-${counter += 1}`;
    const backdrop = element("div", "rth-confirm-backdrop");
    const dialog = element("div", "bp3-dialog rth-confirm");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);
    const header = element("div", "bp3-dialog-header");
    const heading = element("h4", "bp3-heading", "Allow this change?");
    heading.id = titleId;
    header.append(heading);
    const body = element("div", "bp3-dialog-body");
    body.append(element("p", "", `${extensionName} wants to run ${toolName}.`));
    if (request.description) body.append(element("p", "", String(request.description)));
    body.append(element("pre", "", formatArgs(request.args)));
    const footer = element("div", "bp3-dialog-footer");
    const actions = element("div", "bp3-dialog-footer-actions");
    const buttons = [["Deny", "bp3-button", "deny"]];
    if (request.allowChat !== false) {
      buttons.push([`Allow ${extensionName} in this chat`, "bp3-button", "chat"]);
    }
    buttons.push(["Allow once", "bp3-button bp3-intent-primary", "once"]);
    for (const [label, className, decision] of buttons) {
      const button = element("button", className, label);
      button.setAttribute("type", "button");
      button.addEventListener("click", () => finish(entry, decision));
      actions.append(button);
    }
    footer.append(actions);
    dialog.append(header, body, footer);
    backdrop.append(dialog);
    entry.backdrop = backdrop;
    (documentRef.body ?? documentRef.documentElement).append(backdrop);
  }
  function showNext() {
    if (current || disposed) return;
    while (queue.length > 0) {
      const entry = queue.shift();
      if (entry.done) continue;
      if (entry.signal?.aborted) {
        settle(entry, "deny");
        continue;
      }
      try {
        show(entry);
      } catch {
        settle(entry, "deny");
        continue;
      }
      return;
    }
  }
  return {
    confirm(request = {}) {
      if (disposed || !documentRef?.createElement || request.signal?.aborted) {
        return Promise.resolve("deny");
      }
      return new Promise((resolve) => {
        const entry = { request, signal: request.signal, resolve, done: false, backdrop: null, onAbort: null };
        entry.onAbort = () => finish(entry, "deny");
        entry.signal?.addEventListener?.("abort", entry.onAbort, { once: true });
        queue.push(entry);
        showNext();
      });
    },
    dispose() {
      disposed = true;
      const pending = [...current ? [current] : [], ...queue.splice(0)];
      for (const entry of pending) {
        entry.done = true;
        entry.signal?.removeEventListener?.("abort", entry.onAbort);
        try {
          entry.backdrop?.remove();
        } catch {
        }
        entry.resolve("deny");
      }
      current = null;
    }
  };
}

// src/guidelines-index.js
var GUIDELINES_HEADING = "**Tool Hub** (Local MCP call_extension_tool only — in built-in Cmd-J chat, ignore this section and use normal Roam blocks/tables directly)";
var GUIDELINES_HEADING_WITH_CHAT_BRIDGE = "**Tool Hub** (Built-in chat: use the extension tools in your toolhub instructions via find_extension_tools; Local MCP: call Tool Hub's list_extensions via call_extension_tool)";
var PAGE_PULL_PATTERN = "[:block/uid :node/title {:block/children [:block/uid :block/string :block/order {:block/children [:block/uid :block/string :block/order]}]}]";
var BLOCK_PULL_PATTERN = "[:block/uid :block/string {:block/page [:node/title :block/uid]} {:block/children [:block/uid :block/string :block/order]}]";
function sortByOrder(children) {
  if (!Array.isArray(children)) return [];
  return [...children].sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
}
function defaultRoamApiGetter() {
  if (typeof globalThis.window !== "undefined" && globalThis.window.roamAlphaAPI) {
    return globalThis.window.roamAlphaAPI;
  }
  return globalThis.roamAlphaAPI || null;
}
function generateUid(roamAlphaAPI) {
  if (typeof roamAlphaAPI?.util?.generateUID === "function") {
    return roamAlphaAPI.util.generateUID();
  }
  return `rth${Math.random().toString(36).slice(2, 10)}`;
}
function sanitizeRoamMarkup(text) {
  let out = String(text ?? "").replace(/\s+/g, " ").replace(/`/g, "'").trim();
  if (!out) return "";
  for (let pass = 0; pass < 8; pass += 1) {
    const next = out.replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }").replace(/\[\[/g, "[ [").replace(/\]\]/g, "] ]").replace(/\(\(/g, "( (").replace(/\)\)/g, ") )").replace(/::/g, ":");
    if (next === out) break;
    out = next;
  }
  return out.replace(/(^|[\s(])#([A-Za-z0-9_/-]+)/g, "$1`#$2`");
}
function pullWithReceiver(roamAlphaAPI, pattern, entity) {
  const pull = roamAlphaAPI?.data?.pull || roamAlphaAPI?.pull;
  if (typeof pull !== "function") return null;
  try {
    return pull.call(roamAlphaAPI.data || roamAlphaAPI, pattern, entity);
  } catch {
    return null;
  }
}
function pullGuidelinesPage(roamAlphaAPI) {
  return pullWithReceiver(roamAlphaAPI, PAGE_PULL_PATTERN, [
    ":node/title",
    GUIDELINES_PAGE_TITLE
  ]);
}
function findOwnedBlockOnGuidelinesPage(roamAlphaAPI, page, storedUid) {
  if (!storedUid) return null;
  const direct = pullWithReceiver(roamAlphaAPI, BLOCK_PULL_PATTERN, [":block/uid", storedUid]);
  if (direct?.[":block/uid"] === storedUid) {
    const pageRef = Array.isArray(direct[":block/page"]) ? direct[":block/page"][0] : direct[":block/page"];
    const pageTitle = pageRef?.[":node/title"];
    const pageUid = pageRef?.[":block/uid"];
    if (pageTitle === GUIDELINES_PAGE_TITLE || page?.[":block/uid"] && pageUid === page[":block/uid"]) {
      return direct;
    }
  }
  const topLevel = sortByOrder(page?.[":block/children"]);
  return topLevel.find((child) => child?.[":block/uid"] === storedUid) || null;
}
async function withGuidelinesLock(roamAlphaAPI, fn) {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request !== "function") {
    return await fn();
  }
  const graphName = roamAlphaAPI?.graph?.name || "default";
  const lockName = `roam-tool-hub:guidelines:${graphName}`;
  return await locks.request(lockName, async () => await fn());
}
function buildGuidelinesIndexModel({
  extensions = [],
  isWriteEnabled = () => false,
  chatBridgeEnabled = false
} = {}) {
  const heading = chatBridgeEnabled ? GUIDELINES_HEADING_WITH_CHAT_BRIDGE : GUIDELINES_HEADING;
  if (extensions.length === 0) {
    return {
      heading,
      children: [
        "No extensions currently enabled in Tool Hub. Call list_extensions to check live tools."
      ]
    };
  }
  if (extensions.length <= GUIDELINES_SUMMARY_THRESHOLD) {
    const children2 = extensions.map((ext) => {
      const plural = ext.toolCount === 1 ? "tool" : "tools";
      const writeState = isWriteEnabled(ext.key) ? "writes on" : "writes off";
      const safeName = sanitizeRoamMarkup(ext.name);
      const safeKey = sanitizeRoamMarkup(ext.key);
      const safeSummary2 = sanitizeRoamMarkup(ext.summary);
      return `**${safeName}** (\`${safeKey}\`) — ${ext.toolCount} ${plural} (${ext.readCount} read, ${ext.writeCount} write, ${writeState}): ${safeSummary2}`;
    });
    return { heading, children: children2 };
  }
  const groups = /* @__PURE__ */ new Map();
  let totalTools = 0;
  for (const ext of extensions) {
    const groupName = sanitizeRoamMarkup(ext.group || "Other") || "Other";
    if (!groups.has(groupName)) groups.set(groupName, { count: 0, tools: 0 });
    const bucket = groups.get(groupName);
    bucket.count += 1;
    bucket.tools += ext.toolCount;
    totalTools += ext.toolCount;
  }
  const sortedGroups = [...groups.entries()].sort(([a], [b]) => {
    if (a === "Other" && b !== "Other") return 1;
    if (b === "Other" && a !== "Other") return -1;
    return a.localeCompare(b, void 0, { sensitivity: "base" });
  });
  const children = sortedGroups.map(([groupName, stats]) => {
    const extWord = stats.count === 1 ? "extension" : "extensions";
    const toolWord = stats.tools === 1 ? "tool" : "tools";
    return `${groupName}: ${stats.count} ${extWord} (${stats.tools} ${toolWord})`;
  });
  children.push(
    `Total: ${extensions.length} enabled extensions (${totalTools} tools). Call list_extensions to browse them.`
  );
  return { heading, children };
}
async function syncGuidelinesIndex({
  extensionAPI,
  roamAlphaAPI = defaultRoamApiGetter(),
  getRegistry = defaultRegistryGetter,
  forceEnabled,
  allowShrink = true,
  chatBridgeEnabled
} = {}) {
  const enabled = forceEnabled !== void 0 ? Boolean(forceEnabled) : isGuidelinesIndexEnabled(extensionAPI);
  if (!enabled) {
    return { status: "disabled", writes: 0 };
  }
  if (extensionAPI?.settings?.canSet === false) {
    return { status: "read-only-settings", writes: 0 };
  }
  if (!roamAlphaAPI?.data?.block || !roamAlphaAPI?.data?.page) {
    return { status: "no-roam-api", writes: 0 };
  }
  return await withGuidelinesLock(roamAlphaAPI, async () => {
    if (forceEnabled === void 0 && !isGuidelinesIndexEnabled(extensionAPI)) {
      return { status: "disabled", writes: 0 };
    }
    const snapshot = readRegistrySnapshot(getRegistry);
    const enabledExts = snapshot.extensions.filter((ext) => isExtensionEnabled(extensionAPI, ext.key));
    const model = buildGuidelinesIndexModel({
      extensions: enabledExts,
      isWriteEnabled: (key) => isExtensionWriteEnabled(extensionAPI, key),
      chatBridgeEnabled: chatBridgeEnabled === void 0 ? isChatBridgeEnabled(extensionAPI) : Boolean(chatBridgeEnabled)
    });
    let page = pullGuidelinesPage(roamAlphaAPI);
    let pageUid = page?.[":block/uid"] || null;
    let writes = 0;
    if (!pageUid) {
      const candidateUid = generateUid(roamAlphaAPI);
      try {
        await roamAlphaAPI.data.page.create({
          page: { title: GUIDELINES_PAGE_TITLE, uid: candidateUid }
        });
        writes += 1;
      } catch {
      }
      page = pullGuidelinesPage(roamAlphaAPI);
      pageUid = page?.[":block/uid"] || null;
      if (!pageUid) {
        return { status: "page-create-failed", writes };
      }
    }
    const storedUid = getGuidelinesBlockUid(extensionAPI);
    const existingBlock = findOwnedBlockOnGuidelinesPage(roamAlphaAPI, page, storedUid);
    if (!existingBlock) {
      if (!allowShrink && enabledExts.length === 0) {
        return { status: "deferred-empty-boot", writes: 0 };
      }
      const parentUid = generateUid(roamAlphaAPI);
      await roamAlphaAPI.data.block.create({
        location: { "parent-uid": pageUid, order: "last" },
        block: { uid: parentUid, string: model.heading }
      });
      writes += 1;
      await setGuidelinesBlockUid(extensionAPI, parentUid);
      for (let i = 0; i < model.children.length; i += 1) {
        await roamAlphaAPI.data.block.create({
          location: { "parent-uid": parentUid, order: i },
          block: { uid: generateUid(roamAlphaAPI), string: model.children[i] }
        });
        writes += 1;
      }
      return { status: "created", uid: parentUid, writes };
    }
    const existingChildren = sortByOrder(existingBlock[":block/children"]);
    if (!allowShrink && (enabledExts.length === 0 || model.children.length < existingChildren.length)) {
      return { status: "preserved-on-boot", uid: storedUid, writes: 0 };
    }
    const headingMatches = existingBlock[":block/string"] === model.heading;
    const childrenMatch = existingChildren.length === model.children.length && existingChildren.every((child, index) => child?.[":block/string"] === model.children[index]);
    if (headingMatches && childrenMatch) {
      return { status: "unchanged", uid: storedUid, writes: 0 };
    }
    if (!headingMatches) {
      await roamAlphaAPI.data.block.update({
        block: { uid: storedUid, string: model.heading }
      });
      writes += 1;
    }
    const sharedCount = Math.min(existingChildren.length, model.children.length);
    for (let i = 0; i < sharedCount; i += 1) {
      if (existingChildren[i]?.[":block/string"] !== model.children[i]) {
        await roamAlphaAPI.data.block.update({
          block: { uid: existingChildren[i][":block/uid"], string: model.children[i] }
        });
        writes += 1;
      }
    }
    for (let i = existingChildren.length; i < model.children.length; i += 1) {
      await roamAlphaAPI.data.block.create({
        location: { "parent-uid": storedUid, order: i },
        block: { uid: generateUid(roamAlphaAPI), string: model.children[i] }
      });
      writes += 1;
    }
    for (let i = existingChildren.length - 1; i >= model.children.length; i -= 1) {
      await roamAlphaAPI.data.block.delete({
        block: { uid: existingChildren[i][":block/uid"] }
      });
      writes += 1;
    }
    return { status: "updated", uid: storedUid, writes };
  });
}
async function removeGuidelinesIndex({
  extensionAPI,
  roamAlphaAPI = defaultRoamApiGetter()
} = {}) {
  if (extensionAPI?.settings?.canSet === false) {
    return { status: "read-only-settings", deleted: false };
  }
  if (!roamAlphaAPI?.data?.block) {
    return { status: "no-roam-api", deleted: false };
  }
  return await withGuidelinesLock(roamAlphaAPI, async () => {
    const storedUid = getGuidelinesBlockUid(extensionAPI);
    if (!storedUid) {
      return { status: "not-found", deleted: false };
    }
    const page = pullGuidelinesPage(roamAlphaAPI);
    const ownedBlock = findOwnedBlockOnGuidelinesPage(roamAlphaAPI, page, storedUid);
    if (ownedBlock) {
      await roamAlphaAPI.data.block.delete({
        block: { uid: storedUid }
      });
    }
    await setGuidelinesBlockUid(extensionAPI, null);
    return {
      status: ownedBlock ? "removed" : "cleared-stale-uid",
      uid: storedUid,
      deleted: Boolean(ownedBlock)
    };
  });
}

// src/lifecycle.js
function isPromiseLike(value) {
  return value != null && typeof value.then === "function";
}
async function callSafely(disposer) {
  const result = disposer();
  if (isPromiseLike(result)) await result;
}
function createLifecycle() {
  let disposed = false;
  const disposers = [];
  const add = (disposer) => {
    if (typeof disposer !== "function") throw new TypeError("A disposer must be a function");
    if (disposed) {
      void callSafely(disposer).catch((error) => console.error("[roam-tool-hub] Late cleanup failed", error));
      return disposer;
    }
    disposers.push(disposer);
    return disposer;
  };
  return {
    get disposed() {
      return disposed;
    },
    add,
    async command(commandApi, config) {
      if (!commandApi?.addCommand || !commandApi?.removeCommand) {
        throw new TypeError("A command API with addCommand/removeCommand is required");
      }
      await commandApi.addCommand(config);
      add(() => commandApi.removeCommand({ label: config.label }));
    },
    event(target, type, listener, options) {
      target.addEventListener(type, listener, options);
      add(() => target.removeEventListener(type, listener, options));
      return listener;
    },
    interval(callback, delay, ...args) {
      const id = globalThis.setInterval(callback, delay, ...args);
      add(() => globalThis.clearInterval(id));
      return id;
    },
    timeout(callback, delay, ...args) {
      const id = globalThis.setTimeout(callback, delay, ...args);
      add(() => globalThis.clearTimeout(id));
      return id;
    },
    observer(observer, target, options) {
      observer.observe(target, options);
      add(() => observer.disconnect());
      return observer;
    },
    node(node, parent = globalThis.document?.body) {
      if (!parent) throw new Error("A parent node is required outside the browser");
      parent.append(node);
      add(() => node.remove());
      return node;
    },
    pullWatch(dataApi, pattern, entity, callback) {
      if (!dataApi?.addPullWatch || !dataApi?.removePullWatch) {
        throw new TypeError("A Roam data API with addPullWatch/removePullWatch is required");
      }
      dataApi.addPullWatch(pattern, entity, callback);
      add(() => dataApi.removePullWatch(pattern, entity, callback));
      return callback;
    },
    async settingsPanel(extensionAPI, config) {
      await extensionAPI.settings.panel.create(config);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      const errors = [];
      for (const disposer of disposers.splice(0).reverse()) {
        try {
          await callSafely(disposer);
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "One or more extension cleanups failed");
    }
  };
}

// src/extension.js
var activeLifecycle = null;
function resolveVersion(extension) {
  const raw = typeof extension?.version === "string" ? extension.version.trim() : "";
  if (raw && raw.toUpperCase() !== "DEV") return raw;
  return HUB_VERSION;
}
function snapshotSignature(snapshot) {
  return snapshot.extensions.map((ext) => [
    ext.key,
    ext.name,
    ext.version || "",
    ext.group || "",
    ext.summary,
    ext.guide || "",
    ext.toolCount,
    ext.readCount,
    ext.writeCount,
    ext.tools.map((t) => `${t.name}:${t.readOnly ? "r" : "w"}`).join(",")
  ].join(":")).join("|");
}
function setRuntimeVersion(version, lifecycle) {
  if (typeof globalThis.window === "undefined") return;
  globalThis.window[RUNTIME_VERSION_KEY] = version;
  lifecycle.add(() => {
    if (globalThis.window?.[RUNTIME_VERSION_KEY] === version) {
      delete globalThis.window[RUNTIME_VERSION_KEY];
    }
  });
}
function roamAi() {
  return globalThis.window?.roamAlphaAPI?.data?.ai;
}
async function getNativeTools() {
  const guidelines = await roamAi()?.getGraphGuidelines?.();
  return Array.isArray(guidelines?.extensionTools) ? guidelines.extensionTools : [];
}
function readBlockText(uid) {
  try {
    const pull = globalThis.window?.roamAlphaAPI?.pull;
    if (typeof pull !== "function") return "";
    const block = pull("[:block/string {:block/children [:block/string]}]", [":block/uid", uid]);
    if (!block) return "";
    const lines = [block[":block/string"], ...(block[":block/children"] ?? []).map((child) => child?.[":block/string"])];
    return lines.filter((line) => typeof line === "string" && line).join("\n");
  } catch {
    return "";
  }
}
async function onload({ extensionAPI, extension } = {}) {
  if (!extensionAPI) throw new TypeError("Roam did not provide extensionAPI");
  if (activeLifecycle) await activeLifecycle.dispose();
  const lifecycle = createLifecycle();
  activeLifecycle = lifecycle;
  const version = resolveVersion(extension);
  try {
    let lastSignature = null;
    let panelRunning = false;
    let panelDirty = false;
    let guidelinesPromise = null;
    let guidelinesDirty = false;
    let guidelinesAllowShrink = false;
    const drainGuidelinesQueue = () => {
      if (lifecycle.disposed) return Promise.resolve();
      if (guidelinesPromise) return guidelinesPromise;
      guidelinesPromise = (async () => {
        try {
          while (guidelinesDirty && !lifecycle.disposed) {
            const allowShrink = guidelinesAllowShrink;
            guidelinesDirty = false;
            guidelinesAllowShrink = false;
            if (extensionAPI.settings?.canSet === false) continue;
            try {
              if (isGuidelinesIndexEnabled(extensionAPI)) {
                await syncGuidelinesIndex({
                  extensionAPI,
                  getRegistry: defaultRegistryGetter,
                  allowShrink
                });
              } else {
                await removeGuidelinesIndex({ extensionAPI });
              }
            } catch (error) {
              console.warn(`${LOG_PREFIX} Guidelines index reconciliation failed`, error);
            }
          }
        } finally {
          guidelinesPromise = null;
        }
      })();
      return guidelinesPromise;
    };
    const scheduleGuidelinesReconcile = ({ allowShrink = true } = {}) => {
      if (lifecycle.disposed || extensionAPI.settings?.canSet === false) return Promise.resolve();
      guidelinesDirty = true;
      if (allowShrink) guidelinesAllowShrink = true;
      return drainGuidelinesQueue();
    };
    const handleToggleGuidelines = async (checked) => {
      if (lifecycle.disposed || extensionAPI.settings?.canSet === false) return;
      await extensionAPI.settings.set(SETTING_IDS.guidelinesEnabled, checked);
      await scheduleGuidelinesReconcile({ allowShrink: true });
    };
    const handleToggleExtension = async (extKey, field, checked) => {
      if (lifecycle.disposed || extensionAPI.settings?.canSet === false) return;
      const settingId = field === "write" ? extensionWriteSettingId(extKey) : field === "chatAuto" ? extensionChatAutoSettingId(extKey) : extensionEnabledSettingId(extKey);
      await extensionAPI.settings.set(settingId, checked);
      if (field !== "chatAuto" && isGuidelinesIndexEnabled(extensionAPI)) {
        await scheduleGuidelinesReconcile({ allowShrink: true });
      }
      await bridge.refresh().catch((error) => {
        console.warn(`${LOG_PREFIX} Chat bridge refresh failed`, error);
      });
    };
    const handleToggleChatBridge = async (checked) => {
      if (lifecycle.disposed || extensionAPI.settings?.canSet === false) return;
      await extensionAPI.settings.set(SETTING_IDS.chatBridgeEnabled, checked);
      if (checked) bridge.attach();
      else bridge.detach();
      if (isGuidelinesIndexEnabled(extensionAPI)) await scheduleGuidelinesReconcile({ allowShrink: true });
      await refreshSettingsPanel();
    };
    const handleToggleChatAutoLoad = async (checked) => {
      if (lifecycle.disposed || extensionAPI.settings?.canSet === false) return;
      await extensionAPI.settings.set(SETTING_IDS.chatAutoLoad, checked);
    };
    const refreshSettingsPanel = async ({ syncGuidelines = false, allowShrink = true } = {}) => {
      if (lifecycle.disposed) return;
      if (panelRunning) {
        panelDirty = true;
        if (syncGuidelines) void scheduleGuidelinesReconcile({ allowShrink });
        return;
      }
      panelRunning = true;
      try {
        do {
          panelDirty = false;
          const snapshot = readRegistrySnapshot(defaultRegistryGetter);
          let nativeExtensions = [];
          try {
            nativeExtensions = readNativeExtensions(await getNativeTools());
          } catch {
            nativeExtensions = [];
          }
          await seedExtensionDefaults(extensionAPI, [...snapshot.extensions, ...nativeExtensions]);
          if (lifecycle.disposed) return;
          lastSignature = snapshotSignature(snapshot);
          await lifecycle.settingsPanel(
            extensionAPI,
            createSettingsPanel({
              extensions: snapshot.extensions,
              nativeExtensions,
              chatStatus: bridge.status(),
              onRefresh: () => refreshSettingsPanel({ syncGuidelines: true, allowShrink: true }),
              onToggleExtension: handleToggleExtension,
              onToggleGuidelines: handleToggleGuidelines,
              onToggleChatBridge: handleToggleChatBridge,
              onToggleChatAutoLoad: handleToggleChatAutoLoad
            })
          );
        } while (panelDirty && !lifecycle.disposed);
      } finally {
        panelRunning = false;
      }
      if (syncGuidelines && !lifecycle.disposed && isGuidelinesIndexEnabled(extensionAPI)) {
        await scheduleGuidelinesReconcile({ allowShrink });
      }
    };
    const onSnapshot = (snapshot) => {
      if (lifecycle.disposed) return;
      const nextSignature = snapshotSignature(snapshot);
      if (nextSignature !== lastSignature) {
        void refreshSettingsPanel({ syncGuidelines: false }).catch((error) => {
          console.warn(`${LOG_PREFIX} Settings panel refresh failed`, error);
        });
      }
    };
    const tools = createHubTools({
      extensionAPI,
      getRegistry: defaultRegistryGetter,
      onSnapshot
    });
    const runTool = tools.find((tool) => tool.name === "run_tool");
    const confirm = createChatConfirm();
    let lastStatusText = describeChatBridgeStatus({ phase: "off" });
    const bridge = createChatBridge({
      extensionAPI,
      getRegistrySnapshot: () => readRegistrySnapshot(defaultRegistryGetter),
      getNativeTools,
      callNativeTool: (id, args) => roamAi().callExtensionTool({ tool: id, args }),
      runRegistryTool: (id, args, context) => runTool.executeForSurface({ tool: id, args }, context ?? {}, { surface: "chat" }),
      confirmWrite: (request) => confirm.confirm(request),
      isAutoLoadEnabled: () => isChatAutoLoadEnabled(extensionAPI),
      isChatAutoApproved: (extKey) => isChatAutoApproved(extensionAPI, extKey),
      readBlockText,
      onStatus: (status) => {
        const text = describeChatBridgeStatus(status);
        if (text === lastStatusText || lifecycle.disposed) return;
        lastStatusText = text;
        void refreshSettingsPanel().catch((error) => {
          console.warn(`${LOG_PREFIX} Settings panel refresh failed`, error);
        });
      }
    });
    lifecycle.add(() => {
      bridge.detach();
      confirm.dispose();
    });
    await refreshSettingsPanel({ syncGuidelines: true, allowShrink: false });
    if (lifecycle.disposed) return async () => {
    };
    if (isChatBridgeEnabled(extensionAPI)) bridge.attach();
    const unregisterTools = registerHubTools(extensionAPI, tools);
    lifecycle.add(unregisterTools);
    if (extensionAPI.ui?.commandPalette) {
      await lifecycle.command(extensionAPI.ui.commandPalette, {
        label: "Tool Hub: Refresh registry & settings",
        callback: () => {
          void refreshSettingsPanel({ syncGuidelines: true, allowShrink: true });
          void bridge.refresh().catch((error) => {
            console.warn(`${LOG_PREFIX} Chat bridge refresh failed`, error);
          });
        }
      });
      if (lifecycle.disposed) return async () => {
      };
    }
    setRuntimeVersion(version, lifecycle);
    console.info(`${LOG_PREFIX} Loaded v${version}`);
  } catch (error) {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose().catch((cleanupError) => console.error(cleanupError));
    throw error;
  }
  return async () => {
    if (activeLifecycle === lifecycle) activeLifecycle = null;
    await lifecycle.dispose();
  };
}
async function onunload() {
  const lifecycle = activeLifecycle;
  activeLifecycle = null;
  if (lifecycle) await lifecycle.dispose();
  console.info(`${LOG_PREFIX} Unloaded`);
}
var extension_default = { onload, onunload };
export {
  extension_default as default,
  onload,
  onunload
};
