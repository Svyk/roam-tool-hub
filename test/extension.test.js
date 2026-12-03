import assert from "node:assert/strict";
import test from "node:test";

import extension from "../src/extension.js";
import { GUIDELINES_HEADING, GUIDELINES_HEADING_WITH_CHAT_BRIDGE } from "../src/guidelines-index.js";
import { HUB_TOOL_NAMES } from "../src/hub-tools.js";

function fakeExtensionApi() {
  const values = new Map();
  const calls = [];
  const registeredTools = new Map();
  return {
    calls,
    registeredTools,
    settings: {
      canSet: true,
      get: (key) => (values.has(key) ? values.get(key) : null),
      set: async (key, value) => {
        values.set(key, value);
        calls.push(["setting:set", key, value]);
        return null;
      },
      panel: {
        create: async (config) => {
          calls.push(["panel:create", config.tabTitle, config.settings.map((s) => s.id)]);
          calls.lastPanel = config;
          return null;
        },
      },
    },
    ai: {
      addTool: (spec) => {
        registeredTools.set(spec.name, spec);
        calls.push(["ai:addTool", spec.name, spec.scope]);
        return null;
      },
      removeTool: ({ name }) => {
        registeredTools.delete(name);
        calls.push(["ai:removeTool", name]);
        return null;
      },
    },
    ui: {
      commandPalette: {
        addCommand: async ({ label }) => {
          calls.push(["command:add", label]);
          return null;
        },
        removeCommand: async ({ label }) => {
          calls.push(["command:remove", label]);
          return null;
        },
      },
    },
  };
}

test("extension registers five AI tools and at most one command palette entry, and survives repeated unload", async () => {
  assert.equal(typeof extension.onload, "function");
  assert.equal(typeof extension.onunload, "function");

  const api = fakeExtensionApi();
  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.1.0-test" } });
  assert.equal(typeof cleanup, "function");

  assert.deepEqual([...api.registeredTools.keys()], HUB_TOOL_NAMES);
  assert.equal(api.calls.filter(([name]) => name === "command:add").length, 1);

  await cleanup();
  await extension.onunload();
  await extension.onunload();

  assert.equal(api.registeredTools.size, 0);
  assert.equal(api.calls.filter(([name]) => name === "ai:removeTool").length, 5);
  assert.equal(api.calls.filter(([name]) => name === "command:remove").length, 1);
});

test("a second load disposes the previous runtime before registering again", async () => {
  const firstApi = fakeExtensionApi();
  const secondApi = fakeExtensionApi();

  await extension.onload({ extensionAPI: firstApi, extension: { version: "one" } });
  const cleanup = await extension.onload({ extensionAPI: secondApi, extension: { version: "two" } });

  assert.equal(firstApi.registeredTools.size, 0);
  assert.equal(firstApi.calls.filter(([name]) => name === "command:remove").length, 1);
  assert.equal(secondApi.registeredTools.size, 5);
  assert.equal(secondApi.calls.filter(([name]) => name === "command:add").length, 1);
  await cleanup();
});

test("onunload preserves the guidelines index block and stored uid", async () => {
  const api = fakeExtensionApi();
  await api.settings.set("guidelines-index-enabled", true);
  await api.settings.set("guidelines-block-uid", "owned-block-1");

  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.1.0-test" } });
  await cleanup();
  await extension.onunload();

  assert.equal(api.settings.get("guidelines-block-uid"), "owned-block-1");
});

test("the chat bridge setting seeds off, and loading with no window leaves the bridge detached", async () => {
  const api = fakeExtensionApi();
  const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.4.0-test" } });
  assert.equal(api.settings.get("chat-bridge-enabled"), false);
  assert.equal(api.settings.get("chat-auto-load"), true);
  const [, , ids] = api.calls.filter(([name]) => name === "panel:create").at(-1);
  assert.ok(ids.includes("chat-bridge-enabled"));
  assert.ok(ids.includes("chat-auto-load"));
  await cleanup();
});

test("switching the bridge on without a Roam runtime waits quietly and unload turns it off", async () => {
  const api = fakeExtensionApi();
  await api.settings.set("chat-bridge-enabled", true);
  const priorWindow = globalThis.window;
  const win = {};
  globalThis.window = win;
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.4.0-test" } });
    assert.equal(win.__roamToolHubChatBridge.status.phase, "waiting");
    assert.ok(Object.getOwnPropertyDescriptor(win, "PiHarness").set);
    await cleanup();
    assert.equal(win.__roamToolHubChatBridge.status.phase, "off");
    assert.equal("PiHarness" in win, false);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
  }
});

test("onload handles a rejecting getGraphGuidelines in the settings panel while letting the bridge see failures", async () => {
  const api = fakeExtensionApi();
  const priorWindow = globalThis.window;
  globalThis.window = {
    roamAlphaAPI: {
      data: {
        ai: {
          getGraphGuidelines: async () => { throw new Error("ai unavailable"); },
        },
      },
    },
  };
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.4.1-test" } });
    assert.equal(api.registeredTools.size, 5);
    await cleanup();
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
  }
});

function fakeGuidelinesGraph() {
  const pages = new Map();
  const blocks = new Map();
  const serialize = (node) => ({
    ":block/uid": node.uid,
    ":block/string": node.string,
    ...(node.children.length ? { ":block/children": node.children.map((child, order) => ({ ...serialize(child), ":block/order": order })) } : {}),
  });
  return {
    pages,
    roamAlphaAPI: {
      graph: { name: "test" },
      util: { generateUID: (() => { let n = 0; return () => `gl-${(n += 1)}`; })() },
      data: {
        pull: (_pattern, entity) => {
          if (entity?.[0] !== ":node/title") return null;
          const page = pages.get(entity[1]);
          return page ? { ":block/uid": page.uid, ":node/title": page.title, ...serialize(page) } : null;
        },
        page: {
          create: async ({ page }) => {
            const node = { uid: page.uid, title: page.title, string: "", children: [] };
            pages.set(page.title, node);
            blocks.set(page.uid, node);
          },
        },
        block: {
          create: async ({ location, block }) => {
            const parent = blocks.get(location["parent-uid"]);
            const node = { uid: block.uid, string: block.string, parentUid: parent.uid, children: [] };
            if (location.order === "last" || location.order >= parent.children.length) parent.children.push(node);
            else parent.children.splice(location.order, 0, node);
            blocks.set(block.uid, node);
          },
          update: async ({ block }) => {
            blocks.get(block.uid).string = block.string;
          },
          delete: async ({ block }) => {
            const node = blocks.get(block.uid);
            if (!node) return { deleted: false };
            const parent = blocks.get(node.parentUid);
            parent.children = parent.children.filter((child) => child.uid !== block.uid);
            blocks.delete(block.uid);
            return { deleted: true };
          },
        },
      },
    },
  };
}

test("switching the chat bridge updates the guidelines heading right away", async () => {
  const api = fakeExtensionApi();
  await api.settings.set("guidelines-index-enabled", true);
  const graph = fakeGuidelinesGraph();
  const priorWindow = globalThis.window;
  globalThis.window = {
    roamAlphaAPI: graph.roamAlphaAPI,
    RoamExtensionTools: {
      "roam-grid": {
        name: "Roam Grid",
        tools: [{ name: "rg_list_grids", readOnly: true, description: "List grids.", execute: async () => ({}) }],
      },
    },
  };
  const heading = () => graph.pages.get("roam/agent guidelines")?.children?.[0]?.string;
  const settle = async (want) => {
    for (let i = 0; i < 200 && heading() !== want; i += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(heading(), want);
  };
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "0.5.0-test" } });
    await settle(GUIDELINES_HEADING);
    const toggle = api.calls.lastPanel.settings.find((setting) => setting.id === "chat-bridge-enabled");
    toggle.action.onChange({ target: { checked: true } });
    await settle(GUIDELINES_HEADING_WITH_CHAT_BRIDGE);
    assert.equal(api.settings.get("chat-bridge-enabled"), true);
    api.calls.lastPanel.settings.find((setting) => setting.id === "chat-bridge-enabled").action.onChange({ target: { checked: false } });
    await settle(GUIDELINES_HEADING);
    await cleanup();
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
  }
});
