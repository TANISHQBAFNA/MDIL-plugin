# Multidimensional Intelligence Layer (MDIL): plugin (Claude Code and Cursor)

MDIL maps component-driven code into one shared knowledge base folder and reads it back. One package works in both Claude Code (`.claude-plugin/plugin.json`) and Cursor (`.cursor-plugin/plugin.json`); both use the same commands, skill and MCP server.

Public plugin.

## What is in it

- `commands/mdil-map.md`, `commands/mdil-unmap.md`, `commands/mdil-pin.md`, `commands/mdil-refresh.md`, `commands/mdil-status.md`
- `skills/mdil/SKILL.md`: how the knowledge base is laid out and how to read it
- `mcp.json`: the read-only MCP server (`engine/mcp.mjs`), tools `map`, `entry`, `links`, `lookup`, `status`
- `engine/`: the mapper and reader, plain Node ES modules with no dependencies (Node 22.18 or later; Node 24 recommended)

## The shared folder

`MDIL_HOME` if set; otherwise the path written in `~/.config/mdil/home`; otherwise `~/MDIL-knowledge`. Point every machine and every project at the same folder.

There are two separate folders. `~/MDIL-plugin/` holds the plugin package, the private marketplace and the guide files. `~/MDIL-knowledge/` holds only the knowledge base (`system/registry.json`, `system/approvals.json`, `system/entries.json`, `overview/index.md` and the entries). If an older `~/MDIL` knowledge base exists, `status` mentions it; the tool never moves it and does not use it unless you point it there.

## Folder layout

```
MDIL-knowledge/
  design-systems/<ds>/            one per design system (core-ds, product-library, ...): versions.md, recipes/, v<version>/{index,tokens,components/,patterns/}
  implementations/<kind>-<id>/    one per client, product or project: index.md, recipes/, screens/, folders/ (same shape everywhere)
  layers/ · overview/index.md · system/entries.json · system/registry.json · system/approvals.json · graph/
```

The design system folder holds the component knowledge and recipes; each implementation points back to it by `ds@version`. Works for any TypeScript design system: core-ds web components, React libraries and TypeScript custom-element libraries such as product-library (`/mdil-map <folder> --name product-library --version 1.0.0`). An older flat layout (`libraries/`, `clients/`, `products/`, `projects/`, `patterns/`, `recipes/`) is replaced on the next `/mdil-refresh`.

## Layers

The component library is the base layer. A product such as Trade is the layer above it: its screens, patterns and recipes are built from library components, and each one cites the core component entries it uses (layer, path, version). A project folder must not contain library code: `/mdil-map` refuses such a folder (exit code 4) and names the pieces to map one at a time, library first. `/mdil-unmap project <id>` takes a project out of the registry.

## Versions

Several versions of one library can be mapped side by side: map each version's folder. Component ids carry library and version (`core-ds/core-button@26.1.2`). Which version a read or project means is found in layer order: project pin (from its code, or asked and stored), client pin, product pin, core default. Reads take `client` (client) or `project`; every answer names the layer that decided. Changes between versions are facts on each component entry and in `design-systems/<ds>/versions.md`.

## Use

- `/mdil-map <folder>`: map a component library, a theme folder with token modes, or a project. When the code does not settle the product or client, the command asks.
- `/mdil-pin <layer> <id> <library>@<version>`: say which library version a client, product, project or the core default uses.
- `/mdil-unmap project|theme <id>`: take a project or theme out of the knowledge base (the code folder is not touched).
- `/mdil-refresh`: rebuild what changed. `/mdil-status`: what is mapped and whether it is current.
- Ask questions; the agent reads the knowledge base through the MCP tools. A component is read in its short summary form first; the full entry (every place it is used) is read only when asked for.

The CLI also runs on its own: `node engine/cli.mjs map <folder> | unmap project|theme <id> | pin <layer> <id> <library>@<version> | refresh | status | index | entry <name> [--full] | links <name> | lookup <words>` (reads take `--client <client>` and `--project <id>`). `find` remains a CLI alias for `lookup`.

`node engine/cli.mjs export [--client <id>] [--project <id>] [--home <dir>]` prints schema v1 JSON for one pinned library. Specify a project when several libraries are possible. The export includes scoped counts, token values, confirmed recipes, guidelines, version warnings and stale parts. Unknown defaults and allowed values are omitted from their maps.

Exports always use and report `walled` isolation, even for a `shared-read` registry. Unconditional client values override `:root`. If several client modes set the same token, the last matching definition wins (themes in registry order, then modes in source file and line order). Export does not infer light or dark mode. Check each token's `mode` and `source` to see which definition won.

## What it can read

| Adapter | Recognised by |
|---|---|
| `cem` | `custom-elements.json`, or `customElements` in `package.json` |
| `wc` | `src/` TypeScript with `observedAttributes` and `define('x-y', Class)` |
| `react` | `react` in `peerDependencies` |
| `css` | stylesheets with BEM classes (root, `--modifier`, `__element`), in any folder layout. A component has modifiers, elements or a file or folder of its own (layout helpers are left out); what a recipe is made of is read from its example HTML |
| `core-ds` | preset: generated specs beside `src/elements/items` |

Adapters live in `engine/adapters.mjs`; Vue or Angular is one more object there. Token sources (`TOKEN_READERS` in `engine/theme.mjs`): CSS custom properties and `*.tokens.json`.

A copy of a mapped library inside an app is recognised by its content, whatever the folder is called. It is skipped while it matches and read, with a warning, once it diverges.

`clientLabel` in `system/registry.json` (for example `"Bank"`) sets what generated pages call a client.
