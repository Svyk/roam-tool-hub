import assert from "node:assert/strict";
import test from "node:test";

import {
  FIND_TOOL_NAME,
  FIND_TOOL_PARAMETERS,
  MAX_GUIDE_CHARS,
  MAX_PRELOAD,
  RUN_TOOL_NAME,
  RUN_TOOL_PARAMETERS,
  ROAM_CHAT_TOOL_NAMES,
  buildChatCatalog,
  deriveChatAccess,
  findExtensionTools,
  isDestructiveIntent,
  isDestructiveToolName,
  isFollowUpPrompt,
  isReadIntent,
  readNativeExtensions,
  renderIndexSection,
  sanitizeSchemaForProvider,
  stemToken,
  suggestTools,
  suggestToolsWithHints,
  tokenize,
} from "../src/chat-catalog.js";
import { MAX_GUIDE_CHARS as CONSTANT_MAX_GUIDE_CHARS } from "../src/constants.js";
import { readRegistrySnapshot } from "../src/registry.js";
import { extensionEnabledSettingId, extensionWriteSettingId } from "../src/settings.js";
import { buildRegistryFromFixture } from "./helpers/fake-pi.js";

function settingsApi(values = {}) {
  return { settings: { canSet: true, get: (key) => (key in values ? values[key] : null) } };
}

function allOn(keys) {
  const values = {};
  for (const key of keys) {
    values[extensionEnabledSettingId(key)] = true;
    values[extensionWriteSettingId(key)] = true;
  }
  return values;
}

function fixtureCatalog({ values, registry = buildRegistryFromFixture(), native = [] } = {}) {
  const snapshot = readRegistrySnapshot(() => registry);
  const keys = [...snapshot.extensions.map((ext) => ext.key), ...native.map((ext) => ext.key)];
  return buildChatCatalog({
    registryExtensions: snapshot.extensions,
    nativeExtensions: native,
    extensionAPI: settingsApi(values ?? allOn(keys)),
  });
}

function simpleExt(key, name, tools, extra = {}) {
  return {
    key,
    name,
    summary: `${name} summary`,
    guide: "",
    tools: tools.map((tool) => ({
      id: `${key}/${tool.name}`,
      name: tool.name,
      description: tool.description ?? `${tool.name} does a thing.`,
      shortDescription: tool.description ?? `${tool.name} does a thing.`,
      readOnly: tool.readOnly === true,
      parameters: tool.parameters ?? { type: "object", properties: {} },
    })),
    ...extra,
  };
}

test("MAX_GUIDE_CHARS lives in constants and is re-exported by the catalog", () => {
  assert.equal(MAX_GUIDE_CHARS, CONSTANT_MAX_GUIDE_CHARS);
  assert.equal(MAX_GUIDE_CHARS, 900);
});

test("write switch off hides writing tools, extension switch off hides the extension, hiddenWriteCount counts", () => {
  const registry = buildRegistryFromFixture();
  const snapshot = readRegistrySnapshot(() => registry);
  const grid = snapshot.byKey.get("roam-grid");

  const readOnly = fixtureCatalog({ values: {} });
  const gridRecord = readOnly.extensions.find((ext) => ext.key === "roam-grid");
  assert.ok(gridRecord.tools.every((tool) => tool.readOnly));
  assert.equal(gridRecord.hiddenWriteCount, grid.writeCount);
  assert.ok(gridRecord.hiddenWriteCount > 0);
  assert.equal(gridRecord.disabledTools.length, grid.writeCount);
  assert.ok(readOnly.disabledTools.some((tool) => tool.name === "rg_sort"));
  assert.equal(readOnly.byName.has("rg_sort"), false);
  assert.equal(readOnly.tools.some((tool) => tool.name === "rg_sort"), false);
  // An extension with no read tools stays listed, with its switched-off writes as metadata only.
  const oblique = readOnly.extensions.find((ext) => ext.key === "oblique-strategies");
  assert.deepEqual(oblique.tools, []);
  assert.deepEqual(oblique.disabledTools.map((tool) => tool.name), ["os_random_strategy"]);
  assert.equal(readOnly.byName.has("os_random_strategy"), false);

  const withWrites = fixtureCatalog({ values: { [extensionWriteSettingId("roam-grid")]: true } });
  assert.equal(withWrites.extensions.find((ext) => ext.key === "roam-grid").hiddenWriteCount, 0);
  assert.ok(withWrites.tools.some((tool) => tool.name === "rg_sort"));

  const off = fixtureCatalog({ values: { ...allOn(["roam-grid"]), [extensionEnabledSettingId("roam-grid")]: false } });
  assert.equal(off.extensions.find((ext) => ext.key === "roam-grid"), undefined);
  assert.equal(off.tools.some((tool) => tool.extensionKey === "roam-grid"), false);
});

test("chat names: plain kept, Roam clashes and duplicates get distinct valid names", () => {
  const extensions = [
    simpleExt("ext-a", "Ext A", [{ name: "plain_tool" }, { name: "search" }, { name: "shared" }, { name: "bad name!" }, { name: "get_page" }]),
    simpleExt("ext-b", "Ext B", [{ name: "shared" }]),
  ];
  const catalog = buildChatCatalog({ registryExtensions: extensions, extensionAPI: settingsApi(allOn(["ext-a", "ext-b"])) });
  const byId = new Map(catalog.tools.map((tool) => [tool.id, tool.chatName]));
  assert.equal(byId.get("ext-a/plain_tool"), "plain_tool");
  assert.equal(byId.get("ext-a/search"), "ext-a__search");
  assert.equal(byId.get("ext-a/get_page"), "ext-a__get_page");
  assert.equal(byId.get("ext-a/shared"), "shared");
  assert.equal(byId.get("ext-b/shared"), "ext-b__shared");
  assert.equal(byId.get("ext-a/bad name!"), "bad_name");
  const names = catalog.tools.map((tool) => tool.chatName);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(names.includes(FIND_TOOL_NAME), false);
});

test("chat names stay valid for a very long or empty-after-cleaning name", () => {
  const extensions = [simpleExt("ext-a", "Ext A", [{ name: "x".repeat(100) }, { name: "!!!" }])];
  const catalog = buildChatCatalog({ registryExtensions: extensions, extensionAPI: settingsApi(allOn(["ext-a"])) });
  for (const tool of catalog.tools) assert.match(tool.chatName, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(new Set(catalog.tools.map((tool) => tool.chatName)).size, 2);
});

test("readNativeExtensions groups by extension, strips the id prefix, maps scope, drops Tool Hub's own group", () => {
  const raw = [
    { tool: "https://x.github.io/plexus-diagram//add_cards", extension: "https://x.github.io/plexus-diagram/", description: "Add cards. More.", scope: "edit", inputSchema: { type: "object", properties: { n: { type: "number" } } } },
    { tool: "https://x.github.io/plexus-diagram//list_cards", extension: "https://x.github.io/plexus-diagram/", description: "List cards.", scope: "read" },
    { tool: "https://hub.example/tool-hub//list_extensions", extension: "https://hub.example/tool-hub/", description: "x", scope: "read" },
    { tool: "https://hub.example/tool-hub//describe_tools", extension: "https://hub.example/tool-hub/", description: "x", scope: "read" },
    { tool: "https://hub.example/tool-hub//run_read_tool", extension: "https://hub.example/tool-hub/", description: "x", scope: "read" },
    { tool: "", description: "ignored" },
    null,
  ];
  const extensions = readNativeExtensions(raw);
  assert.equal(extensions.length, 1);
  const [ext] = extensions;
  assert.equal(ext.key, "native:https://x.github.io/plexus-diagram/");
  assert.equal(ext.name, "Plexus Diagram");
  assert.equal(ext.native, true);
  assert.deepEqual(ext.tools.map((tool) => tool.name), ["add_cards", "list_cards"]);
  assert.equal(ext.tools[0].readOnly, false);
  assert.equal(ext.tools[1].readOnly, true);
  assert.equal(ext.tools[0].id, "https://x.github.io/plexus-diagram//add_cards");
  assert.equal(ext.readCount, 1);
  assert.equal(ext.writeCount, 1);
  assert.deepEqual(readNativeExtensions(null), []);
});

test("native tools join the catalog under their prefixed key", () => {
  const native = readNativeExtensions([
    { tool: "https://x.github.io/plexus-diagram//search", extension: "https://x.github.io/plexus-diagram/", description: "Search cards.", scope: "read" },
  ]);
  const catalog = fixtureCatalog({ native });
  const tool = catalog.tools.find((entry) => entry.native);
  assert.equal(tool.chatName, "plexus-diagram__search");
  assert.equal(tool.extensionKey, "native:https://x.github.io/plexus-diagram/");
});

test("deriveChatAccess reads Roam's tool list", () => {
  assert.equal(deriveChatAccess(["get_page", "search", "create_block", "update_block"]), "edit");
  assert.equal(deriveChatAccess(["get_page", "create_block"]), "append");
  assert.equal(deriveChatAccess(["get_page", "search"]), "read");
  assert.equal(deriveChatAccess(undefined), "read");
});

test("suggestTools picks the right tools for clear requests", () => {
  const catalog = fixtureCatalog();
  const names = (text, options) => suggestTools(catalog, text, { access: "edit", ...options }).map((tool) => tool.chatName);

  const sort = names("Sort the grocery table by price, highest first");
  assert.ok(sort.includes("rg_sort"), sort.join());
  assert.ok(sort.includes("rg_list_grids"), sort.join());

  const task = names("Create a task to call the dentist, due Friday, in the Health project");
  assert.ok(task.includes("bt_create"), task.join());
  assert.ok(task.includes("bt_search"), task.join());

  assert.deepEqual(names("Give me an oblique strategy for this draft"), ["os_random_strategy"]);
  assert.ok(names("What are my waiting-for items?").includes("bt_get_waiting_for"));
  assert.ok(names("Export every task in my graph as CSV.").includes("bt_export"));
});

function fullNativeRaw() {
  return [
    {
      tool: "https://svyk.github.io/plexus-diagram//list_boards",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Lists the Plexus whiteboards in this graph with their uid, title, page and card count. Use it first to find a board uid. Up to 200 boards.",
      scope: "read",
      inputSchema: { type: "object", properties: { page: { type: "string" } } },
    },
    {
      tool: "https://svyk.github.io/plexus-diagram//read_board",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Reads one Plexus board: its outline as text, plus every section, card and arrow with world rectangles. Use it before changing a board. Returns at most 500 cards and 40000 characters of text.",
      scope: "read",
      inputSchema: { type: "object", properties: { board: { type: "string" } }, required: ["board"] },
    },
    {
      tool: "https://svyk.github.io/plexus-diagram//add_cards",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Adds cards to a board. Each card is plain text, one [[Page]] link or one ((block uid)).",
      scope: "edit",
      inputSchema: { type: "object", properties: { board: { type: "string" }, cards: { type: "array" }, section: { type: "string" } } },
    },
    {
      tool: "https://svyk.github.io/plexus-diagram//add_section",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Adds an empty titled section (a frame that groups cards) to a board.",
      scope: "append",
      inputSchema: { type: "object", properties: { board: { type: "string" }, title: { type: "string" } } },
    },
    {
      tool: "https://svyk.github.io/plexus-diagram//connect_cards",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Draws an arrow between two items on a board, with an optional label.",
      scope: "append",
      inputSchema: { type: "object", properties: { board: { type: "string" }, from: { type: "string" }, to: { type: "string" } } },
    },
    {
      tool: "https://svyk.github.io/plexus-diagram//arrange_board",
      extension: "https://svyk.github.io/plexus-diagram/",
      description: "Re-lays out cards in a grid, a row, a column or an outline.",
      scope: "edit",
      inputSchema: { type: "object", properties: { board: { type: "string" }, mode: { type: "string" } } },
    },
    {
      tool: "https://svyk.github.io/Roam-Task-Status-Tags//list_statuses",
      extension: "https://svyk.github.io/Roam-Task-Status-Tags/",
      description: "Lists every task status configured in this graph with its tag, group (task, media, or extra), whether click-to-cycle visits it, and the tag format used on task blocks.",
      scope: "read",
      inputSchema: { type: "object", properties: {} },
    },
    {
      tool: "https://svyk.github.io/Roam-Task-Status-Tags//get_task_status",
      extension: "https://svyk.github.io/Roam-Task-Status-Tags/",
      description: "Reads the current workflow status and TODO/DONE state for 1 to 50 blocks by uid.",
      scope: "read",
      inputSchema: { type: "object", properties: { uids: { type: "array" } } },
    },
    {
      tool: "https://svyk.github.io/Roam-Task-Status-Tags//list_tasks",
      extension: "https://svyk.github.io/Roam-Task-Status-Tags/",
      description: "Lists tasks that carry a configured task status tag, optionally filtered to one status.",
      scope: "read",
      inputSchema: { type: "object", properties: { status: { type: "string" }, include_done: { type: "boolean" }, limit: { type: "integer" } } },
    },
    {
      tool: "https://svyk.github.io/Roam-Task-Status-Tags//status_counts",
      extension: "https://svyk.github.io/Roam-Task-Status-Tags/",
      description: "Counts tasks per configured status across the graph, including statuses with zero tasks.",
      scope: "read",
      inputSchema: { type: "object", properties: { include_done: { type: "boolean" } } },
    },
    {
      tool: "https://svyk.github.io/Roam-Task-Status-Tags//set_task_status",
      extension: "https://svyk.github.io/Roam-Task-Status-Tags/",
      description: "Sets or clears the workflow status on 1 to 10 existing TODO or DONE tasks.",
      scope: "edit",
      inputSchema: { type: "object", properties: { changes: { type: "array" } } },
    },
  ];
}

function fullCatalog() {
  const registry = buildRegistryFromFixture();
  const snapshot = readRegistrySnapshot(() => registry);
  const native = readNativeExtensions(fullNativeRaw());
  const values = allOn(snapshot.extensions.map((ext) => ext.key));
  for (const ext of native) {
    values[extensionEnabledSettingId(ext.key)] = true;
    values[extensionWriteSettingId(ext.key)] = false;
  }
  return fixtureCatalog({ registry, native, values });
}

test("suggestTools stays quiet on everyday notes and false-compound traps with full fixture and native tools", () => {
  const catalog = fullCatalog();
  const quietPrompts = [
    "Rewrite this note so the tone is more comfortable and natural.",
    "Make a roast vegetables shopping list on today's daily note.",
    "What are two alternative phrasings for this opening paragraph?",
    "What keyboard shortcuts move a block up and down in Roam?",
    "Clean up the formatting of this text I pasted from my clipboard.",
    "Draft a morning dispatch note for the sanitation shift lead.",
    "Check if there are any vendor discounts mentioned in Lab Supplies.",
    "Sketch a text flowchart of the pasteurization decision tree.",
    "Write a detailed summary of Out of the Silent Planet.",
    "Suggest a crisper title for today's meeting notes.",
    "Exporting my notes to PDF after proofreading.",
    "Please proofread this paragraph and make a checklist",
    "Export my graph to an Anki flashcard deck (.apkg) and email it to me.",
  ];
  for (const text of quietPrompts) {
    assert.deepEqual(
      suggestTools(catalog, text, { access: "edit" }).map((tool) => tool.chatName),
      [],
      text,
    );
  }
});

test("suggestTools uses query aliases to match whiteboards, spreadsheets, datagrids, subtasks and todos", () => {
  const catalog = fullCatalog();
  const names = (text) => suggestTools(catalog, text, { access: "edit" }).map((tool) => tool.chatName);

  const boards = names("What whiteboards do I have, and what's on the smallest one?");
  assert.ok(boards.includes("list_boards"), boards.join());
  assert.ok(boards.includes("read_board"), boards.join());

  const spreadsheets = names("Do I have any spreadsheets tracking weekly expenses?");
  assert.ok(spreadsheets.includes("rg_list_grids"), spreadsheets.join());

  const datagrids = names("List all datagrids on this page.");
  assert.ok(datagrids.includes("rg_list_grids"), datagrids.join());

  const subtasks = suggestTools(catalog, "Show me all open subtasks due this week.", { access: "edit" });
  assert.ok(
    subtasks.some((tool) => tool.extensionKey === "better-tasks" && tool.readOnly),
    subtasks.map((t) => t.chatName).join(),
  );

  const todos = suggestTools(catalog, "Show my overdue todos", { access: "edit" });
  assert.ok(
    todos.some((tool) => tool.extensionKey === "better-tasks" && tool.readOnly),
    todos.map((t) => t.chatName).join(),
  );

  assert.ok(names("Export every task in my graph as CSV.").includes("bt_export"));
});

test("suggestTools finds a request in the middle of an 87-token prompt and keeps head and tail past 120 tokens", () => {
  const catalog = fullCatalog();
  const fillerA = [
    "During Monday morning lab review we discussed pasteurization temperatures microbial lethality",
    "decimal reduction times spore germination kinetics stainless steel surface roughness hygienic",
    "welding standards cleanroom pressure differentials air filtration efficiency gowning compliance",
    "operator handwashing logs shift handover checklists reagent expiration dates incubator",
  ].join(" ");
  const fillerB = [
    "Furthermore Tuesday afternoon notes covered supplier certificates mycotoxin screening heavy",
    "metal limits infant fortification premix homogeneity dry blending validation",
    "environmental monitoring zones Listeria monocytogenes Cronobacter sakazakii swabbing locations",
    "corrective action root cause investigations regulatory inspection readiness audit trails",
  ].join(" ");
  const middlePrompt = `${fillerA} Please sort the swabbing table by zone using the context below: ${fillerB} thermal profiling verification`;
  const middleTokens = tokenize(middlePrompt);
  assert.equal(middleTokens.length, 87, `expected 87 tokens, got ${middleTokens.length}`);
  const middleNames = suggestTools(catalog, middlePrompt, { access: "edit" }).map((tool) => tool.chatName);
  assert.ok(middleNames.includes("rg_sort"), middleNames.join());

  const extraFiller = Array.from({ length: 50 }, (_, i) => `appendixtoken${i}`).join(" ");
  const longText = `${fillerA} ${extraFiller} ${fillerB}`;
  assert.ok(tokenize(longText).length > 120);
  const tailAsk = `${longText} After all that background, please check what task statuses are configured and give me an oblique strategy.`;
  const tailNames = suggestTools(catalog, tailAsk, { access: "edit" }).map((tool) => tool.chatName);
  assert.ok(tailNames.includes("os_random_strategy"), tailNames.join());
  assert.ok(tailNames.includes("list_statuses"), tailNames.join());

  const headAsk = `Give me an oblique strategy for these notes: ${longText}`;
  const headNames = suggestTools(catalog, headAsk, { access: "edit" }).map((tool) => tool.chatName);
  assert.ok(headNames.includes("os_random_strategy"), headNames.join());
});

test("suggestTools ignores template tools as companions and picks locators by score first", () => {
  const catalog = fullCatalog();
  const createTask = suggestTools(
    catalog,
    "Create a task '[stress] Review lab checklist' due December 2, 2026 in the project Stress Test",
    { access: "edit" },
  ).map((tool) => tool.chatName);
  assert.ok(createTask.includes("bt_create"), createTask.join());
  assert.ok(createTask.includes("bt_search"), createTask.join());
  assert.equal(createTask.includes("bt_list_templates"), false, createTask.join());

  const withTemplateExcluded = suggestTools(
    catalog,
    "Modify the calibration task uid k9Lm2pQr8 so its priority is high.",
    { access: "edit", exclude: ["bt_list_templates"] },
  ).map((tool) => tool.chatName);
  assert.ok(withTemplateExcluded.includes("bt_modify"), withTemplateExcluded.join());
  assert.ok(withTemplateExcluded.includes("bt_search"), withTemplateExcluded.join());

  const formulaFollowUp = suggestTools(
    catalog,
    "Add a bottom row named Total with formulas summing the Caffeine and Price columns",
    { access: "edit", exclude: ["rg_list_grids", "rg_get_grid"] },
  ).map((tool) => tool.chatName);
  assert.ok(formulaFollowUp.includes("rg_add_formula"), formulaFollowUp.join());
  assert.equal(formulaFollowUp.includes("rg_list_templates"), false, formulaFollowUp.join());

  // Locator is chosen by score first (highest score beats earlier registration order),
  // and a template tool is never selected as a companion.
  const custom = buildChatCatalog({
    registryExtensions: [
      simpleExt("widgets", "Widgets", [
        { name: "w_list_templates", readOnly: true, description: "List saved widget templates." },
        { name: "w_list_alpha", readOnly: true, description: "List alpha entries." },
        { name: "w_search_sprockets", readOnly: true, description: "Search sprockets by label." },
        { name: "w_update_sprocket", readOnly: false, description: "Update a sprocket calibration value." },
      ]),
    ],
    extensionAPI: settingsApi(allOn(["widgets"])),
  });
  const picked = suggestTools(custom, "Update sprocket calibration", { access: "edit", max: 2 }).map((t) => t.chatName);
  assert.deepEqual(picked, ["w_update_sprocket", "w_search_sprockets"]);

  const onlyTemplate = buildChatCatalog({
    registryExtensions: [
      simpleExt("tmpl-only", "Template Only", [
        { name: "t_list_templates", readOnly: true, description: "List saved templates." },
        { name: "t_apply_blueprint_schematic", readOnly: false, description: "Apply a blueprint schematic diagram." },
      ]),
    ],
    extensionAPI: settingsApi(allOn(["tmpl-only"])),
  });
  const noTemplateCompanion = suggestTools(onlyTemplate, "Apply blueprint schematic diagram", { access: "edit" }).map((t) => t.chatName);
  assert.deepEqual(noTemplateCompanion, ["t_apply_blueprint_schematic"]);
});

test("isDestructiveToolName flags deleting and bulk tool names and flows into catalog entries and signature", () => {
  for (const name of ["bt_delete", "bt_bulk_snooze", "rg_delete_rows", "rg_restore_native", "clear_cache", "archive-old", "dropTable_wipe"]) {
    assert.equal(isDestructiveToolName(name), true, name);
  }
  for (const name of ["bt_create", "rg_set_cell", "rg_sort", "rg_list_grids", "bt_search"]) {
    assert.equal(isDestructiveToolName(name), false, name);
  }
  // Uses the original tool name, not a prefixed chat name from an extension key.
  const ext = [simpleExt("delete-ext", "Delete Ext", [{ name: "search" }, { name: "remove_entry" }])];
  const catalog = buildChatCatalog({ registryExtensions: ext, extensionAPI: settingsApi(allOn(["delete-ext"])) });
  const renamed = catalog.tools.find((t) => t.name === "search");
  assert.equal(renamed.chatName, "delete-ext__search");
  assert.equal(renamed.destructive, false);
  const destructive = catalog.tools.find((t) => t.name === "remove_entry");
  assert.equal(destructive.destructive, true);
  assert.ok(catalog.signature.includes("true") && catalog.signature.includes("false"));
});

test("suggestTools stays quiet for requests that need no extension", () => {
  const catalog = fixtureCatalog();
  for (const text of [
    "Summarize what I wrote in yesterday daily note",
    "Rewrite this paragraph to be shorter",
    "Turn this list into a kanban",
    "Find every page that links to Food Safety",
    "Add a block under today saying hello",
    "Who is Lori Boyd?",
  ]) {
    assert.deepEqual(suggestTools(catalog, text, { access: "edit" }).map((tool) => tool.chatName), [], text);
  }
});

test("suggestTools respects max, exclude and read-only access", () => {
  const catalog = fixtureCatalog();
  const text = "Sort the grocery table by price, highest first";
  const all = suggestTools(catalog, text, { access: "edit" });
  assert.ok(all.length > 0 && all.length <= MAX_PRELOAD);
  assert.ok(suggestTools(catalog, text, { access: "edit", max: 3 }).length <= 3);
  const excluded = suggestTools(catalog, text, { access: "edit", exclude: ["rg_sort"] });
  assert.equal(excluded.some((tool) => tool.chatName === "rg_sort"), false);
  const read = suggestTools(catalog, text, { access: "read" });
  assert.ok(read.every((tool) => tool.readOnly));
  const readTask = suggestTools(catalog, "Create a task to call the dentist, due Friday, in the Health project", { access: "read" });
  assert.ok(readTask.every((tool) => tool.readOnly));
});

test("findExtensionTools by names: exact, wildcard marker, extKey/tool id, unknown", () => {
  const catalog = fixtureCatalog();
  const exact = findExtensionTools({ names: ["rg_sort", "rg_get_grid"] }, { catalog });
  assert.deepEqual(exact.load, ["rg_sort", "rg_get_grid"]);

  const starred = findExtensionTools({ names: ["rg_sort*"] }, { catalog });
  assert.deepEqual(starred.load, ["rg_sort"]);

  const byId = findExtensionTools({ names: ["roam-grid/rg_sort"] }, { catalog });
  assert.deepEqual(byId.load, ["rg_sort"]);

  const unknown = findExtensionTools({ names: ["nope_tool", "rg_sort"] }, { catalog });
  assert.deepEqual(unknown.load, ["rg_sort"]);
  assert.equal(unknown.payload.not_loaded[0].name, "nope_tool");
});

test("findExtensionTools by query, extension and limit", () => {
  const catalog = fixtureCatalog();
  const byQuery = findExtensionTools({ query: "oblique strategy" }, { catalog });
  assert.ok(byQuery.load.includes("os_random_strategy"));

  const byExtension = findExtensionTools({ extension: "better-tasks" }, { catalog });
  assert.ok(byExtension.load.length > 0);
  assert.ok(byExtension.load.every((name) => name.startsWith("bt_")));

  const byName = findExtensionTools({ extension: "Roam Grid", limit: 2 }, { catalog });
  assert.equal(byName.load.length, 2);
  assert.ok(byName.payload.more);

  assert.equal(findExtensionTools({ limit: 0 }, { catalog }).load.length, 1);
  assert.equal(findExtensionTools({ limit: 500 }, { catalog }).load.length, 15);
  assert.equal(findExtensionTools({ query: "zzzzqqqq" }, { catalog }).load.length, 0);
});

test("findExtensionTools in a read-only chat drops writing tools and says why when asked by name", () => {
  const catalog = fixtureCatalog();
  const result = findExtensionTools({ names: ["rg_sort", "rg_get_grid"] }, { catalog, access: "read" });
  assert.deepEqual(result.load, ["rg_get_grid"]);
  assert.equal(result.payload.not_loaded[0].name, "rg_sort");
  const searched = findExtensionTools({ extension: "roam-grid", limit: 15 }, { catalog, access: "read" });
  assert.ok(searched.load.every((name) => catalog.byName.get(name).readOnly));
});

test("findExtensionTools returns a guide only the first time for one guidesSent set", () => {
  const registry = buildRegistryFromFixture();
  registry["roam-grid"].guide = "Grids are tables.   Use rg_sort to sort.";
  const catalog = fixtureCatalog({ registry });
  const guidesSent = new Set();
  const first = findExtensionTools({ names: ["rg_sort"] }, { catalog, guidesSent });
  assert.deepEqual(first.payload.guides, { "Roam Grid": "Grids are tables. Use rg_sort to sort." });
  const second = findExtensionTools({ names: ["rg_get_grid"] }, { catalog, guidesSent });
  assert.equal(second.payload.guides, undefined);
  const other = findExtensionTools({ names: ["rg_sort"] }, { catalog, guidesSent: new Set() });
  assert.ok(other.payload.guides);
});

test("renderIndexSection returns nothing without tools and marks writing tools", () => {
  assert.equal(renderIndexSection(buildChatCatalog({})), undefined);

  const catalog = fixtureCatalog();
  const text = renderIndexSection(catalog, { access: "edit" });
  assert.match(text, /Roam Grid/);
  assert.match(text, /Better Tasks/);
  assert.match(text, /rg_sort\*/);
  assert.match(text, /rg_get_grid(?!\*)/);
  assert.match(text, new RegExp(FIND_TOOL_NAME));
  assert.match(
    text,
    /A tool that is already in your tool list can be called directly\.[^\n]*\nTools are put in your list by matching words in the person's message, so a tool being there does not mean it is wanted\. Use one only when the request is really about what that extension manages\./,
  );
  assert.doesNotMatch(text, /read-only/);
});

test("renderIndexSection in a read-only chat lists no writing tool names", () => {
  const catalog = fixtureCatalog();
  const text = renderIndexSection(catalog, { access: "read" });
  assert.doesNotMatch(text, /\w\*/);
  assert.doesNotMatch(text, /rg_sort/);
  assert.match(text, /read-only/);
});

test("renderIndexSection includes a guide only for an extension with a loaded tool", () => {
  const registry = buildRegistryFromFixture();
  registry["roam-grid"].guide = "Grids are tables. GRID-GUIDE-DETAIL";
  registry["better-tasks"].guide = "Tasks are blocks. TASK-GUIDE-DETAIL";
  const catalog = fixtureCatalog({ registry });
  const none = renderIndexSection(catalog, { access: "edit", loadedNames: [] });
  assert.doesNotMatch(none, /GUIDE-DETAIL/);
  // The first sentence of every guide is shown inline before anything is loaded.
  assert.match(none, /How it works: Grids are tables\./);
  assert.match(none, /How it works: Tasks are blocks\./);
  const loaded = renderIndexSection(catalog, { access: "edit", loadedNames: ["rg_sort"] });
  assert.match(loaded, /GRID-GUIDE-DETAIL/);
  assert.doesNotMatch(loaded, /TASK-GUIDE-DETAIL/);
  const active = renderIndexSection(catalog, { access: "edit", activeExtensions: ["better-tasks"] });
  assert.match(active, /TASK-GUIDE-DETAIL/);
  // Full guides come after the static rules so the start of the section stays cacheable.
  assert.ok(loaded.indexOf("GRID-GUIDE-DETAIL") > loaded.indexOf("A name marked * changes the graph."));
});

// ---- v0.5 matcher ----------------------------------------------------------------

function customCatalog(extensions, { writeOff = [], disabledExt = [], nativeMeta = [], native = [] } = {}) {
  const keys = [...extensions, ...native].map((ext) => ext.key);
  const values = allOn(keys);
  for (const key of writeOff) values[extensionWriteSettingId(key)] = false;
  for (const key of disabledExt) values[extensionEnabledSettingId(key)] = false;
  return buildChatCatalog({
    registryExtensions: extensions,
    nativeExtensions: native,
    nativeMeta,
    extensionAPI: settingsApi(values),
  });
}

test("stemToken folds regular inflections to one stem", () => {
  const groups = [
    ["sort", "sorting", "sorted", "sorts"],
    ["plan", "planning", "planned", "plans"],
    ["run", "running"],
    ["tag", "tagging", "tagged", "tags"],
    ["add", "adding", "added", "adds"],
    ["create", "creating", "created", "creates"],
    ["delete", "deleting", "deleted", "deletes"],
    ["organize", "organizing", "organized"],
    ["schedule", "scheduling", "scheduled", "schedules"],
    ["archive", "archiving", "archived"],
    ["resize", "resizing", "resized"],
    ["connect", "connecting", "connected", "connects"],
    ["trend", "trending", "trended", "trends"],
    ["entry", "entries"],
    ["status", "statuses"],
    ["box", "boxes"],
    ["match", "matches"],
    ["class", "classes"],
    ["modify", "modified", "modifying"],
    ["board", "boards"],
    ["table", "tables"],
    ["activity", "activities"],
    ["week", "weekly"],
  ];
  for (const group of groups) {
    const stems = new Set(group.map(stemToken));
    assert.equal(stems.size, 1, `${group.join("/")} -> ${[...stems].join("/")}`);
  }
  assert.equal(stemToken("string"), "string");
  assert.equal(stemToken("analysis"), "analysis");
  assert.equal(stemToken("t3"), "t3");
});

test("stemToken keeps false compounds apart: exact stems only, no prefix matching", () => {
  const traps = [
    ["tablespoon", "table"],
    ["comfortable", "table"],
    ["keyboard", "board"],
    ["gridlock", "grid"],
    ["projection", "project"],
    ["active", "activity"],
    ["organize", "organic"],
  ];
  for (const [left, right] of traps) assert.notEqual(stemToken(left), stemToken(right), `${left} vs ${right}`);

  const catalog = customCatalog([
    simpleExt("tables-ext", "Tables", [
      { name: "tb_list_tables", readOnly: true, description: "List every table." },
      { name: "tb_sort_table", description: "Sort a table." },
    ]),
    simpleExt("boards-ext", "Boards", [{ name: "bd_list_boards", readOnly: true, description: "List boards." }]),
    simpleExt("grid-ext", "Grids", [{ name: "gr_list_grids", readOnly: true, description: "List grids." }]),
    simpleExt("proj-ext", "Projects", [{ name: "pj_list_projects", readOnly: true, description: "List projects." }]),
  ]);
  for (const text of [
    "Add a tablespoon of honey to the recipe",
    "Make this chair description sound more comfortable",
    "Which keyboard layout do I use?",
    "Traffic gridlock notes from Monday",
    "Projection of next year's revenue",
  ]) {
    assert.deepEqual(suggestTools(catalog, text).map((tool) => tool.chatName), [], text);
  }
  assert.ok(suggestTools(catalog, "Sort my reading table").some((tool) => tool.chatName === "tb_sort_table"));
});

test("multi-word phrases and two-letter names from the catalog are recognised", () => {
  assert.ok(tokenize("Draw a mind map of this").includes("mindmap"));
  assert.ok(tokenize("Plan my time blocks").includes("timeblock"));
  assert.ok(tokenize("Add a to-do for Friday").includes("todo"));
  assert.ok(tokenize("Which words co-occur with sleep?").includes("cooccur"));
  assert.equal(tokenize("HQ T3 ok").length, 0);
  assert.deepEqual(tokenize("HQ T3 ok", { shortAllow: new Set(["hq", "t3"]) }), ["hq", "t3"]);

  const catalog = customCatalog([
    simpleExt("hq", "HQ", [{ name: "hq_list_projects", readOnly: true, description: "List HQ projects and their next actions." }]),
    simpleExt("t3-bridge", "T3 Bridge", [{ name: "t3_list_threads", readOnly: true, description: "List coding threads." }]),
  ]);
  assert.ok(catalog.searchIndex.shortAllow.has("hq"));
  assert.ok(catalog.searchIndex.shortAllow.has("t3"));
  assert.equal(catalog.searchIndex.shortAllow.has("to"), false);
  assert.deepEqual(suggestTools(catalog, "What is in HQ right now?").map((tool) => tool.chatName), ["hq_list_projects"]);
  assert.deepEqual(suggestTools(catalog, "Show my T3 threads").map((tool) => tool.chatName), ["t3_list_threads"]);
});

test("schema enum values, keywords, examples and guides are matched", () => {
  const extensions = [
    {
      ...simpleExt("status-ext", "Workflow", [
        {
          name: "wf_set_state",
          description: "Change the workflow state of a block.",
          parameters: {
            type: "object",
            properties: { uid: { type: "string" }, state: { type: "string", enum: ["Backlog", "In Review", "Shipped"] } },
          },
        },
        { name: "wf_list", readOnly: true, description: "List blocks with a state." },
      ]),
    },
    {
      ...simpleExt("caret-ext", "Caret", [
        { name: "caret_get_look", readOnly: true, description: "Read the current look." },
        { name: "caret_set_look", description: "Change the look.", parameters: { type: "object", properties: { color: { type: "string", enum: ["teal", "amber"] }, width: { type: "number" } } } },
      ]),
      keywords: ["text cursor", "insertion point"],
    },
    {
      ...simpleExt("jot-ext", "Jotter", [
        { name: "jt_capture", description: "Capture a line.", keywords: ["quick note"], examples: ["Jot down that the boiler was serviced"] },
      ]),
    },
  ];
  const catalog = customCatalog(extensions);
  const review = suggestTools(catalog, "Move the launch block to In Review").map((tool) => tool.chatName);
  assert.ok(review.includes("wf_set_state"), review.join());
  const cursor = suggestTools(catalog, "Make my insertion point teal").map((tool) => tool.chatName);
  assert.equal(cursor[0], "caret_set_look", cursor.join());
  const jot = suggestTools(catalog, "jot down a quick note about the boiler").map((tool) => tool.chatName);
  assert.deepEqual(jot, ["jt_capture"]);
});

test("nativeMeta from the registry merges onto native extensions by id or last path segment", () => {
  const native = readNativeExtensions([
    { tool: "https://x.github.io/plexus-diagram//list_boards", extension: "https://x.github.io/plexus-diagram/", description: "List boards.", scope: "read" },
    { tool: "https://x.github.io/plexus-diagram//add_cards", extension: "https://x.github.io/plexus-diagram/", description: "Add cards.", scope: "edit" },
    { tool: "https://y.github.io/other//other_list", extension: "https://y.github.io/other/", description: "Other.", scope: "read" },
  ]);
  const nativeMeta = [
    { key: "plexus-meta", nativeExtension: "PLEXUS-DIAGRAM/", name: "Plexus", description: "Infinite canvas whiteboards.", guide: "Boards hold cards. Arrows join cards.", keywords: ["kanban"], examples: ["lay out my ideas"] },
    { key: "other-meta", nativeExtension: "https://y.github.io/other", name: "other-meta", guide: "Other guide." },
  ];
  const catalog = customCatalog([], { native, nativeMeta });
  const plexus = catalog.extensions.find((ext) => ext.key.includes("plexus-diagram"));
  // A last-segment match adds the description, guide and words but never renames.
  assert.equal(plexus.name, "Plexus Diagram");
  assert.equal(plexus.description, "Infinite canvas whiteboards.");
  assert.equal(plexus.guide, "Boards hold cards. Arrows join cards.");
  assert.deepEqual(plexus.keywords, ["kanban"]);
  assert.ok(plexus.tools.every((tool) => tool.extensionName === "Plexus Diagram"));
  const other = catalog.extensions.find((ext) => ext.key.includes("y.github.io"));
  assert.equal(other.name, "Other");
  assert.equal(other.guide, "Other guide.");
  assert.ok(suggestTools(catalog, "Show my kanban").some((tool) => tool.chatName === "list_boards"));
  assert.ok(renderIndexSection(catalog).includes("Use for: kanban"));
});

test("destructive tools are never preloaded unless the words ask to delete or clear", () => {
  const catalog = fixtureCatalog();
  const names = (text) => suggestTools(catalog, text).map((tool) => tool.chatName);
  for (const text of [
    "Sort the grocery table by price, highest first",
    "Add a bottom row named Total with formulas summing the Caffeine and Price columns",
    "Snooze my overdue tasks by two days",
    "Modify the calibration task so its priority is high",
  ]) {
    for (const name of names(text)) assert.equal(catalog.byName.get(name).destructive, false, `${text}: ${name}`);
  }
  assert.ok(names("Delete row 3 from the grocery table").includes("rg_delete_rows"));
  assert.equal(names("Delete row 3 from the grocery table")[0], "rg_delete_rows");
  assert.ok(isDestructiveIntent("please remove these"));
  assert.ok(isDestructiveIntent("Archive the old tasks"));
  assert.equal(isDestructiveIntent("Sort the table"), false);
});

test("read intent ranks reading tools ahead of writing tools; write intent the other way", () => {
  assert.ok(isReadIntent("what tables do I have on this page?"));
  assert.ok(isReadIntent("Show my overdue todos"));
  assert.equal(isReadIntent("Can you add a task for Friday?"), false);
  assert.equal(isReadIntent("Sort the grocery table"), false);
  const catalog = fixtureCatalog();
  const reads = suggestTools(catalog, "What tables do I have on this page?");
  assert.ok(reads.length > 0);
  assert.ok(reads[0].readOnly, reads.map((tool) => tool.chatName).join());
  assert.ok(reads.slice(0, 2).every((tool) => tool.readOnly));
  const writes = suggestTools(catalog, "Add a task to call the dentist");
  assert.equal(writes[0].chatName, "bt_create", writes.map((tool) => tool.chatName).join());
});

test("closely tied tools of one extension are ordered by intent, not registration order", () => {
  const catalog = customCatalog([
    simpleExt("caret-ext", "Roam Caret", [
      { name: "caret_get_look", readOnly: true, description: "Read the caret look." },
      { name: "caret_reset_look", description: "Reset the caret look." },
      { name: "caret_get_presets", readOnly: true, description: "Read caret presets." },
      { name: "caret_set_look", description: "Set the caret look." },
    ]),
  ]);
  const write = suggestTools(catalog, "make my cursor thicker and teal").map((tool) => tool.chatName);
  assert.equal(write[0], "caret_set_look", write.join());
  assert.equal(write.includes("caret_reset_look"), false);
  const read = suggestTools(catalog, "what does my cursor look like?").map((tool) => tool.chatName);
  assert.ok(catalog.byName.get(read[0]).readOnly, read.join());
});

test("'graph' counts only next to a real topic word", () => {
  const catalog = customCatalog([
    simpleExt("attr-cols", "Attribute Columns", [
      { name: "ac_query_series", readOnly: true, description: "Return a time series of a numeric attribute such as sleep, weight or mood, for charting." },
      { name: "ac_list_attributes", readOnly: true, description: "List numeric attributes." },
    ]),
  ]);
  assert.deepEqual(suggestTools(catalog, "Summarize my graph").map((tool) => tool.chatName), []);
  assert.deepEqual(suggestTools(catalog, "What is in my graph?").map((tool) => tool.chatName), []);
  const sleep = suggestTools(catalog, "graph my sleep for the past month").map((tool) => tool.chatName);
  assert.equal(sleep[0], "ac_query_series", sleep.join());
});

test("switched-off writing tools: listed with the setting, never callable, and reported as a hint", () => {
  const catalog = fullCatalog();
  const plexus = catalog.extensions.find((ext) => ext.name === "Plexus Diagram");
  assert.ok(plexus.hiddenWriteCount > 0);
  assert.equal(catalog.byName.has("add_cards"), false);
  assert.ok(catalog.disabledTools.some((tool) => tool.chatName === "add_cards"));

  const section = renderIndexSection(catalog, { access: "edit" });
  assert.match(section, /4 write tools switched off, e\.g\. [^\n]*add_cards/);
  assert.match(section, /"Plexus Diagram — allow writing tools" in Roam Settings → Tool Hub/);
  const readSection = renderIndexSection(catalog, { access: "read" });
  assert.match(readSection, /read-only chat: 4 write tools require an edit chat/);
  assert.doesNotMatch(readSection, /add_cards/);

  const hints = suggestToolsWithHints(catalog, "Add cards for each step to my whiteboard", { access: "edit" });
  assert.deepEqual(hints.tools, []);
  assert.equal(hints.mode, "disabled");
  assert.equal(hints.disabledMatch.extensionName, "Plexus Diagram");
  assert.equal(hints.disabledMatch.settingName, "Plexus Diagram — allow writing tools");
  assert.ok(hints.disabledMatch.tools.includes("add_cards"));
  // A question about the same thing still gets the reading tools.
  const question = suggestToolsWithHints(catalog, "What whiteboards do I have?", { access: "edit" });
  assert.equal(question.disabledMatch, null);
  assert.ok(question.tools.some((tool) => tool.chatName === "list_boards"));

  const hinted = renderIndexSection(catalog, { access: "edit", turnHint: "TURN-HINT-TEXT" });
  assert.ok(hinted.trimEnd().endsWith("For this message: TURN-HINT-TEXT"));

  const byName = findExtensionTools({ names: ["add_cards"] }, { catalog });
  assert.deepEqual(byName.load, []);
  assert.equal(byName.payload.disabled[0].name, "add_cards");
  assert.match(byName.payload.disabled[0].enable_setting, /Plexus Diagram — allow writing tools/);
  assert.match(byName.payload.note, /Plexus Diagram — allow writing tools/);
  assert.equal(byName.payload.not_loaded, undefined);
  const byQuery = findExtensionTools({ query: "add cards to a board" }, { catalog });
  assert.ok(byQuery.payload.disabled.some((row) => row.name === "add_cards"));
});

test("an extension whose only tools are switched-off writes still renders", () => {
  const values = { [extensionEnabledSettingId("oblique-strategies")]: true };
  for (const key of ["roam-grid", "better-tasks", "roam-compass", "roam-plexus"]) values[extensionEnabledSettingId(key)] = false;
  const only = fixtureCatalog({ values });
  assert.equal(only.tools.length, 0);
  const text = renderIndexSection(only, { access: "edit" });
  assert.match(text, /Oblique Strategies/);
  assert.match(text, /none callable/);
  assert.match(text, /os_random_strategy/);
});

test("find_extension_tools: load:false directory, include_guide, offset, params and run_extension_tool rows", () => {
  const registry = buildRegistryFromFixture();
  registry["roam-grid"].guide = "Grids are tables. Use rg_sort to sort.";
  const catalog = fixtureCatalog({ registry });

  const dir = findExtensionTools({ load: false }, { catalog });
  assert.deepEqual(dir.load, []);
  assert.deepEqual(dir.payload.loaded, []);
  const grid = dir.payload.extensions.find((row) => row.key === "roam-grid");
  assert.equal(grid.name, "Roam Grid");
  assert.equal(grid.guide, "Grids are tables. Use rg_sort to sort.");
  assert.ok(grid.readCount > 0 && grid.writeCount > 0);
  assert.equal(grid.writeEnabled, true);
  assert.equal(grid.disabledWriteCount, 0);
  assert.equal(typeof grid.tools, "number");

  const browse = findExtensionTools({ query: "sort table", load: false }, { catalog });
  assert.deepEqual(browse.load, []);
  assert.ok(browse.payload.tools.some((row) => row.name === "rg_sort"));
  assert.match(browse.payload.note, /nothing was loaded/);

  const guidesSent = new Set(["roam-grid"]);
  const again = findExtensionTools({ names: ["rg_sort"], include_guide: true }, { catalog, guidesSent });
  assert.ok(again.payload.guides["Roam Grid"]);
  const named = findExtensionTools({ extension: "Roam Grid", limit: 3 }, { catalog, guidesSent });
  assert.ok(named.payload.guides["Roam Grid"]);
  // Locators and readers first; destructive and template tools left out of a plain load.
  assert.deepEqual(named.load, ["rg_list_grids", "rg_get_grid", "rg_get_cell"]);
  const all = findExtensionTools({ extension: "Roam Grid", limit: 15 }, { catalog });
  assert.equal(all.load.some((name) => catalog.byName.get(name).destructive), false);
  assert.equal(all.load.some((name) => name.includes("template")), false);
  const page2 = findExtensionTools({ extension: "Roam Grid", limit: 3, offset: 3 }, { catalog });
  assert.equal(page2.load.length, 3);
  assert.equal(page2.load.some((name) => named.load.includes(name)), false);
  assert.match(page2.payload.more, /offset 6/);

  const params = findExtensionTools({ names: ["rg_get_grid"] }, { catalog });
  assert.equal(params.payload.tools[0].params, "uid: string");

  const notOffered = findExtensionTools({ names: ["rg_sort", "rg_get_grid"] }, { catalog, offered: new Set(["rg_get_grid"]) });
  assert.deepEqual(notOffered.load, ["rg_get_grid"]);
  const row = notOffered.payload.not_loaded[0];
  assert.equal(row.name, "rg_sort");
  assert.equal(row.callable_via, RUN_TOOL_NAME);
  assert.match(row.params, /uid: string/);
  assert.equal(row.parameters.type, "object");
});

test("FIND and RUN tool parameter schemas are what the chat gets", () => {
  for (const key of ["names", "query", "extension", "limit", "load", "include_guide", "offset"]) {
    assert.ok(FIND_TOOL_PARAMETERS.properties[key], key);
  }
  assert.equal(FIND_TOOL_PARAMETERS.properties.offset.minimum, 0);
  assert.deepEqual(RUN_TOOL_PARAMETERS.required, ["name"]);
  assert.equal(RUN_TOOL_PARAMETERS.additionalProperties, false);
  assert.deepEqual(Object.keys(RUN_TOOL_PARAMETERS.properties), ["name", "args"]);
});

test("follow-ups stay with the active extension; topic changes do not", () => {
  const catalog = fixtureCatalog();
  assert.ok(isFollowUpPrompt("make it wider"));
  assert.ok(isFollowUpPrompt("now sort it the other way"));
  assert.equal(suggestTools(catalog, "make it wider").length, 0);
  const follow = suggestToolsWithHints(catalog, "make it wider", { activeExtensions: ["roam-grid"] });
  assert.equal(follow.mode, "follow-up");
  assert.ok(follow.tools.length > 0 && follow.tools.length <= 3);
  assert.equal(follow.tools[0].chatName, "rg_resize_table", follow.tools.map((tool) => tool.chatName).join());
  assert.ok(follow.tools.every((tool) => tool.extensionKey === "roam-grid"));
  const readOnly = suggestToolsWithHints(catalog, "make it wider", { activeExtensions: ["roam-grid"], access: "read" });
  assert.ok(readOnly.tools.every((tool) => tool.readOnly));
  const unrelated = suggestToolsWithHints(catalog, "Rewrite this paragraph to be shorter", { activeExtensions: ["roam-grid"] });
  assert.deepEqual(unrelated.tools, []);
});

test("sanitizeSchemaForProvider: plain object schema, no top-level combinators, no dangling refs, bounded size", () => {
  const cyclic = { type: "object", properties: { a: { type: "string" } } };
  cyclic.properties.self = cyclic;
  const cleaned = sanitizeSchemaForProvider(cyclic);
  assert.doesNotThrow(() => JSON.stringify(cleaned));
  assert.equal(cleaned.type, "object");

  assert.deepEqual(sanitizeSchemaForProvider(null), { type: "object", properties: {} });
  assert.deepEqual(sanitizeSchemaForProvider([1, 2]), { type: "object", properties: {} });
  const combined = sanitizeSchemaForProvider({
    oneOf: [{ required: ["a"] }, { required: ["b"] }],
    anyOf: [{}],
    allOf: [{}],
    properties: {
      a: { $ref: "#/$defs/Thing" },
      b: { $ref: "#/$defs/Missing" },
      c: { $ref: "https://example.com/schema.json" },
      d: { type: "array", items: { anyOf: [{ type: "string" }, { type: "number" }] } },
    },
    $defs: { Thing: { type: "string" } },
  });
  assert.equal(combined.oneOf, undefined);
  assert.equal(combined.anyOf, undefined);
  assert.equal(combined.allOf, undefined);
  assert.equal(combined.properties.a.$ref, "#/$defs/Thing");
  assert.equal(combined.properties.b.$ref, undefined);
  assert.equal(combined.properties.c.$ref, undefined);
  assert.equal(combined.properties.d.items.anyOf.length, 2);

  const properties = {};
  for (let i = 0; i < 40; i += 1) {
    properties[`field_${i}`] = {
      type: "string",
      enum: ["alpha", "beta"],
      description: `A very long explanation of field ${i} `.repeat(8),
    };
  }
  const big = sanitizeSchemaForProvider({ type: "object", properties, required: ["field_0", "field_39"] });
  assert.ok(JSON.stringify(big).length <= 4000, String(JSON.stringify(big).length));
  assert.deepEqual(Object.keys(big.properties), Object.keys(properties));
  assert.deepEqual(big.required, ["field_0", "field_39"]);
  for (const key of Object.keys(properties)) {
    assert.equal(big.properties[key].type, "string");
    assert.deepEqual(big.properties[key].enum, ["alpha", "beta"]);
  }

  const catalog = customCatalog([simpleExt("combo", "Combo", [{ name: "combo_tool", readOnly: true, parameters: { oneOf: [{}], properties: { x: { type: "string" } } } }])]);
  assert.equal(catalog.tools[0].parameters.oneOf, undefined);
});

test("native summaries for three or more tools list capabilities without cutting a word", () => {
  const raw = [];
  for (const name of ["list_boards", "read_board", "add_cards", "add_section", "connect_cards", "arrange_board", "export_board_image", "import_outline"]) {
    raw.push({ tool: `https://x.github.io/plexus-diagram//${name}`, extension: "https://x.github.io/plexus-diagram/", description: `${name.replace(/_/g, " ")}.`, scope: "read" });
  }
  const [ext] = readNativeExtensions(raw);
  assert.ok(ext.summary.length <= 140, ext.summary);
  assert.match(ext.summary, /Tools: /);
  assert.match(ext.summary, /add cards\/section/);
  assert.match(ext.summary, /(?:board|outline|image|…)$/);
});

// ---- Stage 4 hardening ---------------------------------------------------------------

function bigCatalog({ extensions = 9, guideChars = 900 } = {}) {
  const exts = [];
  for (let e = 0; e < extensions; e += 1) {
    const tools = [];
    for (let t = 0; t < 12; t += 1) {
      tools.push({ name: `x${e}_tool_number_${t}`, readOnly: t % 2 === 0, description: `Tool ${t} of extension ${e}. `.repeat(6) });
    }
    exts.push(simpleExt(`ext-${e}`, `Extension Number ${e}`, tools, {
      description: `Extension ${e} manages a long list of very particular things. `.repeat(6),
      keywords: ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta"],
      guide: `Guide for extension ${e}. ${"Detailed instructions about block formats and fields. ".repeat(Math.ceil(guideChars / 55))}`.slice(0, guideChars),
    }));
  }
  return customCatalog(exts);
}

test("renderIndexSection stays within 4800 characters with many extensions, big guides and a hint", () => {
  const catalog = bigCatalog();
  const allNames = catalog.tools.map((tool) => tool.chatName);
  const keys = catalog.extensions.map((ext) => ext.key);
  for (const access of ["edit", "read"]) {
    const text = renderIndexSection(catalog, {
      access,
      loadedNames: allNames,
      activeExtensions: keys,
      turnHint: "This request matches Extension Number 3 writing tools (x3_tool_number_1) that are switched off. Tell the person to turn on the setting.",
    });
    assert.ok(text.length <= 4800, `${access}: ${text.length}`);
    // Rules and the hint are never cut.
    assert.match(text, /Undo a change only when a tool offers it; otherwise explain what changed\./);
    assert.ok(text.trimEnd().endsWith("Tell the person to turn on the setting."));
    assert.match(text, /Notes from the extensions whose tools you have loaded:/);
  }
  const many = bigCatalog({ extensions: 30 });
  const crowded = renderIndexSection(many, { access: "edit" });
  assert.ok(crowded.length <= 4800, String(crowded.length));
  assert.match(crowded, /- \.\.\.and \d+ more extensions \(call find_extension_tools with load: false to list all\)\./);
});

test("renderIndexSection keeps everything before the loaded guides byte-identical across turns", () => {
  const registry = buildRegistryFromFixture();
  registry["roam-grid"].guide = "Grids are tables. GRID-GUIDE-DETAIL";
  registry["better-tasks"].guide = "Tasks are blocks. TASK-GUIDE-DETAIL";
  const catalog = fixtureCatalog({ registry });
  const base = renderIndexSection(catalog, { access: "edit" });
  const loaded = renderIndexSection(catalog, { access: "edit", loadedNames: ["rg_sort"], activeExtensions: ["better-tasks"] });
  const hinted = renderIndexSection(catalog, { access: "edit", loadedNames: ["rg_sort"], turnHint: "TURN-HINT" });
  assert.ok(loaded.startsWith(base), "loaded section must extend the static one");
  assert.ok(hinted.startsWith(base), "hinted section must extend the static one");
  assert.match(loaded, /How it works: Grids are tables\./);
  assert.match(loaded, /GRID-GUIDE-DETAIL/);
  const big = bigCatalog();
  const staticBig = renderIndexSection(big, { access: "edit" });
  assert.ok(renderIndexSection(big, { access: "edit", loadedNames: big.tools.map((tool) => tool.chatName) }).startsWith(staticBig));
});

test("sanitizeSchemaForProvider stays within 4000 characters with giant enums; validation keeps the full schema", () => {
  const values = Array.from({ length: 400 }, (_, i) => `status-value-number-${i}`);
  const raw = {
    type: "object",
    properties: {
      status: { type: "string", enum: values, description: "The status." },
      nested: {
        type: "object",
        properties: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`deep_${i}`, { type: "string", description: "x".repeat(200) }])),
      },
      uid: { type: "string" },
    },
    required: ["uid"],
  };
  const out = sanitizeSchemaForProvider(raw);
  assert.ok(JSON.stringify(out).length <= 4000, String(JSON.stringify(out).length));
  assert.equal(out.properties.status.type, "string");
  assert.equal(out.properties.status.enum, undefined);
  assert.ok(out.properties.uid);
  assert.deepEqual(out.required, ["uid"]);

  // Thousands of properties with huge names: still bounded, required kept first.
  const props = {};
  for (let i = 0; i < 500; i += 1) props[`property_with_a_rather_long_name_${i}`] = { type: "object", properties: { a: { enum: values } } };
  const huge = sanitizeSchemaForProvider({ type: "object", properties: props, required: ["property_with_a_rather_long_name_7"] });
  assert.ok(JSON.stringify(huge).length <= 4000, String(JSON.stringify(huge).length));
  assert.deepEqual(huge.required, ["property_with_a_rather_long_name_7"]);
  assert.ok(huge.properties.property_with_a_rather_long_name_7);

  const catalog = customCatalog([simpleExt("enum-ext", "Enum Ext", [{ name: "pick_status", readOnly: true, parameters: raw }])]);
  const entry = catalog.tools[0];
  assert.ok(JSON.stringify(entry.parameters).length <= 4000);
  assert.equal(entry.validationParameters.properties.status.enum.length, 400);
});

test("stripDanglingRefs keeps a property literally named $ref and literal default/const/enum values", () => {
  const out = sanitizeSchemaForProvider({
    type: "object",
    properties: {
      $ref: { type: "string", description: "A property whose name is $ref." },
      link: { type: "object", default: { $ref: "#/nowhere" }, const: { $ref: "#/nowhere" }, examples: [{ $ref: "#/x" }] },
      choice: { enum: [{ $ref: "#/missing" }] },
      dangling: { $ref: "#/$defs/Missing" },
    },
  });
  assert.deepEqual(out.properties.$ref, { type: "string", description: "A property whose name is $ref." });
  assert.deepEqual(out.properties.link.default, { $ref: "#/nowhere" });
  assert.deepEqual(out.properties.link.const, { $ref: "#/nowhere" });
  assert.deepEqual(out.properties.link.examples, [{ $ref: "#/x" }]);
  assert.deepEqual(out.properties.choice.enum, [{ $ref: "#/missing" }]);
  assert.equal(out.properties.dangling.$ref, undefined);
});

test("a tool named like one of Roam's chat tools is never reachable by the bare name", () => {
  const catalog = customCatalog([
    simpleExt("shadow-ext", "Shadow", [{ name: "get_page", readOnly: true }, { name: "search", readOnly: true }]),
  ]);
  assert.ok(ROAM_CHAT_TOOL_NAMES.includes("get_page"));
  assert.equal(catalog.aliases.has("get_page"), false);
  assert.equal(catalog.aliases.has("search"), false);
  assert.equal(catalog.byName.has("get_page"), false);
  assert.equal(catalog.byName.get("shadow-ext__get_page").id, "shadow-ext/get_page");
  assert.equal(catalog.aliases.get("shadow-ext/get_page").chatName, "shadow-ext__get_page");
  const off = customCatalog([simpleExt("shadow-ext", "Shadow", [{ name: "update_block" }])], { writeOff: ["shadow-ext"] });
  assert.equal(off.disabledByName.has("update_block"), false);
  assert.ok(off.disabledByName.has("shadow-ext/update_block"));
});

test("catalog entries keep confirm and the signature changes with it", () => {
  const plain = customCatalog([simpleExt("c-ext", "C", [{ name: "c_read", readOnly: true }])]);
  const ext = simpleExt("c-ext", "C", [{ name: "c_read", readOnly: true }]);
  ext.tools[0].confirm = "always";
  const always = customCatalog([ext]);
  assert.equal(plain.tools[0].confirm, null);
  assert.equal(always.tools[0].confirm, "always");
  assert.equal(always.tools[0].destructive, true);
  assert.notEqual(plain.signature, always.signature);
});

test("nativeMeta: an exact id match may rename; a last-segment match only when unambiguous and never renames", () => {
  const native = readNativeExtensions([
    { tool: "https://a.github.io/board//list_boards", extension: "https://a.github.io/board/", description: "List boards.", scope: "read" },
    { tool: "https://b.github.io/board//list_items", extension: "https://b.github.io/board/", description: "List items.", scope: "read" },
    { tool: "https://c.github.io/solo//list_solo", extension: "https://c.github.io/solo/", description: "List solo.", scope: "read" },
  ]);
  const nativeMeta = [
    { key: "board-meta", nativeExtension: "board", name: "Ambiguous", guide: "AMBIGUOUS-GUIDE" },
    { key: "exact-meta", nativeExtension: "https://b.github.io/board/", name: "Exact Board", guide: "EXACT-GUIDE" },
    { key: "solo-meta", nativeExtension: "SOLO", name: "Renamed Solo", guide: "SOLO-GUIDE" },
  ];
  const catalog = customCatalog([], { native, nativeMeta });
  const a = catalog.extensions.find((ext) => ext.key.includes("a.github.io"));
  const b = catalog.extensions.find((ext) => ext.key.includes("b.github.io"));
  const c = catalog.extensions.find((ext) => ext.key.includes("c.github.io"));
  assert.equal(a.guide, "");
  assert.equal(a.name, "Board");
  assert.equal(b.name, "Exact Board");
  assert.equal(b.guide, "EXACT-GUIDE");
  assert.equal(c.name, "Solo");
  assert.equal(c.guide, "SOLO-GUIDE");
});

test("find_extension_tools coerces stringified names, limit, load and offset", () => {
  const catalog = fixtureCatalog();
  const named = findExtensionTools({ names: "[\"rg_sort\", \"rg_get_grid\"]", load: "false" }, { catalog });
  assert.deepEqual(named.load, []);
  assert.deepEqual(named.payload.tools.map((row) => row.name), ["rg_sort", "rg_get_grid"]);
  const single = findExtensionTools({ names: "rg_get_grid" }, { catalog });
  assert.deepEqual(single.load, ["rg_get_grid"]);
  const limited = findExtensionTools({ extension: "Roam Grid", limit: "2", offset: "1" }, { catalog });
  assert.equal(limited.load.length, 2);
  const whole = findExtensionTools(JSON.stringify({ names: ["rg_get_grid"] }), { catalog });
  assert.deepEqual(whole.load, ["rg_get_grid"]);
});

test("general-English words no longer reach caret, arrow-end or graph-chart tools", () => {
  const catalog = customCatalog([
    simpleExt("caret-ext", "Roam Caret", [
      { name: "caret_get_look", readOnly: true, description: "Read the caret look.", parameters: { type: "object", properties: { groups: { type: "string", enum: ["shape", "color", "sound"] } } } },
      { name: "caret_set_look", description: "Set the caret look." },
    ]),
    simpleExt("def-ext", "Definitions", [{ name: "def_lookup", readOnly: true, description: "Look up a word's definition." }]),
  ]);
  for (const prompt of ["it looks like rain today", "that sounds great, thanks", "rewrite this paragraph to sound clearer"]) {
    assert.deepEqual(suggestTools(catalog, prompt).map((tool) => tool.chatName), [], prompt);
  }
  const lookup = suggestTools(catalog, "look up the word ephemeral").map((tool) => tool.chatName);
  assert.ok(lookup.includes("def_lookup"), lookup.join());
  assert.equal(lookup.includes("caret_get_look"), false);
});
