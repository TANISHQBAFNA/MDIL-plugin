# MDIL 0.2.5: technical reference

Companion to [MDIL-GUIDE.md](MDIL-GUIDE.md). It lists every command, flag, tool and file field, checked against the shipped code of 0.2.5. Public plugin.

## 1. The package

| Item | Path inside the plugin | What it is |
|---|---|---|
| Claude Code manifest | `.claude-plugin/plugin.json` | Name `mdil`, version `0.2.5`, author `Tanishq Bafna`. |
| Cursor manifest | `.cursor-plugin/plugin.json` | Same plugin, Cursor format. Author `Tanishq Bafna`. |
| MCP server | `mcp.json` → `engine/mcp.mjs` | Read-only. Started with `node`. |
| Commands | `commands/mdil-map.md`, `commands/mdil-unmap.md`, `commands/mdil-pin.md`, `commands/mdil-refresh.md`, `commands/mdil-status.md` | Slash commands `/mdil-map`, `/mdil-unmap`, `/mdil-pin`, `/mdil-refresh`, `/mdil-status`. |
| Skill | `skills/mdil/SKILL.md` | How the knowledge base is laid out and how to read it. |
| Engine | `engine/*.mjs` and `engine/wiki/*.mjs` | Plain Node ES modules, no dependencies. Needs Node 22.18 or later. |
| Private marketplace | `.claude-plugin/marketplace.json` and `.cursor-plugin/marketplace.json` at the `~/MDIL-plugin` root, beside the plugin | The marketplace root is `~/MDIL-plugin`. Each plugin entry has `"source": "./mdil-plugin"`, so the marketplace points at the one plugin folder and keeps no copy of it. Claude Code rejects `..` in a source path, which is why the manifests are not in a subfolder. Marketplace name `mdil`. Owner `Tanishq Bafna`. |

## 2. Where the shared folder is

The shared folder is found in this order:

1. `--home <dir>` on the command line;
2. the environment variable `MDIL_HOME`;
3. the one-line path in `~/.config/mdil/home`;
4. `~/MDIL-knowledge`.

If an older knowledge base exists at `~/MDIL` or `~/MDIL/knowledge` (it has a `registry.json`), and it is not the folder in use, `status` prints a line saying an older knowledge base was found. The tool never moves it and does not use it by default.

## 3. Command line

```
node <plugin>/engine/cli.mjs <command> [arguments] [flags]
```

| Command | Usage |
|---|---|
| `map` | `map <folder> [--kind library\|project\|theme] [--product id] [--client id[,id]\|none] [--library <name> or <name>@<version>] [--name text] [--id id]` |
| `unmap` | `unmap project\|theme <id>`. Removes the entry from `registry.json`, rebuilds, and leaves the code folder alone. |
| `pin` | `pin project\|client\|product <id> <library>@<version>` · `pin core <library>@<version>` |
| `refresh` | `refresh [--check] [--force]` |
| `status` | `status` |
| `index` | `index [--client client] [--project id]` |
| `entry` | `entry <name> [--full] [--client client] [--project id]`. A component is answered in its short summary form unless `--full` is given. Put `--full` after the name. A name starting with `--` is a CSS token: `entry --brand-color` gives that one token's value in every mode, with its file and line. |
| `links` | `links <name> [--client client] [--project id]` |
| `lookup` (`find` alias) | `lookup <words> [--client client] [--project id]` |
| `export` | `export [--client client] [--project id] [--home dir]` (schema v1 JSON) |

All commands also take `--home <dir>`.

### Flags

| Flag | Used by | Meaning |
|---|---|---|
| `--kind` | `map` | Say what the folder is when detection cannot tell. |
| `--product` | `map` | Product id of a project. A new id is added to the registry. |
| `--client` | `map` | Client id of a project, or `none`. For a theme folder, a comma-separated list of the clients whose token modes are in it. |
| `--library` | `map` | Library to use. A bare name (`core-ds`) leaves the version to the client, product and core layers. `<name>@<version>` is a project pin. |
| `--name`, `--id` | `map` | Display name and id of the recorded entry. |
| `--check` | `refresh` | Only report what is out of date. |
| `--force` | `refresh` | Rebuild every part. |
| `--client`, `--project` | `index`, `entry`, `links`, `lookup`, `find`, `export` | Read as a client, as a project, or both. |
| `--full` | `entry` | The full component entry instead of the summary. |
| `--home` | all | Shared folder. |

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Done. |
| 1 | Error (message starts with `mdil:`), or `refresh --check` found something out of date. |
| 2 | Unknown command; the usage line is printed. |
| 3 | `map` asks questions. Nothing was recorded. The output lists each question with the flag that answers it. |
| 4 | `map` refused: the folder holds code that belongs to another layer (see [Layers and overlap](#layers-and-overlap)), or the map found no components, no use of the library, or no token modes. Nothing was recorded. The output starts with `NOT MAPPED` and lists what to map instead. |

### Refresh

`refresh` compares every source file with the hashes recorded at the last build, and rebuilds only the parts whose sources changed (a library version, a theme, a project, the layer structure), then the entries. A newer version of a library is compared with the older ones, so a change in an older version also rebuilds the newer one. Parts of entries no longer in the registry are removed.

## 4. Pinning

One rule, in layer order: **project → client → product → core default**. Every answer names the layer that decided.

| Layer | Where the pin is stored | Set by |
|---|---|---|
| Project | `projects[].library` = `<name>@<version>`; `projects[].pinBy` says where it came from | The project's code, or `--library <name>@<version>` when mapping, or `pin project` |
| Client | `clients.<client>.pins.<library>` | `pin client` |
| Product | `products.<product>.pins.<library>` | `pin product` |
| Core default | `defaults.<library>` | `pin core` |

The project pin is looked for in the project's code, in this order: `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `package.json` (a dependency range, or `file:` pointing at a folder), an import path or URL that names the version (`core-ds@26.1.2/...`), a copied library folder inside the project, and a `REFERENCE.md` header that states a version. A range such as `^26.0.0` is matched against the mapped versions, newest first.

A read as a client, with no project named, takes the product pin from the products that client has projects in. If those products come out on different versions, no version is picked: name the project.

If no layer decides and only one version is mapped, that version is the core default. If no layer decides and several are mapped, mapping asks and reading lists the versions.

If a second version of a library is mapped and no core default is set, the version already mapped is written as the core default, so nothing already mapped changes meaning.

## 5. MCP tools (read-only)

The server is named `mdil`. Keep it and the tool names short: Cursor drops a tool when the combined name runs past 60 characters.

| Tool | Arguments | Returns |
|---|---|---|
| `map` | `client?`, `project?` | The top map. |
| `entry` | `name` (required), `summary?` (boolean, default `true`), `client?`, `project?` | One entry by id, title or path. A component comes back as its short summary unless `summary` is `false`. A CSS token name (`--brand-color`) returns only that token. |
| `links` | `name` (required), `client?`, `project?` | What an entry links to and what links to it. |
| `lookup` | `query` (required), `client?`, `project?` | Entries whose id or title contain all the words, A–Z. |
| `status` | none | Folder, registry contents, freshness, and the CLI path. |

- `client` is a client id, for example `Bank A`. `project` is a project id, for example `trade`.
- The server has no tool that writes. Mapping, pinning and refreshing go through the CLI.
- The server keeps one reader until `system/registry.json`, `system/approvals.json`, or the rebuilt views change on disk, so answers follow the latest map.

### Summary form of a component

By default a component entry is answered as its summary: the heading and source line, the type line (tag, family, library, version), `## Properties` (type, default, allowed values), `## Tokens`, `## Usage notes in the design-system catalog`, `## Code`, and a closing line that gives the usage count (for example "74 coded uses on 11 screens, in 2 projects; 265 places are hand-built markup that matches core-button") and names the sections left out. The sections left out are: Versions, Changes between versions, Structure, Events, Where it is used, Patterns it appears in, Confirmed recipes it is part of, and Used in the same region as. `summary` `false` (or `--full`) returns the whole entry. Reference-style links are written out in full in the summary. Only component entries have a summary; every other entry is returned whole. The "Other versions" facts after a component read are kept in both forms.

### Naming an entry

| Name you give | Result |
|---|---|
| `core-ds/core-button@26.1.2` | That version of that component, always. |
| `core-button` with `client` or `project` | The version the client or project pins; the header names the deciding layer. |
| `core-button` with no scope, one version mapped | That one version. |
| `core-button` with no scope, several versions | A list of the versions. No guess. |
| `versions:core-ds` | The versions page of that library. |
| `client:bank-a`, `product:trade`, `screen:trade/import-lc/list`, `recipe:<name>` | That entry. |

A component read ends with a separate block, "Other versions of ..., and what the later versions do to it. Facts only; not part of the answer above."

## 6. Files in the shared folder

| Path | Contents |
|---|---|
| `system/registry.json` | The only setup: what is mapped, pins, isolation. |
| `system/approvals.json` | Confirmed recipes. The one hand-kept file. |
| `system/entries.json` | Every entry: id, kind, title, path, layer, links; components also carry `lib`, `tag`, `ver`, `keys`. |
| `overview/index.md` | The top map. |
| `layers/` | `order.md`, `components.md`, `usage.md`, `patterns.md`, `rules.md`, `gaps.md`. |
| `design-systems/<ds>/v<version>/` | `index.md`, `tokens.md`, `components/<component>.md`. |
| `design-systems/<ds>/versions.md` | Versions of that library, changes between them, which layer pins which version. |
| `implementations/product-<id>/` | Product entry, recipes, and `projects/<project>/` with `screens/` and `folders/`. |
| `implementations/client-<id>/` | Client entry and that client's recipes. |
| `design-systems/<ds>/v<version>/patterns/` | Recurring combinations seen in mapped projects. |
| `graph/parts/*.jsonl` and `*.sources.json` | The graph underneath, and the source hashes used for freshness. |
| `system/.lock.db` | Empty file that write commands lock, so they run one at a time on a machine. |

## Layers and overlap

The component library is the base layer; a project sits on it. A project's folder must not contain library code (the library's folder, or its design-system code folder) or another project's folder.

- `map` checks this before recording a project. Library code can be registered already or found in the files (a `playground/specs.json` library, or a `package.json` with a React peer dependency, in a sub-folder), or files that define a mapped web-component library's tags (copies under `_shared/…ds/`, `core-ds/`, tests and generated files are ignored). If the folder contains any, the map is refused with exit code 4, nothing is recorded, and the output lists what is in the folder and which pieces to map one at a time.
- `registry.json` is checked the same way on `refresh` (a rebuild stops with `not refreshed: ...`) and on `status` (a `Layer overlap:` line). The same folder registered twice is an overlap, except for two projects of different clients. Folders are compared by their real location, so a symlink or another letter case is the same folder.
- Screen, pattern and recipe entries have `## Core components used`. Each line is `[component](link) · core layer · <path of the component's code> · <library@version> · version <component version>`.

## 7. `system/registry.json`

| Field | Type | Meaning |
|---|---|---|
| `mdil` | `1` | Format marker. |
| `isolation` | `"walled"` (default) or `"shared-read"` | Client separation. |
| `libraries` | object, key `<name>@<version>` | Each mapped library version: `adapter` (`core-ds`, `react`, or `wc`), `root`, `name`, `version`, and for core-ds `specs`, `items`, `catalog`, `dsRoot`, `reference`, `package`; for React and web components `srcDir`, `package`. Roots under the home folder are stored as `~/…`. |
| `defaults` | object, key library name | Core default version per library name. |
| `products` | object, key product id | `name`, optional `pins` (library name → version). |
| `clients` | object, key client id | `name`, optional `products`, optional `pins`. |
| `themes` | list | `id`, `adapter` `css-tokens`, `root`, `library` (a library key). |
| `projects` | list | `id`, `name`, `root`, `library` (`<name>` or `<name>@<version>`), `adapter`, `product`, `client` (or `null`), optional `pinBy`, `folders`, `skip`, `helpers`. |

Example with two versions:

```json
{
  "mdil": 1,
  "isolation": "walled",
  "defaults": { "core-ds": "26.1.2" },
  "products": { "trade": { "name": "Trade", "pins": { "core-ds": "26.1.2" } } },
  "clients": {
    "Bank A": { "name": "Bank A", "pins": { "core-ds": "26.1.2" } },
    "Bank B": { "name": "Bank B", "pins": { "core-ds": "27.1.2" } }
  }
}
```

Isolation is changed by editing this file and running `refresh`. There is no command for it.

## 8. `system/approvals.json`

```json
{
  "proposals": {
    "proposal:trade/core-badge+core-button": { "status": "confirmed", "name": "status badge with actions", "recipeId": "status-badge-actions", "decidedBy": "Tanishk, Dec 10 2026" }
  }
}
```

Only proposals with status `confirmed` become recipe entries, and only when the mapped code has that combination. `status` and `refresh` name any other approval (except `rejected` ones) as having no recipe. A read as a client or project matches approvals only in the code it can see, and leaves out recipes of another client's layer. A second recipe with the same `recipeId` is recorded as `recipe:<id>-2`. `status` may be `approved`, `confirmed` or `rejected`; a `name`, `decidedBy`, `note` and `layer` (for example `client:bank-a`) are optional. Changing this file makes the entries out of date; `refresh` lays it over the graph.

## Themes

A theme is a folder of `.css` files. These selectors are read as modes: `:root`, `[data-name="value"]` (alone, combined, or on `:root`, `html` or `body`), `.dark`, `.light`, `.theme-name`, and any class on `:root`, `html` or `body`. A mode value that is, or contains, a client id or name (`alpha-dark`) belongs to that client.

Other selectors and at-rules that set custom properties (`.card`, `@theme`, nested `&` rules), and `.scss`, `.less` or `.json` files in the folder, are not read. `map` lists them after `NOT READ`, and the tokens page lists them under "Not read" (a client's read says only that some exist). The tokens page shows every core value.

A theme is recorded under a full `<library>@<version>`. If `--library` gives a bare name with several versions mapped, `map` asks which.

One folder can serve several versions of a library: map it once for each. A theme folder inside a library folder that has moved on to another version is kept as last built for the old one, and `map` refuses to read it again for that version.

## React libraries

A library is a `package.json` with a React peer dependency. Components may be exported where they are declared, in an `export { … }` list, as `export default Name`, or through a barrel that renames them; function, `forwardRef`, `memo`, class and generic components are read. Props come from object types declared in the same file, `VariantProps<typeof v>` of a `cva` in the same file, and `&` or `extends` of those.

A plain element in a project counts as a hand-built component only when its class is plainly that component's own: named after it and namespaced (`r-btn`) or BEM (`btn--ghost`). Utility classes, and bare `btn` or `card`, identify nothing.

Where-used and pattern counts treat a file that is byte-identical in two projects as one piece of code.

A pin says what a project should use. If its code loads another copy by a relative path (a folder outside the project whose package.json names the library), answers that name the version add a warning. Version pages compare settings, values, defaults, events, slots and tokens, not behaviour, and list the "Breaking" entries of the library's CHANGELOG.md.

Not read, so left out: types or `cva` objects imported from another file, `Omit`/`Pick`/`Partial` and union props types, props not destructured, wrappers such as `styled.*` and `observer()`, and in projects: default and `* as` imports, JSX in `.js`, and classes built with `cn()`, `clsx()` or CSS modules.

## 9. Versions: IDs and clashes

- A library key is `<name>@<version>`; the name may itself contain `@`, so it is split at the last one.
- A component's graph id is `tag:<library>/<tag>@<version>`; its entry id is `component:<library>/<tag>@<version>`.
- A component has the version its own code declares (in the design-system catalog), else its library's version.
- The same component version with identical content in two library versions is one node, carried by both. If the content differs and the component version was not bumped, the newer library version's node gets `+<library version>` added to its id, for example `core-ds/core-tag@1.3+1.0.1`. Components made of it are treated the same way. Nothing older changes.
- Change facts are read from the library parts: settings added, removed or renamed; defaults, values and types; events, slots and tokens. Setting renames are matched by identical options and kind, or identical usage text. Component renames are matched by identical settings, when unique.

## 10. Scope of a read

A read with `client` or `project` is narrowed to what that client or project reads: core, every product, its own client layer and its projects (and projects of no client). With `isolation: "walled"`, another client's overrides, recipes, projects and usage counts are left out. A project that is no longer in the registry is left out of every scoped read. A read with no scope is the all-clients view. If a project and a client are given that do not belong together, the read reports it.

## 11. Freshness notes

- The engine's own code counts as a source: an engine update makes every part stale, and the next `refresh` rebuilds it.
- `views` are the entries. They are rebuilt after the parts.
- Paths under the home folder are written as `~/…` in graph parts, source manifests and entries, so two Macs with the same code agree.
- The quick freshness stamp (file times and sizes) is a cache in the system temp folder, not part of the shared folder.
- A part whose source folder is not on this machine is kept as last built, never rebuilt; `status` and `refresh` list it as `Not on this machine`. After an engine update, refresh first on the machine that has all the source folders.
- If a `map` or `pin` fails to build, the previous `registry.json` is put back. `unmap` is never undone, so it can always remove a broken entry.
- `map`, `pin`, `unmap` and `refresh` run one at a time per folder, and replace files whole. This does not coordinate two machines writing a synced folder.
- A write into a folder that has other content and no `system/registry.json` is refused.
- When an answer is stale, it ends with "Out of date: ... changed since the last map. Run /mdil-refresh for current answers." A client's read does not name another client's projects there.
