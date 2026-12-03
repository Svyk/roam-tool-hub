/**
 * Zero-dependency JSON Schema draft-07 subset validator.
 * Supports: type, required, properties, items, enum, minimum, maximum,
 * minItems, maxItems, minLength, maxLength, additionalProperties, const.
 * Unknown keywords pass silently.
 */

export function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const MAX_VALIDATION_DEPTH = 64;

function deepEqual(a, b, depth = 0, seenA = null) {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (depth >= MAX_VALIDATION_DEPTH) return false;
  const active = seenA || new Set();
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
      // Unknown type keyword passes silently.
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
    return out === undefined ? String(value) : out;
  } catch {
    return String(value);
  }
}

function validateNode(value, schema, path, errors, visitingSchemas, depth) {
  if (schema === undefined || schema === null || schema === true) return;
  if (schema === false) {
    errors.push(`${path}: value is disallowed by schema`);
    return;
  }
  if (typeof schema !== "object" || Array.isArray(schema)) return;
  if (depth >= MAX_VALIDATION_DEPTH || visitingSchemas.has(schema)) return;

  visitingSchemas.add(schema);
  try {
    if (schema.type !== undefined) {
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
      if (schema.items !== undefined) {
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
          if (!Object.prototype.hasOwnProperty.call(value, reqKey) || value[reqKey] === undefined) {
            errors.push(`${path}: missing required property "${reqKey}"`);
          }
        }
      }

      const properties = isPlainObject(schema.properties) ? schema.properties : null;
      const hasPatternProps = isPlainObject(schema.patternProperties)
        && Object.keys(schema.patternProperties).length > 0;
      for (const [key, propValue] of Object.entries(value)) {
        const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
        if (properties && Object.prototype.hasOwnProperty.call(properties, key)) {
          validateNode(propValue, properties[key], childPath, errors, visitingSchemas, depth + 1);
        } else if (hasPatternProps) {
          // patternProperties is outside our subset; avoid false-rejecting matched keys.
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

export function validateAgainstSchema(value, schema) {
  const errors = [];
  validateNode(value, schema, "$", errors, new Set(), 0);
  return { valid: errors.length === 0, errors };
}

function allowedTypes(schema) {
  if (schema.type === undefined) return [];
  return (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((t) => typeof t === "string");
}

const NUMERIC_STRING = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function coerceString(raw, types) {
  if (types.length === 0 || types.includes("string")) return { ok: false };
  const text = raw.trim();
  if ((types.includes("array") || types.includes("object")) && /^[[{]/.test(text)) {
    try {
      const parsed = JSON.parse(text);
      if (types.includes("array") && Array.isArray(parsed)) return { ok: true, value: parsed };
      if (types.includes("object") && isPlainObject(parsed)) return { ok: true, value: parsed };
    } catch {
      // Not JSON; fall through.
    }
  }
  if ((types.includes("integer") || types.includes("number")) && NUMERIC_STRING.test(text)) {
    const n = Number(text);
    // A whole number past 2^53 would silently lose digits (a long id): leave it a string.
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
      if (items === undefined || items === null || typeof items !== "object") return current;
      let copy = null;
      for (let i = 0; i < current.length; i += 1) {
        const itemSchema = Array.isArray(items) ? items[i] : items;
        if (itemSchema === undefined) continue;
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
        const childSchema = properties && Object.prototype.hasOwnProperty.call(properties, key)
          ? properties[key]
          : extra;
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

/**
 * Repairs the common ways a model mis-encodes tool arguments: a JSON object sent as a
 * string, arrays/objects sent as JSON strings, numbers and booleans sent as strings.
 * Only coerces where the schema rules out a string. Never mutates the input.
 * Returns { value, coerced } where coerced lists the paths that were changed.
 */
export function coerceArgsToSchema(args, schema) {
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
        // Leave the string as-is so validation reports it.
      }
    }
    if (typeof value === "string") return { value, coerced };
  }
  value = coerceNode(value, schema, "$", coerced, new Set(), 0);
  return { value, coerced };
}

const MAX_SUMMARY_ENUM_VALUES = 8;
const MAX_SUMMARY_TYPE_DEPTH = 6;

function formatEnumValue(value) {
  return typeof value === "string" ? value : renderJson(value);
}

function formatTypeSummary(schema, visiting, depth) {
  if (schema === true || schema === undefined || schema === null) return "any";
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
      else if (schema.items !== undefined) types = ["array"];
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

/**
 * One-line parameter signature for a JSON Schema object, e.g.
 * "uid*: string, rows*: array<array<string>>, direction: enum[asc|desc], limit: integer".
 * Required properties carry * and come first.
 */
export function formatSchemaSummary(schema, { maxChars = 600 } = {}) {
  const empty = "(no parameters)";
  if (!isPlainObject(schema) || !isPlainObject(schema.properties)) return empty;
  const keys = Object.keys(schema.properties);
  if (keys.length === 0) return empty;
  const requiredSet = new Set(Array.isArray(schema.required) ? schema.required.filter((k) => typeof k === "string") : []);
  const ordered = [
    ...keys.filter((key) => requiredSet.has(key)),
    ...keys.filter((key) => !requiredSet.has(key)),
  ];
  const parts = ordered.map((key) => (
    `${key}${requiredSet.has(key) ? "*" : ""}: ${formatTypeSummary(schema.properties[key], new Set([schema]), 1)}`
  ));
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

const SCHEMA_CHILD_LIST_KEYS = ["anyOf", "oneOf", "allOf", "prefixItems"];
const SCHEMA_CHILD_MAP_KEYS = ["properties", "patternProperties", "definitions", "$defs"];
const SCHEMA_CHILD_KEYS = ["items", "additionalProperties", "additionalItems", "contains", "not", "if", "then", "else"];

/**
 * Collects string values from every enum and const in a schema (deduplicated, in order),
 * so a search for "in review" can find a tool whose status enum includes "In Review".
 */
export function extractSchemaEnumStrings(schema, { maxValues = 64 } = {}) {
  const out = [];
  const seen = new Set();
  const visiting = new Set();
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
        if (node[key] !== undefined) walk(node[key], depth + 1);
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
