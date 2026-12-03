import assert from "node:assert/strict";
import test from "node:test";

import {
  coerceArgsToSchema,
  extractSchemaEnumStrings,
  formatSchemaSummary,
  validateAgainstSchema,
} from "../src/schema-validator.js";

test("validates primitive types, union types, and integer vs number", () => {
  assert.equal(validateAgainstSchema("abc", { type: "string" }).valid, true);
  assert.equal(validateAgainstSchema(42, { type: "integer" }).valid, true);
  assert.equal(validateAgainstSchema(42.5, { type: "integer" }).valid, false);
  assert.equal(validateAgainstSchema(42.5, { type: "number" }).valid, true);
  assert.equal(validateAgainstSchema(Number.NaN, { type: "number" }).valid, false);
  assert.equal(validateAgainstSchema(true, { type: "boolean" }).valid, true);
  assert.equal(validateAgainstSchema(null, { type: ["string", "null"] }).valid, true);
  assert.equal(validateAgainstSchema("ok", { type: ["string", "null"] }).valid, true);
  assert.equal(validateAgainstSchema(123, { type: ["string", "null"] }).valid, false);
  assert.equal(validateAgainstSchema([], { type: "object" }).valid, false);
  assert.equal(validateAgainstSchema(null, { type: "object" }).valid, false);
});

test("validates required, properties, additionalProperties, and nested objects", () => {
  const schema = {
    type: "object",
    required: ["uid", "options"],
    additionalProperties: false,
    properties: {
      uid: { type: "string", minLength: 3, maxLength: 12 },
      options: {
        type: "object",
        properties: {
          limit: { type: "integer", minimum: 1, maximum: 50 },
        },
        additionalProperties: { type: "string" },
      },
    },
  };

  assert.equal(validateAgainstSchema({ uid: "abc123", options: { limit: 10, note: "hi" } }, schema).valid, true);

  const missingReq = validateAgainstSchema({ uid: "abc" }, schema);
  assert.equal(missingReq.valid, false);
  assert.match(missingReq.errors[0], /missing required property "options"/);

  const badExtra = validateAgainstSchema({ uid: "abc", options: {}, rogue: 1 }, schema);
  assert.equal(badExtra.valid, false);
  assert.match(badExtra.errors[0], /\$\.rogue: additional property is not allowed/);

  const badNestedExtra = validateAgainstSchema({ uid: "abc", options: { note: 99 } }, schema);
  assert.equal(badNestedExtra.valid, false);
  assert.match(badNestedExtra.errors[0], /\$\.options\.note: expected string/);
});

test("validates arrays, items, minItems, maxItems, enum, and bounds", () => {
  const schema = {
    type: "object",
    properties: {
      tags: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: { type: "string", enum: ["a", "b", "c"] },
      },
      score: { type: "number", minimum: 0, maximum: 10 },
      code: { type: "string", minLength: 2, maxLength: 2 },
    },
  };

  assert.equal(validateAgainstSchema({ tags: ["a", "c"], score: 0, code: "😀x" }, schema).valid, true);
  assert.equal(validateAgainstSchema({ tags: [] }, schema).valid, false);
  assert.equal(validateAgainstSchema({ tags: ["a", "b", "c", "a"] }, schema).valid, false);
  assert.equal(validateAgainstSchema({ tags: ["z"] }, schema).valid, false);
  assert.equal(validateAgainstSchema({ score: -1 }, schema).valid, false);
  assert.equal(validateAgainstSchema({ score: 11 }, schema).valid, false);
  assert.equal(validateAgainstSchema({ code: "a" }, schema).valid, false);
  assert.equal(validateAgainstSchema({ code: "abc" }, schema).valid, false);
});

test("unknown keywords pass silently and boolean/null schemas behave as draft-07", () => {
  const schema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    title: "Ignored title",
    properties: {
      email: { type: "string", format: "email", pattern: "^not-enforced$", xCustom: 123 },
    },
  };
  assert.equal(validateAgainstSchema({ email: "anything" }, schema).valid, true);
  assert.equal(validateAgainstSchema({ anything: 1 }, true).valid, true);
  assert.equal(validateAgainstSchema({ anything: 1 }, null).valid, true);
  assert.equal(validateAgainstSchema({ anything: 1 }, false).valid, false);
});

test("handles -0 enum equality, rejects non-plain objects like Date, respects patternProperties, and survives cyclic schemas", () => {
  assert.equal(validateAgainstSchema(-0, { enum: [0] }).valid, true);
  assert.equal(validateAgainstSchema(new Date(), { type: "object" }).valid, false);
  assert.equal(
    validateAgainstSchema(
      { x_foo: 1 },
      { type: "object", patternProperties: { "^x_": { type: "number" } }, additionalProperties: false },
    ).valid,
    true,
  );

  // Cyclic schema must not overflow the stack, while shared non-cyclic sibling refs still validate.
  const cyclic = { type: "object", properties: {} };
  cyclic.properties.child = cyclic;
  assert.equal(validateAgainstSchema({ child: { child: {} } }, cyclic).valid, true);

  const sharedProp = { type: "string", minLength: 2 };
  const siblingSchema = { type: "object", properties: { a: sharedProp, b: sharedProp } };
  assert.equal(validateAgainstSchema({ a: "ok", b: "x" }, siblingSchema).valid, false);
});

const COERCE_SCHEMA = {
  type: "object",
  required: ["uid"],
  properties: {
    uid: { type: "string" },
    rows: { type: "array", items: { type: "array", items: { type: "string" } } },
    options: { type: "object", properties: { limit: { type: "integer" } } },
    limit: { type: "integer", minimum: 1 },
    ratio: { type: "number" },
    flag: { type: "boolean" },
    label: { type: ["string", "number"] },
    nums: { type: "array", items: { type: "integer" } },
  },
};

test("coerceArgsToSchema parses a JSON-object string at the top level only", () => {
  const parsed = coerceArgsToSchema(' {"uid":"a1","limit":"3"} ', COERCE_SCHEMA);
  assert.deepEqual(parsed.value, { uid: "a1", limit: 3 });
  assert.deepEqual(parsed.coerced, ["$", "$.limit"]);

  for (const bad of ["not-json", "", "[1,2]", "{broken", '"{}"']) {
    const out = coerceArgsToSchema(bad, COERCE_SCHEMA);
    assert.equal(out.value, bad);
    assert.deepEqual(out.coerced, []);
  }
  const arr = [1, 2];
  assert.equal(coerceArgsToSchema(arr, COERCE_SCHEMA).value, arr);
  assert.equal(coerceArgsToSchema(null, COERCE_SCHEMA).value, null);
});

test("coerceArgsToSchema repairs JSON arrays/objects, numbers, integers and booleans without mutating input", () => {
  const input = {
    uid: "42",
    rows: '[["a","b"],["c","d"]]',
    options: '{"limit":"7"}',
    limit: " 10 ",
    ratio: "-1.5e2",
    flag: "TRUE",
    label: "12",
    nums: ["1", 2, "3"],
  };
  const snapshot = JSON.stringify(input);
  const { value, coerced } = coerceArgsToSchema(input, COERCE_SCHEMA);
  assert.deepEqual(value, {
    uid: "42",
    rows: [["a", "b"], ["c", "d"]],
    options: { limit: 7 },
    limit: 10,
    ratio: -150,
    flag: true,
    label: "12",
    nums: [1, 2, 3],
  });
  assert.deepEqual(coerced, [
    "$.rows",
    "$.options",
    "$.options.limit",
    "$.limit",
    "$.ratio",
    "$.flag",
    "$.nums[0]",
    "$.nums[2]",
  ]);
  assert.equal(JSON.stringify(input), snapshot);
  assert.notEqual(value, input);
  assert.equal(validateAgainstSchema(value, COERCE_SCHEMA).valid, true);

  assert.deepEqual(coerceArgsToSchema({ uid: "x", flag: " false " }, COERCE_SCHEMA).value.flag, false);
  const untouched = { uid: "x", limit: 3 };
  const same = coerceArgsToSchema(untouched, COERCE_SCHEMA);
  assert.equal(same.value, untouched);
  assert.deepEqual(same.coerced, []);
});

test("coerceArgsToSchema refuses invalid strings so validation still fails clearly", () => {
  for (const bad of ["pink", "", "NaN", "Infinity", "1.5", "0x10", "1e400"]) {
    const { value, coerced } = coerceArgsToSchema({ uid: "x", limit: bad }, COERCE_SCHEMA);
    assert.equal(value.limit, bad, `limit ${JSON.stringify(bad)} must stay a string`);
    assert.deepEqual(coerced, []);
    assert.equal(validateAgainstSchema(value, COERCE_SCHEMA).valid, false);
  }
  assert.equal(coerceArgsToSchema({ uid: "x", ratio: "1.5" }, COERCE_SCHEMA).value.ratio, 1.5);
  assert.equal(coerceArgsToSchema({ uid: "x", flag: "yes" }, COERCE_SCHEMA).value.flag, "yes");
  assert.equal(coerceArgsToSchema({ uid: "x", rows: '{"a":1}' }, COERCE_SCHEMA).value.rows, '{"a":1}');
  assert.equal(coerceArgsToSchema({ uid: "x", options: "[1]" }, COERCE_SCHEMA).value.options, "[1]");
  assert.equal(coerceArgsToSchema({ uid: "x", rows: "[oops" }, COERCE_SCHEMA).value.rows, "[oops");
});

test("coerceArgsToSchema survives cyclic and deeply nested schemas", () => {
  const cyclic = { type: "object", properties: { n: { type: "integer" } } };
  cyclic.properties.child = cyclic;
  const { value } = coerceArgsToSchema({ n: "1", child: { n: "2", child: { n: "3" } } }, cyclic);
  assert.equal(value.n, 1);
  assert.equal(typeof value.child, "object");

  let deep = { type: "integer" };
  for (let i = 0; i < 200; i += 1) deep = { type: "object", properties: { x: deep } };
  let arg = "5";
  for (let i = 0; i < 200; i += 1) arg = { x: arg };
  assert.doesNotThrow(() => coerceArgsToSchema(arg, deep));
});

test("validateAgainstSchema enforces const", () => {
  assert.equal(validateAgainstSchema("v1", { const: "v1" }).valid, true);
  const bad = validateAgainstSchema({ mode: "v2" }, { type: "object", properties: { mode: { const: "v1" } } });
  assert.equal(bad.valid, false);
  assert.match(bad.errors[0], /\$\.mode: must be equal to "v1"/);
  assert.equal(validateAgainstSchema({ a: [1] }, { const: { a: [1] } }).valid, true);
  assert.equal(validateAgainstSchema(null, { const: null }).valid, true);
  assert.equal(validateAgainstSchema(0, { const: null }).valid, false);
});

test("formatSchemaSummary renders a compact required-first signature", () => {
  const schema = {
    type: "object",
    required: ["uid", "rows"],
    properties: {
      direction: { type: "string", enum: ["asc", "desc"] },
      uid: { type: "string" },
      limit: { type: "integer" },
      rows: { type: "array", items: { type: "array", items: { type: "string" } } },
      id: { type: ["string", "number"] },
      kind: { const: "grid" },
      many: { enum: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] },
      nested: { type: "object", properties: { x: { type: "string" } } },
      loose: {},
      list: { type: "array" },
    },
  };
  assert.equal(
    formatSchemaSummary(schema),
    "uid*: string, rows*: array<array<string>>, direction: enum[asc|desc], limit: integer, id: string|number, kind: const=\"grid\", many: enum[a|b|c|d|e|f|g|h|...], nested: object, loose: any, list: array",
  );
  assert.equal(formatSchemaSummary({ type: "object", properties: {} }), "(no parameters)");
  assert.equal(formatSchemaSummary({ type: "object" }), "(no parameters)");
  assert.equal(formatSchemaSummary(null), "(no parameters)");

  const short = formatSchemaSummary(schema, { maxChars: 60 });
  assert.ok(short.length <= 60, short);
  assert.match(short, /^uid\*: string, rows\*: array<array<string>>, … \(\+8 more\)$/);
  const tiny = formatSchemaSummary(schema, { maxChars: 10 });
  assert.ok(tiny.length <= 10, tiny);

  const cyclic = { type: "object", properties: {} };
  cyclic.properties.self = cyclic;
  cyclic.properties.arr = { type: "array" };
  cyclic.properties.arr.items = cyclic.properties.arr;
  assert.doesNotThrow(() => formatSchemaSummary(cyclic));
});

test("extractSchemaEnumStrings collects enum and const strings once, in order, with a cap", () => {
  const schema = {
    type: "object",
    properties: {
      status: { type: "string", enum: ["In Review", "Done", 3, null] },
      filter: {
        type: "array",
        items: { anyOf: [{ const: "Waiting" }, { enum: ["Done", "Blocked"] }] },
      },
      meta: { type: "object", additionalProperties: { enum: ["  extra  "] } },
    },
    $defs: { mode: { enum: ["fast"] } },
  };
  assert.deepEqual(extractSchemaEnumStrings(schema), ["In Review", "Done", "Waiting", "Blocked", "extra", "fast"]);
  assert.deepEqual(extractSchemaEnumStrings(schema, { maxValues: 2 }), ["In Review", "Done"]);
  assert.deepEqual(extractSchemaEnumStrings(null), []);

  const cyclic = { type: "object", properties: { s: { enum: ["x"] } } };
  cyclic.properties.child = cyclic;
  assert.deepEqual(extractSchemaEnumStrings(cyclic), ["x"]);
});

test("coerceArgsToSchema turns \"null\" into null only where null is allowed and a string is not", () => {
  const schema = { type: "object", properties: { due: { type: ["integer", "null"] }, note: { type: ["string", "null"] } } };
  const out = coerceArgsToSchema({ due: "null", note: "null" }, schema);
  assert.equal(out.value.due, null);
  assert.equal(out.value.note, "null");
  assert.deepEqual(out.coerced, ["$.due"]);
  assert.equal(coerceArgsToSchema({ due: "null" }, { type: "object", properties: { due: { type: "integer" } } }).value.due, "null");
});

test("coerceArgsToSchema leaves whole numbers past 2^53 as strings so ids keep their digits", () => {
  const schema = { type: "object", properties: { id: { type: "integer" }, n: { type: "number" }, small: { type: "integer" } } };
  const out = coerceArgsToSchema({ id: "12345678901234567890", n: "98765432109876543210", small: "9007199254740991" }, schema);
  assert.equal(out.value.id, "12345678901234567890");
  assert.equal(out.value.n, "98765432109876543210");
  assert.equal(out.value.small, 9007199254740991);
  assert.equal(validateAgainstSchema(out.value, schema).valid, false);
  assert.equal(coerceArgsToSchema({ n: "1.5e3" }, schema).value.n, 1500);
});
