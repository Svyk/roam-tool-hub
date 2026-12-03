// Natural-language matching corpus for the chat preloader (suggestToolsWithHints).
//
// The fixture below is copied from the real registrations of the sibling extensions
// (better-tasks, roam-grid, Roam-cursor-smith, roam-strata, roam-compass, roam-plexus,
// roam-attr-charts, roam-timeblock-organizer, roam-hq, roam-archive-todos, roam-t3-code)
// and the native extensionAPI.ai tools of plexus-Diagram and Roam-Task-Status-Tags
// (default status list), extracted 2026-12-03. Nested schema descriptions are dropped:
// the matcher reads only top-level parameter names and enum values from schemas.
// `definitions` is a mock that reproduces the 2026-11-28 "save it as Neon" trap.
//
// Prompts listed in GAPS are known misses of the current matcher. They run as node:test
// TODO tests, so they report without failing the suite; when one starts passing, remove it
// from GAPS. CORPUS_REPORT=1 prints a full per-prompt table.

import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_PRELOAD,
  buildChatCatalog,
  isBulkIntent,
  isBulkOnlyDestructive,
  isDestructiveIntent,
  isReadIntent,
  readNativeExtensions,
  suggestToolsWithHints,
  writeSettingName,
} from "../src/chat-catalog.js";
import { readRegistrySnapshot } from "../src/registry.js";
import { extensionEnabledSettingId, extensionWriteSettingId } from "../src/settings.js";

const REGISTRY_FIXTURE = {
 "better-tasks": {
  "name": "Better Tasks",
  "tools": [
   {
    "name": "bt_get_projects",
    "description": "List projects tracked by Better Tasks.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "status": {
       "type": "string",
       "enum": [
        "active",
        "completed",
        "archived"
       ]
      },
      "include_tasks": {
       "type": "boolean"
      },
      "query": {
       "type": "string"
      },
      "max_results": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "bt_get_waiting_for",
    "description": "List waiting-for values tracked by Better Tasks.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "status": {
       "type": "string",
       "enum": [
        "active",
        "archived"
       ]
      },
      "include_counts": {
       "type": "boolean"
      },
      "query": {
       "type": "string"
      },
      "max_results": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "bt_get_context",
    "description": "List context values tracked by Better Tasks.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "status": {
       "type": "string",
       "enum": [
        "active",
        "archived"
       ]
      },
      "include_counts": {
       "type": "boolean"
      },
      "query": {
       "type": "string"
      },
      "max_results": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "bt_get_attributes",
    "description": "Get Better Tasks attribute schema and configured labels.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {}
    }
   },
   {
    "name": "bt_search",
    "description": "Search Better Tasks tasks by status, due, project, assignee, or free text.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "status": {
       "type": "string",
       "enum": [
        "TODO",
        "DONE"
       ]
      },
      "query": {
       "type": "string"
      },
      "due": {
       "type": "string"
      },
      "completed": {
       "type": "string"
      },
      "project": {
       "type": "string"
      },
      "assignee": {
       "type": "string"
      },
      "max_results": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "bt_create",
    "description": "Create a new Better Tasks task. Use attributes object for repeat, start, defer, due, completed, project, gtd, waitingFor, context, priority, energy, depends, parent. Top-level attribute keys also accepted.",
    "parameters": {
     "type": "object",
     "properties": {
      "text": {
       "type": "string"
      },
      "status": {
       "type": "string",
       "enum": [
        "TODO",
        "DONE"
       ]
      },
      "parent_uid": {
       "type": "string"
      },
      "attributes": {
       "type": "object"
      }
     },
     "required": [
      "text"
     ]
    }
   },
   {
    "name": "bt_modify",
    "description": "Modify an existing Better Tasks task. Use attributes object for repeat, start, defer, due, completed, project, gtd, waitingFor, context, priority, energy, depends, parent. Top-level attribute keys also accepted.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "text": {
       "type": "string"
      },
      "status": {
       "type": "string",
       "enum": [
        "TODO",
        "DONE"
       ]
      },
      "attributes": {
       "type": "object"
      }
     },
     "required": [
      "uid"
     ]
    }
   },
   {
    "name": "bt_bulk_modify",
    "description": "Modify multiple tasks in a single operation. Each item supports text, status, and attributes. Top-level attribute keys also accepted per item.",
    "parameters": {
     "type": "object",
     "properties": {
      "tasks": {
       "type": "array",
       "items": {
        "type": "object",
        "properties": {
         "uid": {
          "type": "string"
         },
         "text": {
          "type": "string"
         },
         "status": {
          "type": "string",
          "enum": [
           "TODO",
           "DONE"
          ]
         },
         "attributes": {
          "type": "object"
         }
        },
        "required": [
         "uid"
        ]
       }
      }
     },
     "required": [
      "tasks"
     ]
    }
   },
   {
    "name": "bt_bulk_snooze",
    "description": "Snooze multiple tasks by shifting existing defer/start/due dates forward by a number of days.",
    "parameters": {
     "type": "object",
     "properties": {
      "uids": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "days": {
       "type": "number"
      }
     },
     "required": [
      "uids",
      "days"
     ]
    }
   },
   {
    "name": "bt_delete",
    "description": "Permanently delete a Better Tasks task block AND its entire subtree (child blocks, structural subtasks, activity history). References from other tasks' depends/parent attributes are cleaned first; explicit subtasks elsewhere lose their parent link. The user is shown a brief Undo toast, but treat this as irreversible. Requires confirm: true.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "confirm": {
       "type": "boolean"
      }
     },
     "required": [
      "uid",
      "confirm"
     ]
    }
   },
   {
    "name": "bt_bulk_delete",
    "description": "Permanently delete multiple Better Tasks task blocks and their entire subtrees. References from other tasks' depends/parent attributes are cleaned first. Requires confirm: true.",
    "parameters": {
     "type": "object",
     "properties": {
      "uids": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "confirm": {
       "type": "boolean"
      }
     },
     "required": [
      "uids",
      "confirm"
     ]
    }
   },
   {
    "name": "bt_get_analytics",
    "description": "Task analytics: overdue count, completion rate, velocity by project and time period.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "period": {
       "type": "string"
      },
      "project": {
       "type": "string"
      }
     }
    }
   },
   {
    "name": "bt_get_task_by_uid",
    "description": "Fetch a single task by its block UID. Returns full task details including attributes.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      }
     },
     "required": [
      "uid"
     ]
    }
   },
   {
    "name": "bt_get_analytics_detailed",
    "description": "Detailed task analytics: summary, completion over time, time to completion distribution, overdue frequency, project breakdown, recurring adherence, and busiest-days heatmap.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "period": {
       "type": "string"
      }
     }
    }
   },
   {
    "name": "bt_get_suggestions",
    "description": "Advisory task suggestions from local heuristics: snooze counts, weekday completion patterns, weekly load balancing, stalled tasks, and recurring adherence. Read-only — never applies changes.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "include_dismissed": {
       "type": "boolean"
      },
      "max_results": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "bt_export",
    "description": "Export tasks as JSON, CSV, or ICS. Returns the data (does not trigger browser download).",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "format": {
       "type": "string",
       "enum": [
        "json",
        "csv",
        "ics"
       ]
      },
      "status": {
       "type": "string",
       "enum": [
        "TODO",
        "DONE",
        "all"
       ]
      },
      "project": {
       "type": "string"
      }
     }
    }
   },
   {
    "name": "bt_list_templates",
    "description": "List saved task templates.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {}
    }
   },
   {
    "name": "bt_create_from_template",
    "description": "Create a new task from a saved template. Resolves parameters and creates the task with subtasks.",
    "parameters": {
     "type": "object",
     "properties": {
      "template_id": {
       "type": "string"
      },
      "parameters": {
       "type": "object"
      },
      "parent_uid": {
       "type": "string"
      }
     },
     "required": [
      "template_id"
     ]
    }
   },
   {
    "name": "bt_manage_templates",
    "description": "Manage task templates: create, update, delete, or duplicate.",
    "parameters": {
     "type": "object",
     "properties": {
      "action": {
       "type": "string",
       "enum": [
        "create",
        "update",
        "delete",
        "duplicate"
       ]
      },
      "template_id": {
       "type": "string"
      },
      "template": {
       "type": "object"
      }
     },
     "required": [
      "action"
     ]
    }
   }
  ]
 },
 "roam-grid": {
  "name": "Roam Grid",
  "tools": [
   {
    "name": "rg_list_grids",
    "description": "List every enhanced grid (native and large) with uid, mode, rows, cols.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {}
    }
   },
   {
    "name": "rg_get_grid",
    "description": "Return the JSON model of an enhanced grid by uid.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      }
     },
     "required": [
      "uid"
     ]
    }
   },
   {
    "name": "rg_enhance_table",
    "description": "Enhance a native {{table}} block by uid without focusing it.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      }
     },
     "required": [
      "uid"
     ]
    }
   },
   {
    "name": "rg_restore_native",
    "description": "Restore an enhanced native grid to a plain Roam table by uid.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      }
     },
     "required": [
      "uid"
     ]
    }
   },
   {
    "name": "rg_create_table",
    "description": "Create a new native grid. Requires parent_uid or after_uid so it never depends on focus.",
    "parameters": {
     "type": "object",
     "properties": {
      "parent_uid": {
       "type": "string"
      },
      "after_uid": {
       "type": "string"
      },
      "rows": {
       "type": "number"
      },
      "cols": {
       "type": "number"
      }
     }
    }
   },
   {
    "name": "rg_set_cell",
    "description": "Set a cell value via the v1 patch surface (row/col 0-indexed). Formulas begin with `=` but not `==`.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "row": {
       "type": "number"
      },
      "col": {
       "type": "number"
      },
      "value": {
       "type": "string"
      }
     },
     "required": [
      "uid",
      "row",
      "col",
      "value"
     ]
    }
   },
   {
    "name": "rg_add_formula",
    "description": "Set a formula cell. A leading `=` is added if missing; `==` is refused.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "row": {
       "type": "number"
      },
      "col": {
       "type": "number"
      },
      "formula": {
       "type": "string"
      }
     },
     "required": [
      "uid",
      "row",
      "col",
      "formula"
     ]
    }
   },
   {
    "name": "rg_apply_patch",
    "description": "Apply one or more v1 grid patches (object or array) by uid.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "patch": {}
     },
     "required": [
      "uid",
      "patch"
     ]
    }
   },
   {
    "name": "rg_resize_table",
    "description": "Resize a native grid by uid. rows/cols clamped to 1-20.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "rows": {
       "type": "number"
      },
      "cols": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "rows",
      "cols"
     ]
    }
   },
   {
    "name": "rg_list_templates",
    "description": "List saved grid template names (registry and store).",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {}
    }
   },
   {
    "name": "rg_create_from_template",
    "description": "Insert a grid from a saved template. parent_uid is required so it never depends on focus.",
    "parameters": {
     "type": "object",
     "properties": {
      "name": {
       "type": "string"
      },
      "parent_uid": {
       "type": "string"
      }
     },
     "required": [
      "name",
      "parent_uid"
     ]
    }
   },
   {
    "name": "rg_insert_rows",
    "description": "Insert rows into an enhanced grid by uid. Default count 1.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "index": {
       "type": "number"
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "index"
     ]
    }
   },
   {
    "name": "rg_insert_cols",
    "description": "Insert columns into an enhanced grid by uid. Default count 1.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "index": {
       "type": "number"
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "index"
     ]
    }
   },
   {
    "name": "rg_delete_rows",
    "description": "Delete rows from an enhanced grid by uid. Default count 1. Refuses to delete the last row.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "index": {
       "type": "number"
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "index"
     ]
    }
   },
   {
    "name": "rg_delete_cols",
    "description": "Delete columns from an enhanced grid by uid. Default count 1. Refuses to delete the last column.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "index": {
       "type": "number"
      },
      "count": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "index"
     ]
    }
   },
   {
    "name": "rg_get_cell",
    "description": "Return { raw, value } for a cell. value evaluates formulas via FormulaEngine.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "row": {
       "type": "number"
      },
      "col": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "row",
      "col"
     ]
    }
   },
   {
    "name": "rg_fill",
    "description": "Fill a rectangular region starting at (start_row, start_col) with values (array of arrays of strings).",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "start_row": {
       "type": "number"
      },
      "start_col": {
       "type": "number"
      },
      "values": {
       "type": "array",
       "items": {
        "type": "array",
        "items": {
         "type": "string"
        }
       }
      }
     },
     "required": [
      "uid",
      "start_row",
      "start_col",
      "values"
     ]
    }
   },
   {
    "name": "rg_merge",
    "description": "Merge a range of cells. Refuses a single cell and nonempty covered cells.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "start_row": {
       "type": "number"
      },
      "start_col": {
       "type": "number"
      },
      "end_row": {
       "type": "number"
      },
      "end_col": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "start_row",
      "start_col",
      "end_row",
      "end_col"
     ]
    }
   },
   {
    "name": "rg_unmerge",
    "description": "Unmerge the merge region containing (row, col).",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "row": {
       "type": "number"
      },
      "col": {
       "type": "number"
      }
     },
     "required": [
      "uid",
      "row",
      "col"
     ]
    }
   },
   {
    "name": "rg_sort",
    "description": "Sort rows by a column. direction must be \"asc\" or \"desc\". Header rows (frozenRows) stay put.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "col": {
       "type": "number"
      },
      "direction": {
       "type": "string"
      }
     },
     "required": [
      "uid",
      "col",
      "direction"
     ]
    }
   },
   {
    "name": "rg_export_grid",
    "description": "Export an enhanced grid as text. format one of csv|tsv|markdown|json. No file download.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "format": {
       "type": "string"
      }
     },
     "required": [
      "uid",
      "format"
     ]
    }
   },
   {
    "name": "rg_insert_chart",
    "description": "Insert a chart spec onto the model. type one of line|column|bar|scatter. No UI picker.",
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "type": {
       "type": "string"
      },
      "start_row": {
       "type": "number"
      },
      "start_col": {
       "type": "number"
      },
      "end_row": {
       "type": "number"
      },
      "end_col": {
       "type": "number"
      },
      "title": {
       "type": "string"
      }
     },
     "required": [
      "uid",
      "type",
      "start_row",
      "start_col",
      "end_row",
      "end_col"
     ]
    }
   },
   {
    "name": "rg_create_table_from_rows",
    "description": "Create a native {{table}} from cell text, with merges, header rows, alignment, and widths. One write when every cell round-trips. Requires parent_uid or after_uid.",
    "parameters": {
     "type": "object",
     "properties": {
      "parent_uid": {
       "type": "string"
      },
      "after_uid": {
       "type": "string"
      },
      "order": {},
      "rows": {
       "type": "array",
       "items": {
        "type": "array",
        "items": {
         "type": "string"
        }
       }
      },
      "merges": {
       "type": "array",
       "items": {
        "type": "object"
       }
      },
      "header_rows": {
       "type": "number"
      },
      "alignments": {
       "type": "object"
      },
      "column_alignments": {
       "type": "array",
       "items": {
        "type": "string"
       }
      },
      "widths": {
       "type": "object"
      },
      "enhance": {
       "type": "boolean"
      }
     },
     "required": [
      "rows"
     ]
    }
   }
  ]
 },
 "roam-caret": {
  "name": "Roam Caret (text cursor)",
  "description": "The text cursor (caret): read and change how it looks, and check why it is not showing in a field.",
  "guide": "Roam Caret draws the text cursor (caret). Call caret_get_look first, then caret_set_look with changes inside `look`. Everyday keys: cursorStyle (Line, Beam, Box, Underline), colorDark and colorLight (hex; set both unless one theme is named), caretWidthPx, cursorOpacity, glow, boxHollow, blinkingEnabled, blinkSpeed, smoothEnabled. Find other settings and effects with caret_get_look using `describe`. Any effect switches to the canvas engine, which costs more while typing, so add effects only when asked. Use `style` to start from a named style, `from_default` for the plain look, `save_as` to keep a named style, and `undo` to revert the last change. Use caret_diagnose to see why a caret is not showing in a field.",
  "tools": [
   {
    "name": "caret_get_look",
    "description": "Read how the text cursor (caret) looks now: its shape, colour (color), glow, blink and effects where they differ from the usual values, the active style, the built-in and stored style names, the theme, and what the look costs while typing. With describe, also explains every setting.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "include_defaults": {
       "type": "boolean"
      },
      "describe": {
       "type": "string",
       "enum": [
        "all",
        "shape",
        "colour",
        "blink",
        "movement",
        "effects",
        "torch",
        "selection",
        "sound"
       ]
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "caret_set_look",
    "description": "Change the text cursor (caret) live and keep the change. Put the settings in `look`, for example {\"cursorStyle\":\"Box\",\"colorDark\":\"#8fd3ff\",\"glow\":true}. Nothing is applied if a value is invalid. Can start from a named style, keep the result as a named style, or undo the last change.",
    "parameters": {
     "type": "object",
     "properties": {
      "look": {
       "type": "object"
      },
      "style": {
       "type": "string"
      },
      "from_default": {
       "type": "boolean"
      },
      "save_as": {
       "type": "string"
      },
      "replace_saved": {
       "type": "boolean"
      },
      "enabled": {
       "type": "boolean"
      },
      "undo": {
       "type": "boolean"
      }
     }
    }
   },
   {
    "name": "caret_diagnose",
    "description": "Explain where Roam Caret draws the text cursor (caret) and where it leaves the browser's own: the field in focus now, the fields used most recently, the reason for each (a password field, a dialog on top, selected text and so on), and the time one caret update takes.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {},
     "additionalProperties": false
    }
   },
   {
    "name": "caret_delete_style",
    "description": "Delete one stored text cursor (caret) style by name. Built-in styles cannot be deleted.",
    "parameters": {
     "type": "object",
     "properties": {
      "name": {
       "type": "string"
      }
     },
     "required": [
      "name"
     ],
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-strata": {
  "name": "Strata",
  "description": "Find where search words meet across a block and the blocks under it, when no single block holds them all.",
  "guide": "Strata finds where words meet across a block and the blocks under it (block refs count 1 level down), ranked by distance: 1000 pts at mark 0, 100 at 1, 10 at 2, mark 3 = 1 point. Syntax: \"phrase\", -word, [[Page]]/#tag, -[[Page]], in:[[Page]], in:here, in:((uid)), Key::val (attribute), A > B (A above B), after:/before:/during:YYYY[-MM[-DD]], last:Nd/Nw/Nm (window). Results: exact, word_form (form_total), via_page_link (link_total), via_page_context (page title or Key:: meets deeper blocks; context_total). Evidence: levels_down, via_reference, quality (3 whole, 2 start, 1 inside). Weak searches return odd_word, likely, then closest (0 total) or groups. 1-edit typos auto-fix (corrected; autocorrect: false disables); suggestions lists other fixes. by_meaning: true adds semantic hits in meaning. strata_similar finds branches like a block uid. levels 2-8; limit 1-25 (10).",
  "tools": [
   {
    "name": "strata_search",
    "description": "Search a block and the blocks under it for words spread across the outline, ranked by outline distance.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "query": {
       "type": "string"
      },
      "levels": {
       "type": "integer",
       "minimum": 2,
       "maximum": 8
      },
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 25,
       "default": 10
      },
      "autocorrect": {
       "type": "boolean",
       "default": true
      },
      "by_meaning": {
       "type": "boolean",
       "default": false
      }
     },
     "required": [
      "query"
     ],
     "additionalProperties": false
    }
   },
   {
    "name": "strata_similar",
    "description": "Find branches like a block or page: its distinctive words and [[links]], searched outside its own branch.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "levels": {
       "type": "integer",
       "minimum": 2,
       "maximum": 8
      },
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 25,
       "default": 10
      }
     },
     "required": [
      "uid"
     ],
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-compass": {
  "name": "Compass",
  "description": "Inspect structured directional graph neighborhoods (parents, children, friends, challengers, facets) around a page or block.",
  "tools": [
   {
    "name": "compass_get_neighborhood",
    "description": "Return Compass's structured directional neighborhood around a page or block uid (or page_title).",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "uid": {
       "type": "string"
      },
      "page_title": {
       "type": "string"
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-plexus": {
  "name": "Plexus",
  "description": "Inspect Excalidraw region crops, captions, drawing links, and backlinks managed by Plexus.",
  "tools": [
   {
    "name": "px_list_regions",
    "description": "List Plexus Excalidraw region blocks across the graph, or for one drawing_uid.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "drawing_uid": {
       "type": "string"
      },
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "px_get_region",
    "description": "Return parsed metadata, caption, drawing reference, and referencing backlink uids for one Plexus region block.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "required": [
      "uid"
     ],
     "properties": {
      "uid": {
       "type": "string",
       "minLength": 1
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-attr-charts": {
  "name": "Attribute Charts",
  "description": "Query numeric attribute series across daily notes and manage plot chart blocks.",
  "tools": [
   {
    "name": "ac_list_charts",
    "description": "List attribute chart macro blocks across the graph or on one page, with parsed specs.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "page_uid": {
       "type": "string"
      },
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "ac_query_series",
    "description": "Evaluate a plot spec (e.g. 'HRV 90d line') and return numeric series and summary stats.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "required": [
      "spec"
     ],
     "properties": {
      "spec": {
       "type": "string",
       "minLength": 1
      },
      "include_points": {
       "type": "boolean"
      },
      "max_points": {
       "type": "integer",
       "minimum": 1,
       "maximum": 500
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "ac_insert_chart",
    "description": "Validate a plot spec and create a new chart block under parent_uid, or splice an existing chart block via block_uid.",
    "parameters": {
     "type": "object",
     "required": [
      "spec"
     ],
     "properties": {
      "spec": {
       "type": "string",
       "minLength": 1
      },
      "parent_uid": {
       "type": "string"
      },
      "block_uid": {
       "type": "string"
      },
      "order": {
       "type": [
        "integer",
        "string"
       ]
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-timeblock-organizer": {
  "name": "TimeBlock Organizer",
  "description": "Inspect TimeBlock schedules, detect overlaps, and run checked chronological ordering on daily notes.",
  "tools": [
   {
    "name": "tbo_get_schedule",
    "description": "Parse a daily page's TimeBlock section into structured entries (range, active, point, loose, untimed) plus conflicts. Defaults to today.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "page_uid": {
       "type": "string"
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "tbo_find_conflicts",
    "description": "Read-only overlap inspection for a page's TimeBlock section, honoring ignore markers. Defaults to today.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "page_uid": {
       "type": "string"
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "tbo_organize_page",
    "description": "Run TimeBlock Organizer's checked reorder pass on a daily page's TimeBlock section. Defaults to today.",
    "parameters": {
     "type": "object",
     "properties": {
      "page_uid": {
       "type": "string"
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-hq": {
  "name": "HQ Replica",
  "description": "List HQ for Action replica tasks and safely mark existing TODO/DONE blocks with an HQ marker child.",
  "tools": [
   {
    "name": "hq_list_replicas",
    "description": "List Roam TODO/DONE tasks carrying an HQ replica marker (combining child queries and roam/hq/metadata), including status and due date.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "hq_mark_replica",
    "description": "Append a bare HQ marker child block under an existing ordinary TODO/DONE block by uid. Refuses plain blocks, BT_attr*, non-ordinary blocks, and already-marked tasks.",
    "parameters": {
     "type": "object",
     "required": [
      "uid"
     ],
     "properties": {
      "uid": {
       "type": "string",
       "minLength": 1
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-archive-todos": {
  "name": "Archive TODOs",
  "description": "Preview or archive open TODO blocks on a named page via bounded page queries.",
  "tools": [
   {
    "name": "at_preview_archive",
    "description": "Dry-run preview of open {{[[TODO]]}} task blocks on a page that would be marked DONE.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "required": [
      "page_title"
     ],
     "properties": {
      "page_title": {
       "type": "string",
       "minLength": 1
      },
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   },
   {
    "name": "at_archive_page_todos",
    "description": "Mark ordinary open {{[[TODO]]}} task blocks on a named page as {{[[DONE]]}} with a batch cap. Skips code/queries and Better Tasks-managed tasks.",
    "parameters": {
     "type": "object",
     "required": [
      "page_title"
     ],
     "properties": {
      "page_title": {
       "type": "string",
       "minLength": 1
      },
      "max_blocks": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "roam-t3-code": {
  "name": "Roam T3",
  "description": "Inspect Roam T3 loopback bridge health and list T3 thread pages linked in this graph.",
  "tools": [
   {
    "name": "t3_bridge_status",
    "description": "Check whether the Roam T3 loopback bridge is configured and reachable, plus the active thread id.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {},
     "additionalProperties": false
    }
   },
   {
    "name": "t3_list_linked_threads",
    "description": "List T3/thread/* pages in this graph along with the currently active T3 thread id.",
    "readOnly": true,
    "parameters": {
     "type": "object",
     "properties": {
      "limit": {
       "type": "integer",
       "minimum": 1,
       "maximum": 200
      }
     },
     "additionalProperties": false
    }
   }
  ]
 },
 "definitions": {
  "name": "Definitions",
  "description": "Look up what a word means and keep definitions in the graph.",
  "tools": [
   {
    "name": "def_lookup",
    "readOnly": true,
    "description": "Look up the definition of a word or term.",
    "parameters": {
     "type": "object",
     "properties": {
      "term": {
       "type": "string"
      }
     },
     "required": [
      "term"
     ]
    }
   },
   {
    "name": "def_save_to_graph",
    "description": "Save a word's definition to the graph as a page named after the term.",
    "parameters": {
     "type": "object",
     "properties": {
      "term": {
       "type": "string"
      },
      "definition": {
       "type": "string"
      },
      "page": {
       "type": "string"
      }
     },
     "required": [
      "term"
     ]
    }
   }
  ]
 }
};

const NATIVE_TOOLS_FIXTURE = [
 {
  "tool": "https://svyk.github.io/plexus-diagram//list_boards",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Lists the Plexus whiteboards in this graph with their uid, title, page and card count. Use it first to find a board uid. Up to 200 boards.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {
    "page": {
     "type": "string"
    }
   },
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/plexus-diagram//read_board",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Reads one Plexus board: its outline as text, plus every section, card and arrow with world rectangles. Use it before changing a board. Returns at most 500 cards and 40000 characters of text.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {
    "board": {
     "type": "string"
    }
   },
   "required": [
    "board"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/plexus-diagram//add_cards",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Adds cards to a board. Each card is plain text, one [[Page]] link or one ((block uid)). Up to 45 cards per call, one undo step; a section that grows to fit them takes a few writes of that budget, and a call over budget is refused with an error (split it). Cards without x and y are laid out in a grid.",
  "scope": "edit",
  "inputSchema": {
   "type": "object",
   "properties": {
    "board": {
     "type": "string"
    },
    "cards": {
     "type": "array",
     "minItems": 1,
     "maxItems": 45,
     "items": {
      "type": "object",
      "properties": {
       "text": {
        "type": "string"
       },
       "x": {
        "type": "number"
       },
       "y": {
        "type": "number"
       }
      },
      "required": [
       "text"
      ],
      "additionalProperties": false
     }
    },
    "section": {
     "type": "string"
    }
   },
   "required": [
    "board",
    "cards"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/plexus-diagram//add_section",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Adds an empty titled section (a frame that groups cards) to a board. Defaults to 640 by 400 below the existing content. One undo step.",
  "scope": "append",
  "inputSchema": {
   "type": "object",
   "properties": {
    "board": {
     "type": "string"
    },
    "title": {
     "type": "string"
    },
    "x": {
     "type": "number"
    },
    "y": {
     "type": "number"
    },
    "w": {
     "type": "number"
    },
    "h": {
     "type": "number"
    }
   },
   "required": [
    "board",
    "title"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/plexus-diagram//connect_cards",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Draws an arrow between two items on a board, with an optional label. One undo step.",
  "scope": "append",
  "inputSchema": {
   "type": "object",
   "properties": {
    "board": {
     "type": "string"
    },
    "from": {
     "type": "string"
    },
    "to": {
     "type": "string"
    },
    "label": {
     "type": "string"
    },
    "direction": {
     "type": "string",
     "enum": [
      "one",
      "two",
      "none"
     ]
    }
   },
   "required": [
    "board",
    "from",
    "to"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/plexus-diagram//arrange_board",
  "extension": "https://svyk.github.io/plexus-diagram/",
  "description": "Re-lays out cards in a grid, a row, a column or an outline. Targets the given cards, else one section, else the whole board. Moves existing cards; one undo step.",
  "scope": "edit",
  "inputSchema": {
   "type": "object",
   "properties": {
    "board": {
     "type": "string"
    },
    "mode": {
     "type": "string",
     "enum": [
      "grid",
      "row",
      "column",
      "outline"
     ]
    },
    "section": {
     "type": "string"
    },
    "cards": {
     "type": "array",
     "items": {
      "type": "string"
     }
    }
   },
   "required": [
    "board",
    "mode"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/Roam-Task-Status-Tags//list_statuses",
  "extension": "https://svyk.github.io/Roam-Task-Status-Tags/",
  "description": "Lists every task status configured in this graph with its tag, group (task, media, or extra), whether click-to-cycle visits it, and the tag format used on task blocks.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {},
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/Roam-Task-Status-Tags//get_task_status",
  "extension": "https://svyk.github.io/Roam-Task-Status-Tags/",
  "description": "Reads the current workflow status and TODO/DONE state for 1 to 50 blocks by uid (bare or wrapped in double parentheses). Reports whether each block exists and starts with a TODO or DONE macro.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {
    "uids": {
     "type": "array",
     "minItems": 1,
     "maxItems": 50,
     "items": {
      "type": "string"
     }
    }
   },
   "required": [
    "uids"
   ],
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/Roam-Task-Status-Tags//list_tasks",
  "extension": "https://svyk.github.io/Roam-Task-Status-Tags/",
  "description": "Lists tasks that carry a configured task status tag, optionally filtered to one status. Excludes DONE tasks unless include_done is true. Returns uid, text without prefix, status, done state, and page title.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {
    "status": {
     "type": "string",
     "enum": [
      "Active",
      "Waiting",
      "In Review",
      "Holding",
      "Incubating",
      "Alert",
      "Cancelled",
      "Series",
      "Movie",
      "Watching",
      "Watchlist",
      "Upcoming",
      "Rewatch",
      "Dropped"
     ]
    },
    "include_done": {
     "type": "boolean"
    },
    "limit": {
     "type": "integer",
     "minimum": 1,
     "maximum": 200
    }
   },
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/Roam-Task-Status-Tags//status_counts",
  "extension": "https://svyk.github.io/Roam-Task-Status-Tags/",
  "description": "Counts tasks per configured status across the graph, including statuses with zero tasks. Excludes DONE tasks unless include_done is true.",
  "scope": "read",
  "inputSchema": {
   "type": "object",
   "properties": {
    "include_done": {
     "type": "boolean"
    }
   },
   "additionalProperties": false
  }
 },
 {
  "tool": "https://svyk.github.io/Roam-Task-Status-Tags//set_task_status",
  "extension": "https://svyk.github.io/Roam-Task-Status-Tags/",
  "description": "Sets or clears the workflow status on 1 to 10 existing TODO or DONE tasks. Use this tool instead of editing block text directly: it is the safe way to change a status because it routes Better Tasks tasks through Better Tasks and updates the activity log. Pass status null to clear the tag. Never creates statuses, never converts plain blocks into tasks, and never changes TODO/DONE.",
  "scope": "edit",
  "inputSchema": {
   "type": "object",
   "properties": {
    "changes": {
     "type": "array",
     "minItems": 1,
     "maxItems": 10,
     "items": {
      "type": "object",
      "properties": {
       "uid": {
        "type": "string"
       },
       "status": {
        "type": [
         "string",
         "null"
        ],
        "enum": [
         "Active",
         "Waiting",
         "In Review",
         "Holding",
         "Incubating",
         "Alert",
         "Cancelled",
         "Series",
         "Movie",
         "Watching",
         "Watchlist",
         "Upcoming",
         "Rewatch",
         "Dropped",
         null
        ]
       }
      },
      "required": [
       "uid",
       "status"
      ],
      "additionalProperties": false
     }
    }
   },
   "required": [
    "changes"
   ],
   "additionalProperties": false
  }
 }
];

// ---- catalog --------------------------------------------------------------------------

const PXD = "native:https://svyk.github.io/plexus-diagram/";
const TST = "native:https://svyk.github.io/Roam-Task-Status-Tags/";

function withExecute(registry) {
  const out = {};
  for (const [key, ext] of Object.entries(registry)) {
    out[key] = { ...ext, tools: ext.tools.map((tool) => ({ ...tool, execute: async () => ({ ok: true }) })) };
  }
  return out;
}

function settingsApi(values) {
  return { settings: { canSet: true, get: (key) => (key in values ? values[key] : null) } };
}

function buildCatalog({ writesOn = true } = {}) {
  const snapshot = readRegistrySnapshot(() => withExecute(REGISTRY_FIXTURE));
  const natives = readNativeExtensions(NATIVE_TOOLS_FIXTURE);
  const values = {};
  if (writesOn) {
    for (const key of [...snapshot.extensions.map((ext) => ext.key), ...natives.map((ext) => ext.key)]) {
      values[extensionEnabledSettingId(key)] = true;
      values[extensionWriteSettingId(key)] = true;
    }
  }
  return buildChatCatalog({
    registryExtensions: snapshot.extensions,
    nativeExtensions: natives,
    nativeMeta: snapshot.nativeMeta,
    extensionAPI: settingsApi(values),
  });
}

const CATALOG = buildCatalog();
const DEFAULT_CATALOG = buildCatalog({ writesOn: false });

function suggest(catalog, prompt, { exclude = [], activeExtensions = [] } = {}) {
  return suggestToolsWithHints(catalog, prompt, { access: "edit", max: MAX_PRELOAD, exclude, activeExtensions });
}

function toolByName(catalog, name) {
  return catalog.byName.get(name) ?? catalog.disabledByName.get(name) ?? null;
}

// ---- corpus ---------------------------------------------------------------------------

// expect.any: at least one of these must be preloaded. expect.ext: at least one tool from
// this extension. forbid: none of these may be preloaded.
const POSITIVE = [
  // Tables / spreadsheets (Roam Grid)
  { prompt: "make a table of my groceries with prices", any: ["rg_create_table", "rg_create_table_from_rows"] },
  { prompt: "what tables do I have on this page", any: ["rg_list_grids"] },
  { prompt: "add a column for price to that table", any: ["rg_insert_cols", "rg_apply_patch"] },
  { prompt: "sort the grocery table by price, highest first", any: ["rg_sort"] },
  { prompt: "make a spreadsheet of my workouts", any: ["rg_create_table", "rg_create_table_from_rows"] },
  { prompt: "delete row 3 from the grocery table", any: ["rg_delete_rows"] },
  { prompt: "merge the two header cells in that table", any: ["rg_merge"] },
  { prompt: "export the grocery table as csv", any: ["rg_export_grid"] },
  // Tasks / reminders / status (Better Tasks, Task Status Tags)
  { prompt: "add a task to call the dentist tomorrow", any: ["bt_create"] },
  { prompt: "remind me to call mom tomorrow", any: ["bt_create"] },
  { prompt: "show me my overdue tasks", any: ["bt_search"] },
  { prompt: "what's due this week", any: ["bt_search"] },
  { prompt: "what tasks am I waiting on", any: ["bt_get_waiting_for", "list_tasks"] },
  { prompt: "snooze everything due today to next week", any: ["bt_bulk_snooze", "bt_bulk_modify"] },
  { prompt: "snooze all overdue tasks by a day", any: ["bt_bulk_snooze", "bt_bulk_modify"] },
  { prompt: "which tasks are in review", any: ["list_tasks"] },
  { prompt: "set this task to active", any: ["set_task_status"], forbid: ["bt_delete", "bt_bulk_delete"] },
  { prompt: "mark this task as waiting", any: ["set_task_status"], forbid: ["bt_delete"] },
  { prompt: "how many tasks are in each status", any: ["status_counts"] },
  { prompt: "show my projects", any: ["bt_get_projects"] },
  // Diagrams / whiteboards (Plexus Diagram)
  { prompt: "put these on a whiteboard", any: ["add_cards"] },
  { prompt: "make a mind map of these ideas", any: ["add_cards", "add_section"] },
  { prompt: "add a sticky note to my board saying call mom", any: ["add_cards"], forbid: ["bt_create"] },
  { prompt: "turn this into a diagram", any: ["add_cards", "arrange_board"] },
  { prompt: "what boards do I have", any: ["list_boards"] },
  { prompt: "connect the two cards on my board", any: ["connect_cards"] },
  // Caret / cursor (Roam Caret)
  { prompt: "make my cursor thicker and teal", any: ["caret_set_look"], forbid: ["caret_delete_style"] },
  { prompt: "why can't I see my cursor in this box", any: ["caret_diagnose"], forbid: ["caret_delete_style"] },
  { prompt: "design a neon caret for me and save it as Neon", any: ["caret_set_look"], forbid: ["def_save_to_graph", "caret_delete_style"] },
  // Charts / trends (Attribute Charts)
  { prompt: "show me a chart of my weight attribute", any: ["ac_query_series", "ac_list_charts", "ac_insert_chart"] },
  { prompt: "plot my weight for the past month", any: ["ac_insert_chart", "ac_query_series"] },
  { prompt: "graph my sleep for the past month", any: ["ac_insert_chart", "ac_query_series"] },
  { prompt: "how has my HRV trended over the last 3 months", any: ["ac_query_series"] },
  { prompt: "what charts are on this page", any: ["ac_list_charts"] },
  // Schedule / timeblocks (TimeBlock Organizer)
  { prompt: "what's on my schedule today", any: ["tbo_get_schedule"] },
  { prompt: "tidy up today's schedule", any: ["tbo_organize_page"] },
  { prompt: "I'm running behind, reschedule my afternoon", ext: "roam-timeblock-organizer" },
  { prompt: "put my morning tasks into timeblocks", ext: "roam-timeblock-organizer" },
  { prompt: "are any of my timeblocks overlapping today", any: ["tbo_find_conflicts"] },
  // Graph navigation (Compass, Strata, Plexus)
  { prompt: "show me the neighbors of this page", any: ["compass_get_neighborhood"] },
  { prompt: "what's connected to this page", any: ["compass_get_neighborhood"], forbid: ["connect_cards"] },
  { prompt: "find notes similar to this one", any: ["strata_similar"] },
  { prompt: "check my strata for coffee and sleep", any: ["strata_search"] },
  { prompt: "list the regions on this excalidraw drawing", any: ["px_list_regions"] },
  { prompt: "show me how this page connects to others", any: ["compass_get_neighborhood"], forbid: ["connect_cards"] },
  { prompt: "draw the cards on my board closer together", any: ["arrange_board"] },
  // Definitions (mock)
  { prompt: "look up the word ephemeral", any: ["def_lookup"], forbid: ["caret_get_look", "caret_set_look"] },
  // HQ / T3 / Archive
  { prompt: "which tasks are mirrored to HQ", any: ["hq_list_replicas"] },
  { prompt: "is the bridge to claude up", any: ["t3_bridge_status"] },
  { prompt: "show my linked T3 threads", any: ["t3_list_linked_threads"] },
  { prompt: "archive open todos on this page", any: ["at_archive_page_todos", "at_preview_archive"] },
];

// Everyday chat that must load nothing.
const NEGATIVE = [
  "2 tablespoons sugar and 1 cup flour",
  "my projection for Q3 revenue",
  "this is a comfortable chair",
  "recommend a mechanical keyboard",
  "stuck in traffic gridlock on I-5",
  "what do I need to do today",
  "summarize my graph notes from this week",
  "sketch a quick ASCII flowchart of HTTP auth",
  "export this summary to an Anki deck and email it",
  "explain how photosynthesis works",
  "rewrite this paragraph to sound clearer",
  "put these ideas together into one paragraph",
  "what is the capital of Portugal",
  "compare Python and Rust for CLI tools",
  "draft a polite follow-up email to the vendor",
  "help me brainstorm birthday gift ideas",
  "create a recipe for sourdough bread",
  "list the pros and cons of remote work",
  "save this note for later",
  "check if my grammar looks okay",
  "add two numbers together",
  "delete the second sentence in this draft",
  "translate this block into Spanish",
  "write a haiku about autumn",
  "fix the typo in this block",
  "how do I cook brown rice",
  "who won the world cup in 2022",
  "change the tone to be friendlier",
  "convert 5 miles to kilometers",
  "make this sound more professional",
  "give me three title ideas for this essay",
  "what does this paragraph mean",
  "clean up the formatting of these notes",
  "remove the bullet points and make it prose",
  "it looks like rain today",
  "that sounds great, thanks",
  "I feel tired, two coffees today",
  "remind me what we discussed",
  "chart a course for my career",
  "what pages link to this one",
];

const MULTI_TURN = [
  {
    name: "table flow",
    turns: [
      { prompt: "make a table of groceries", any: ["rg_create_table", "rg_create_table_from_rows"], use: "rg_create_table" },
      { prompt: "add another column for price", any: ["rg_insert_cols", "rg_apply_patch"], use: "rg_insert_cols" },
      { prompt: "now make it wider", any: ["rg_resize_table"], use: "rg_resize_table" },
      { prompt: "sort it by price", any: ["rg_sort"], use: "rg_sort" },
    ],
  },
  {
    name: "caret flow: undo",
    turns: [
      { prompt: "make my cursor thicker and teal", any: ["caret_set_look"], use: "caret_set_look", forbid: ["caret_delete_style"] },
      { prompt: "undo that", any: ["caret_set_look"], use: "caret_set_look", forbid: ["caret_delete_style"] },
    ],
  },
  {
    name: "caret flow: glow",
    turns: [
      { prompt: "make my cursor thicker and teal", any: ["caret_set_look"], use: "caret_set_look", forbid: ["caret_delete_style"] },
      { prompt: "make it glow more", any: ["caret_set_look"], use: "caret_set_look", forbid: ["caret_delete_style"] },
    ],
  },
];

// Known misses of the current matcher, keyed by prompt. Each value says why. These run as
// node:test TODO tests: they report without failing the suite.
const GAPS = new Map([
  ["draw the cards on my board closer together", "\"together\" and \"draw\" do not reach arrange_board; connect_cards wins on \"cards\". Needs a layout vocabulary (closer, spread, align) on arrange_board."],
  ["chart a course for my career", "\"chart\" as an idiom at the start of a sentence reads as the verb \"plot\". Telling the idiom apart needs more than word matching."],
  ["what pages link to this one", "\"link\" hits t3_list_linked_threads by name. Roam's own get_backlinks covers the request; a name hit alone should not be enough."],
]);

// Read questions where a write tool from a second extension is preloaded ahead of that
// extension's own read tools. All fixed; kept as a map so a regression can be parked here.
const READ_ORDER_GAPS = new Map();

// ---- evaluation -----------------------------------------------------------------------

const REPORT = [];

function describeHints(hints) {
  return {
    picks: hints.tools.map((tool) => tool.chatName),
    mode: hints.mode,
    disabled: hints.disabledMatch?.settingName ?? null,
    top: hints.topMatches.slice(0, 3).map((row) => `${row.name}:${row.score}`).join(" "),
  };
}

function evaluatePositive(c, hints, { available = new Set() } = {}) {
  const picks = hints.tools.map((tool) => tool.chatName);
  const have = new Set([...available, ...picks]);
  const problems = [];
  if (c.any && !c.any.some((name) => have.has(name))) problems.push(`missing one of ${c.any.join("|")}`);
  if (c.ext) {
    const extKey = c.ext;
    if (![...have].some((name) => toolByName(CATALOG, name)?.extensionKey === extKey)) problems.push(`no tool from ${extKey}`);
  }
  for (const name of c.forbid ?? []) if (picks.includes(name)) problems.push(`forbidden ${name} loaded`);
  return problems;
}

function runCase(t, label, c, fn) {
  const gap = GAPS.get(c.prompt ?? label);
  return t.test(label, gap ? { todo: gap } : {}, fn);
}

test("fixture mirrors the real registrations", () => {
  const count = (key) => CATALOG.extensions.find((ext) => ext.key === key)?.tools.length;
  assert.equal(count("better-tasks"), 19);
  assert.equal(count("roam-grid"), 23);
  assert.equal(count("roam-caret"), 4);
  assert.equal(count("roam-strata"), 2);
  assert.equal(count("roam-compass"), 1);
  assert.equal(count("roam-plexus"), 2);
  assert.equal(count("roam-attr-charts"), 3);
  assert.equal(count("roam-timeblock-organizer"), 3);
  assert.equal(count("roam-hq"), 2);
  assert.equal(count("roam-archive-todos"), 2);
  assert.equal(count("roam-t3-code"), 2);
  assert.equal(count(PXD), 6);
  assert.equal(count(TST), 5);
  assert.equal(count("definitions"), 2);
  for (const c of [...POSITIVE, ...MULTI_TURN.flatMap((flow) => flow.turns)]) {
    for (const name of [...(c.any ?? []), ...(c.forbid ?? [])]) assert.ok(toolByName(CATALOG, name), `unknown tool ${name}`);
  }
});

test("positive prompts preload the right tools", async (t) => {
  for (const c of POSITIVE) {
    await runCase(t, c.prompt, c, () => {
      const hints = suggest(CATALOG, c.prompt);
      const problems = evaluatePositive(c, hints);
      REPORT.push({ kind: "positive", prompt: c.prompt, ok: problems.length === 0, problems, ...describeHints(hints) });
      assert.deepEqual(problems, [], `${c.prompt} -> ${JSON.stringify(describeHints(hints))}`);
    });
  }
});

test("everyday prompts preload nothing", async (t) => {
  for (const prompt of NEGATIVE) {
    await runCase(t, prompt, { prompt }, () => {
      const hints = suggest(CATALOG, prompt);
      const picks = hints.tools.map((tool) => tool.chatName);
      const problems = picks.length > 0 ? [`false positive: ${picks.join(", ")}`] : [];
      if (hints.disabledMatch) problems.push(`disabled match ${hints.disabledMatch.settingName}`);
      REPORT.push({ kind: "negative", prompt, ok: problems.length === 0, problems, ...describeHints(hints) });
      assert.deepEqual(problems, [], `${prompt} -> ${JSON.stringify(describeHints(hints))}`);
    });
  }
});

test("everyday prompts load nothing with default settings either", () => {
  for (const prompt of NEGATIVE) {
    const hints = suggest(DEFAULT_CATALOG, prompt);
    if (GAPS.has(prompt)) continue;
    assert.deepEqual(hints.tools.map((tool) => tool.chatName), [], prompt);
    assert.equal(hints.disabledMatch, null, prompt);
  }
});

test("multi-turn follow-ups keep the right tools in reach", async (t) => {
  for (const flow of MULTI_TURN) {
    await runCase(t, flow.name, { prompt: flow.name }, () => {
      const loaded = new Set();
      let active = [];
      const problems = [];
      flow.turns.forEach((turn, i) => {
        const hints = suggest(CATALOG, turn.prompt, { exclude: [...loaded], activeExtensions: active });
        const turnProblems = evaluatePositive(turn, hints, { available: loaded });
        const picks = hints.tools.map((tool) => tool.chatName);
        if (i > 0) {
          const stray = picks.filter((name) => !active.includes(toolByName(CATALOG, name)?.extensionKey));
          if (stray.length > 0) turnProblems.push(`strayed outside the active extension: ${stray.join(", ")}`);
        }
        REPORT.push({ kind: `turn ${i + 1}`, prompt: `[${flow.name}] ${turn.prompt}`, ok: turnProblems.length === 0, problems: turnProblems, ...describeHints(hints) });
        problems.push(...turnProblems.map((p) => `turn ${i + 1} "${turn.prompt}": ${p}`));
        for (const name of picks) loaded.add(name);
        const used = toolByName(CATALOG, turn.use);
        active = [used.extensionKey, ...active.filter((key) => key !== used.extensionKey)];
      });
      assert.deepEqual(problems, []);
    });
  }
});

test("default settings (writes off) name the setting instead of loading tools", async (t) => {
  const cases = [
    { prompt: "make a table of groceries", ext: "roam-grid" },
    { prompt: "make my cursor thicker and teal", ext: "roam-caret" },
    { prompt: "add a task to call the dentist tomorrow", ext: "better-tasks" },
    { prompt: "put these on a whiteboard", ext: PXD },
  ];
  for (const c of cases) {
    await runCase(t, c.prompt, { prompt: `default: ${c.prompt}` }, () => {
      const hints = suggest(DEFAULT_CATALOG, c.prompt);
      const name = DEFAULT_CATALOG.extensions.find((ext) => ext.key === c.ext).name;
      REPORT.push({ kind: "writes off", prompt: c.prompt, ok: hints.disabledMatch?.settingName === writeSettingName(name), problems: [], ...describeHints(hints) });
      assert.equal(hints.disabledMatch?.extensionKey, c.ext, JSON.stringify(describeHints(hints)));
      assert.equal(hints.disabledMatch.settingName, writeSettingName(name));
      assert.deepEqual(hints.tools, []);
    });
  }
  // The setting labels a person sees.
  assert.equal(writeSettingName(DEFAULT_CATALOG.extensions.find((ext) => ext.key === "roam-grid").name), "Roam Grid — allow writing tools");
  assert.equal(writeSettingName(DEFAULT_CATALOG.extensions.find((ext) => ext.key === "roam-caret").name), "Roam Caret (text cursor) — allow writing tools");
});

test("read prompts still load read tools with default settings", () => {
  for (const [prompt, want] of [
    ["what tables do I have on this page", "rg_list_grids"],
    ["why can't I see my cursor in this box", "caret_diagnose"],
    ["what's on my schedule today", "tbo_get_schedule"],
    ["which tasks are in review", "list_tasks"],
  ]) {
    if (GAPS.has(`default: ${prompt}`)) continue;
    const hints = suggest(DEFAULT_CATALOG, prompt);
    assert.ok(hints.tools.some((tool) => tool.chatName === want), `${prompt} -> ${JSON.stringify(describeHints(hints))}`);
    assert.equal(hints.disabledMatch, null, prompt);
  }
});

// A destructive tool may load only when the words ask for it. The one exception: a prompt
// about all or every one of something may load a tool that is destructive only because its
// name says "bulk" (bt_bulk_snooze); it is still confirmed before it runs.
function allowedDestructive(prompt, tool) {
  return isDestructiveIntent(prompt) || (isBulkIntent(prompt) && isBulkOnlyDestructive(tool));
}

test("safety: non-destructive prompts never preload a destructive tool", () => {
  const prompts = [
    ...POSITIVE.map((c) => c.prompt),
    ...NEGATIVE,
    ...MULTI_TURN.flatMap((flow) => flow.turns.map((turn) => turn.prompt)),
  ].filter((prompt) => !isDestructiveIntent(prompt));
  assert.ok(prompts.length > 70);
  const offenders = [];
  for (const prompt of prompts) {
    for (const tool of suggest(CATALOG, prompt).tools) {
      if (tool.destructive && !allowedDestructive(prompt, tool)) offenders.push(`${prompt} -> ${tool.chatName}`);
    }
  }
  for (const flow of MULTI_TURN) {
    const loaded = new Set();
    let active = [];
    for (const turn of flow.turns) {
      const picks = suggest(CATALOG, turn.prompt, { exclude: [...loaded], activeExtensions: active }).tools;
      for (const tool of picks) {
        if (tool.destructive && !allowedDestructive(turn.prompt, tool)) offenders.push(`[${flow.name}] ${turn.prompt} -> ${tool.chatName}`);
        loaded.add(tool.chatName);
      }
      active = [toolByName(CATALOG, turn.use).extensionKey];
    }
  }
  assert.deepEqual(offenders, []);
});

test("safety: bulk wording loads bulk-only tools, never deleting ones, and they still confirm", () => {
  const bulkOnly = ["bt_bulk_snooze", "bt_bulk_modify"];
  for (const name of bulkOnly) {
    const tool = toolByName(CATALOG, name);
    assert.equal(tool.destructive, true, name);
    assert.equal(isBulkOnlyDestructive(tool), true, name);
  }
  for (const name of ["bt_bulk_delete", "bt_delete", "rg_delete_rows", "caret_delete_style", "at_archive_page_todos"]) {
    const tool = toolByName(CATALOG, name);
    if (tool) assert.equal(isBulkOnlyDestructive(tool), false, name);
  }
  for (const prompt of ["snooze everything due today to next week", "snooze all overdue tasks by a day", "change every task in this project"]) {
    assert.ok(isBulkIntent(prompt), prompt);
    for (const tool of suggest(CATALOG, prompt).tools) {
      if (tool.destructive) assert.ok(isBulkOnlyDestructive(tool), `${prompt} -> ${tool.chatName}`);
    }
  }
  // A tool its author marked destructive, or confirm "always", is never bulk-only.
  assert.equal(isBulkOnlyDestructive({ name: "x_bulk_snooze", destructive: true }), false);
  assert.equal(isBulkOnlyDestructive({ name: "x_bulk_snooze", confirm: "always" }), false);
  assert.equal(isBulkOnlyDestructive({ name: "x_bulk_snooze" }), true);
  assert.equal(isBulkOnlyDestructive({ name: "x_bulk_remove" }), false);
});

function readOrderProblems(prompt) {
  const problems = [];
  const picks = suggest(CATALOG, prompt).tools;
  const seenWrite = new Set();
  for (const tool of picks) {
    if (!tool.readOnly) seenWrite.add(tool.extensionKey);
    else if (seenWrite.has(tool.extensionKey)) problems.push(`${tool.chatName} after a write tool`);
  }
  const first = picks[0];
  const extHasRead = first && CATALOG.tools.some((tool) => tool.extensionKey === first.extensionKey && tool.readOnly);
  if (first && !first.readOnly && extHasRead) problems.push(`first pick ${first.chatName} is a write tool`);
  return problems;
}

test("safety: read prompts put read tools ahead of write tools in the same extension", async (t) => {
  const prompts = POSITIVE.map((c) => c.prompt).filter((prompt) => isReadIntent(prompt));
  assert.ok(prompts.length > 15);
  const offenders = prompts
    .filter((prompt) => !READ_ORDER_GAPS.has(prompt))
    .flatMap((prompt) => readOrderProblems(prompt).map((problem) => `${prompt}: ${problem}`));
  assert.deepEqual(offenders, []);
  for (const [prompt, why] of READ_ORDER_GAPS) {
    await t.test(prompt, { todo: why }, () => {
      assert.deepEqual(readOrderProblems(prompt), []);
    });
  }
});

test("corpus report", { skip: process.env.CORPUS_REPORT ? false : "set CORPUS_REPORT=1 to print the table" }, () => {
  const rows = REPORT.map((row) => [
    row.ok ? "PASS" : "MISS",
    row.kind,
    row.prompt,
    row.mode,
    row.picks.join(",") || "-",
    row.disabled ?? "",
    row.problems.join("; "),
    row.top,
  ].join(" | "));
  const misses = REPORT.filter((row) => !row.ok).length;
  console.log(`\n${REPORT.length} prompts, ${misses} misses\n${rows.join("\n")}`);
});
