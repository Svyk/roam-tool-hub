import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_DESCRIPTION_CHARS,
  MAX_EXAMPLES,
  MAX_GUIDE_CHARS,
  MAX_KEYWORDS,
  MAX_SUMMARY_CHARS,
  MAX_TOOL_DESCRIPTION_CHARS,
} from "../src/constants.js";
import { isToolReadOnly, readRegistrySnapshot, truncateText } from "../src/registry.js";

test("isToolReadOnly treats only readOnly: true (without isMutating: true) as read-only", () => {
  assert.equal(isToolReadOnly({ readOnly: true }), true);
  assert.equal(isToolReadOnly({ readOnly: true, isMutating: false }), true);
  assert.equal(isToolReadOnly({ readOnly: true, isMutating: true }), false);
  assert.equal(isToolReadOnly({ readOnly: false }), false);
  assert.equal(isToolReadOnly({ isMutating: false }), false);
  assert.equal(isToolReadOnly({}), false);
});

test("readRegistrySnapshot normalizes entries, skips malformed tools, deduplicates, and derives summaries", () => {
  const longDesc = "A".repeat(450);
  const registry = {
    "zeta-ext": {
      name: "Zeta Tools",
      version: "1.2.3",
      tools: [
        { name: "z_read", readOnly: true, description: longDesc, execute: () => ({ ok: true }) },
        { name: "z_read", readOnly: false, description: "duplicate ignored", execute: () => ({}) },
        { name: "z_write", description: "Mutate something.", execute: () => ({ ok: true }) },
        { name: "z_broken_no_exec", description: "missing execute" },
        null,
      ],
    },
    "alpha-ext": {
      name: "Alpha Tools",
      description: "  Custom   description\nwith lines. ",
      tools: [
        { name: "a_one", readOnly: true, description: "Read alpha.", parameters: { type: "object" }, execute: () => 1 },
      ],
    },
    "empty-ext": {
      name: "Empty",
      tools: [],
    },
    "invalid-ext": "not-an-object",
  };

  const snap = readRegistrySnapshot(() => registry);
  assert.deepEqual(snap.extensions.map((e) => e.key), ["alpha-ext", "zeta-ext"]);

  const alpha = snap.byKey.get("alpha-ext");
  assert.equal(alpha.summary, "Custom description with lines.");
  assert.equal(alpha.readCount, 1);
  assert.equal(alpha.writeCount, 0);

  const zeta = snap.byKey.get("zeta-ext");
  assert.equal(zeta.toolCount, 2);
  assert.equal(zeta.readCount, 1);
  assert.equal(zeta.writeCount, 1);
  assert.equal(zeta.version, "1.2.3");

  const zRead = snap.toolsById.get("zeta-ext/z_read");
  assert.equal(zRead.readOnly, true);
  assert.equal(zRead.description.length, 450);
  assert.equal(zRead.shortDescription.length, MAX_TOOL_DESCRIPTION_CHARS);
  assert.equal(zRead.shortDescription.endsWith("…"), true);

  assert.equal(truncateText("hello   world", 20), "hello world");
});

test("readRegistrySnapshot keeps an extension guide: collapsed, cut to the limit, empty when absent", () => {
  const registry = {
    guided: {
      name: "Guided",
      guide: `  Use   these\ntools.  ${"x".repeat(2000)}`,
      tools: [{ name: "g_one", readOnly: true, description: "One.", execute: () => 1 }],
    },
    plain: { name: "Plain", tools: [{ name: "p_one", execute: () => 1 }] },
    odd: { name: "Odd", guide: 42, tools: [{ name: "o_one", execute: () => 1 }] },
    blank: { name: "Blank", guide: "   ", tools: [{ name: "b_one", execute: () => 1 }] },
  };
  const snap = readRegistrySnapshot(() => registry);
  const guided = snap.byKey.get("guided").guide;
  assert.equal(guided.length, MAX_GUIDE_CHARS);
  assert.ok(guided.startsWith("Use these tools. xxx"));
  assert.equal(guided.endsWith("…"), true);
  assert.equal(snap.byKey.get("plain").guide, "");
  assert.equal(snap.byKey.get("odd").guide, "");
  assert.equal(snap.byKey.get("blank").guide, "");
});

test("readRegistrySnapshot keeps description, keywords, examples and nativeExtension on extensions", () => {
  const manyKeywords = Array.from({ length: 40 }, (_, i) => `kw${i}`);
  const manyExamples = Array.from({ length: 30 }, (_, i) => `example ${i}`);
  const registry = {
    tasks: {
      name: "Tasks",
      description: `  Track   tasks.\n${"d".repeat(400)}`,
      keywords: ["  todo ", "TODO", "task", 5, "", "x".repeat(100), ...manyKeywords],
      examples: ["what is due today?", "What is due today?", null, ...manyExamples],
      nativeExtension: " https://x.github.io/tasks/ ",
      tools: [{ name: "t_one", readOnly: true, description: "One.", execute: () => 1 }],
    },
    bare: { name: "Bare", tools: [{ name: "b_one", execute: () => 1 }] },
  };
  const snap = readRegistrySnapshot(() => registry);
  const tasks = snap.byKey.get("tasks");
  assert.equal(tasks.description.length, MAX_DESCRIPTION_CHARS);
  assert.ok(tasks.description.startsWith("Track tasks. ddd"));
  assert.equal(tasks.summary.length, MAX_SUMMARY_CHARS);
  assert.equal(tasks.keywords.length, MAX_KEYWORDS);
  assert.deepEqual(tasks.keywords.slice(0, 3), ["todo", "task", `${"x".repeat(47)}…`]);
  assert.equal(tasks.examples.length, MAX_EXAMPLES);
  assert.deepEqual(tasks.examples.slice(0, 2), ["what is due today?", "example 0"]);
  assert.equal(tasks.nativeExtension, "https://x.github.io/tasks/");

  const bare = snap.byKey.get("bare");
  assert.equal(bare.description, "");
  assert.deepEqual(bare.keywords, []);
  assert.deepEqual(bare.examples, []);
  assert.equal(bare.nativeExtension, null);
  assert.deepEqual(snap.nativeMeta, []);
});

test("readRegistrySnapshot carries tool keywords, examples, destructive and confirm flags", () => {
  const registry = {
    ext: {
      name: "Ext",
      tools: [
        {
          name: "wipe",
          description: "Delete everything.",
          destructive: true,
          confirm: "always",
          keywords: ["purge", "Purge", "clear"],
          examples: ["delete all rows"],
          execute: () => 1,
        },
        { name: "soft", destructive: "yes", confirm: "default", execute: () => 1 },
        { name: "plain", confirm: "never", keywords: "nope", execute: () => 1 },
      ],
    },
  };
  const snap = readRegistrySnapshot(() => registry);
  const wipe = snap.toolsById.get("ext/wipe");
  assert.equal(wipe.destructive, true);
  assert.equal(wipe.confirm, "always");
  assert.deepEqual(wipe.keywords, ["purge", "clear"]);
  assert.deepEqual(wipe.examples, ["delete all rows"]);
  const soft = snap.toolsById.get("ext/soft");
  assert.equal(soft.destructive, false);
  assert.equal(soft.confirm, "default");
  const plain = snap.toolsById.get("ext/plain");
  assert.equal(plain.confirm, null);
  assert.deepEqual(plain.keywords, []);
  assert.deepEqual(plain.examples, []);
});

test("readRegistrySnapshot keeps guide-only native entries in nativeMeta, not in extensions", () => {
  const registry = {
    "plexus-meta": {
      nativeExtension: "https://svyk.github.io/plexus-diagram/",
      name: "Plexus Diagram",
      guide: "Diagrams live in   blocks.",
      keywords: ["diagram", "flowchart"],
      examples: ["draw a flowchart"],
    },
    "native-empty-tools": { nativeExtension: "plexus-x", description: "Only words.", tools: [] },
    "native-no-meta": { nativeExtension: "plexus-y" },
    "no-native": { name: "No Native", guide: "Guide but no tools." },
    "blank-native": { nativeExtension: "   ", name: "Blank", tools: [] },
  };
  const snap = readRegistrySnapshot(() => registry);
  assert.deepEqual(snap.extensions, []);
  assert.equal(snap.byKey.size, 0);
  assert.deepEqual(snap.nativeMeta, [
    {
      key: "plexus-meta",
      nativeExtension: "https://svyk.github.io/plexus-diagram/",
      name: "Plexus Diagram",
      description: "",
      guide: "Diagrams live in blocks.",
      keywords: ["diagram", "flowchart"],
      examples: ["draw a flowchart"],
    },
    {
      key: "native-empty-tools",
      nativeExtension: "plexus-x",
      name: "native-empty-tools",
      description: "Only words.",
      guide: "",
      keywords: [],
      examples: [],
    },
  ]);
  assert.deepEqual(readRegistrySnapshot(() => null).nativeMeta, []);
});

test("multi-tool extensions without a description get a capability summary", () => {
  const tool = (name, description = "") => ({ name, readOnly: true, description, execute: () => 1 });
  const registry = {
    "better-tasks": {
      name: "Better Tasks",
      tools: [
        tool("bt_search", "Search tasks by text, status, due date or project. Returns uids."),
        tool("bt_create"),
        tool("bt_modify"),
        tool("bt_snooze"),
        tool("bt_delete"),
        tool("bt_get_projects", "List projects tracked by Better Tasks."),
        tool("bt_get_waiting_for", "List waiting-for values."),
        tool("bt_get_analytics"),
        tool("bt_templates"),
      ],
    },
    "roam-grid": {
      name: "Roam Grid",
      tools: [
        tool("rg_list_grids", "List every enhanced grid with uid, mode, rows, cols."),
        tool("rg_get_grid"),
        tool("rg_create_table"),
        tool("rg_set_cell"),
        tool("rg_fill"),
        tool("rg_sort"),
        tool("rg_formula"),
        tool("rg_insert_rows"),
        tool("rg_insert_cols"),
        tool("rg_chart"),
      ],
    },
    mixed: {
      name: "Mixed",
      tools: [tool("ping_server"), tool("echo_text"), tool("caret_set_look")],
    },
    many: {
      name: "Many",
      tools: Array.from({ length: 40 }, (_, i) => tool(`m_verb${i}_thing`)),
    },
    "one-verb": {
      name: "One Verb",
      tools: Array.from({ length: 40 }, (_, i) => tool(`m_action_number_${i}_${"z".repeat(i % 5)}`)),
    },
    short: {
      name: "Short",
      tools: [tool("add_item", "Add an item."), tool("list_items", "List items in the cart. Long tail."), tool("remove_item")],
    },
    pair: {
      name: "Pair",
      tools: [tool("p_a", "First one. More."), tool("p_b", "Second one.")],
    },
  };
  const snap = readRegistrySnapshot(() => registry);
  assert.equal(
    snap.byKey.get("better-tasks").summary,
    "Tools: search, create, modify, snooze, delete, get projects/waiting for/analytics, templates",
  );
  assert.equal(
    snap.byKey.get("roam-grid").summary,
    "Tools: list grids, get grid, create table, set cell, fill, sort, formula, insert rows/cols, chart",
  );
  assert.equal(snap.byKey.get("short").summary, "List items in the cart. Tools: add item, list items, remove item");
  assert.equal(snap.byKey.get("mixed").summary, "Tools: ping server, echo text, set look");
  const many = snap.byKey.get("many").summary;
  assert.ok(many.length <= MAX_SUMMARY_CHARS, many);
  assert.match(many, /^Tools: verb0 thing, verb1 thing, /);
  assert.ok(many.endsWith(", …"), many);
  const oneVerb = snap.byKey.get("one-verb").summary;
  assert.ok(oneVerb.length <= MAX_SUMMARY_CHARS, oneVerb);
  assert.match(oneVerb, /^Tools: action number 0\/number 1 z\//);
  assert.ok(oneVerb.endsWith("…"), oneVerb);
  assert.equal(snap.byKey.get("pair").summary, "First one. Second one.");
});

test("truncateText cuts at a word boundary and never leaves half a word", () => {
  const text = "Read the backlinks of a page and return each reference with its block text";
  const cut = truncateText(text, 40);
  assert.ok(cut.length <= 40, cut);
  assert.ok(cut.endsWith("…"));
  const words = new Set(text.split(" "));
  for (const word of cut.slice(0, -1).split(" ")) assert.ok(words.has(word), `"${word}" is a cut word in "${cut}"`);
  assert.doesNotMatch(truncateText("Find every reference to a page", 26), /refe…/);
  // A single long word still cuts hard, and surrogate pairs are never split.
  assert.equal(truncateText("x".repeat(30), 10), `${"x".repeat(9)}…`);
  const emoji = `${"a ".repeat(3)}${"😀".repeat(10)}`;
  assert.doesNotMatch(truncateText(emoji, 12), /[\uD800-\uDBFF]…$/);
  // A cut that lands exactly on a word end keeps that word.
  assert.equal(truncateText("alpha beta gamma delta", 11), "alpha beta…");
});

test("readRegistrySnapshot ignores keys that start with native:", () => {
  const tool = { name: "t_read", readOnly: true, description: "Read.", execute: () => 1 };
  const snap = readRegistrySnapshot(() => ({
    "native:https": { name: "Fake native", tools: [tool] },
    "NATIVE:other": { name: "Fake native 2", tools: [tool] },
    real: { name: "Real", tools: [tool] },
  }));
  assert.deepEqual(snap.extensions.map((ext) => ext.key), ["real"]);
});
