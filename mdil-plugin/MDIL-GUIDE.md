# MDIL 0.2.5: user guide

MDIL, is a shared knowledge base about core components, built from the code. You and your AI assistants read it when you build screens. This guide shows how to install it, load it, and use it. For flags, parameters and file formats, see [MDIL-REFERENCE.md](MDIL-REFERENCE.md).

**Public plugin.**

## Contents

- [Two folders: MDIL-plugin (the tool) and MDIL-knowledge (what it learned)](#two-folders-mdil-plugin-the-tool-and-mdil-knowledge-what-it-learned)
1. [What MDIL is](#1-what-mdil-is)
2. [Install](#2-install)
3. [First run](#3-first-run)
4. [The shared knowledge base: `~/MDIL-knowledge`](#4-the-shared-knowledge-base-mdil-knowledge)
5. [Layers](#5-layers)
6. [Versions](#6-versions)
7. [Using it day to day](#7-using-it-day-to-day)
8. [When code changes](#8-when-code-changes)
9. [Adding a new project, client or core version](#9-adding-a-new-project-client-or-core-version)
10. [Troubleshooting](#10-troubleshooting)
11. [What's not in it yet](#11-whats-not-in-it-yet)

---

## Two folders: MDIL-plugin (the tool) and MDIL-knowledge (what it learned)

> **In one line: `~/MDIL-plugin` is the scanner, and `~/MDIL-knowledge` is the filing cabinet.** The plugin is the tool. It goes into Claude Code or Cursor. When you map or refresh, Claude Code or Cursor runs the tool, the tool reads the core code, and it writes what it learned into `~/MDIL-knowledge`. The AI then reads from there. The two folders are separate, so a plugin update never overwrites the knowledge.

```mermaid
flowchart LR
    C["core code<br/>(read only)"]
    subgraph HOST["Claude Code or Cursor"]
        P(["~/MDIL-plugin<br/>the scanner: the tool"])
    end
    K[("~/MDIL-knowledge<br/>the filing cabinet:<br/>what it learned")]
    A["Your questions"]
    C -->|"reads"| P
    P -->|"map or refresh:<br/>writes knowledge"| K
    K -->|"reads entries"| P
    A --> P
    style HOST fill:#f7f7f7,stroke:#999999,color:#222222
```

| | `~/MDIL-plugin` | `~/MDIL-knowledge` |
|---|---|---|
| What it is | The tool, like an installed app. | The shared knowledge base: what the tool learned from the code. |
| What is inside | The plugin package (`mdil-plugin/`), the private marketplace (the `marketplace.json` files in `.claude-plugin/` and `.cursor-plugin/`), the visual quick guide (`MDIL-guide.html`). The written guides live in `mdil-plugin/MDIL-GUIDE.md` and `mdil-plugin/MDIL-REFERENCE.md`. | Only the knowledge base: `system/registry.json`, `system/approvals.json`, `overview/index.md`, and the entries for components, tokens, products, clients, projects, patterns and recipes. No plugin and no code. |
| Changes when | You install an update. | You map, pin or refresh. |
| Read by the AI? | The AI uses it as a tool. | Yes. This is where the answers come from. |

**If one of them is deleted:**

- **`~/MDIL-plugin` deleted.** The tool is gone, so nothing can map, refresh, or answer through the MDIL connection. `~/MDIL-knowledge` is untouched and still readable as plain files. To get the tool back, install it again from a copy of the plugin (see [Install](#2-install)).
- **`~/MDIL-knowledge` deleted.** The knowledge base is gone and the AI has nothing to read. The tool is untouched. Run `/mdil-map` again on the core-ds library, the tokens and the projects to rebuild it from the code. The one thing that does not come back on its own is `approvals.json`, the confirmed recipes; keep a separate backup of that file..

An older install may still have a knowledge base in a folder called `~/MDIL`. MDIL does not use it and does not move it. `/mdil-status` mentions it if it finds one.


## 1. What MDIL is

MDIL reads the core component code (the `core-ds` library, the core theme with its design tokens, and product prototypes such as Trade) and writes a linked set of readable entries about it. The entries cover:

- each component: its settings, allowed values, defaults, structure, tokens and code;
- where each component is used, screen by screen;
- the recipes and recurring patterns found in the projects;
- each product, client and project, and the layer it belongs to;
- for libraries with several versions: the versions side by side, and what changed between them.

**It describes; it does not prescribe.** An entry says what the code contains. It never says which option to choose, and it has no scores or rankings. Lists are A–Z or in file order.

**It is for AI agents.** Claude Code and Cursor look things up in MDIL through a read-only connection, so they answer with the real core components and the real settings, not with guesses.

```mermaid
flowchart LR
    subgraph SRC["Code, read only"]
        L["core-ds library"]
        T["core theme and tokens"]
        P["Product projects, e.g. Trade"]
    end
    M(["/mdil-map<br/>reads the code"])
    K[("~/MDIL-knowledge")]
    R(["Read-only tools<br/>entry, lookup"])
    A1["Claude Code"]
    A2["Cursor"]
    L --> M
    T --> M
    P --> M
    M --> K
    K --> R
    R --> A1
    R --> A2
    style SRC fill:#f7f7f7,stroke:#999999,color:#222222
```

---

## 2. Install

**You need Node.js 22.18 or later** (Node 24 is recommended). Check with `node -v` in a terminal. If it prints an older version, see [Troubleshooting](#10-troubleshooting).

The plugin is one package that works in both Claude Code and Cursor. On your Mac it is kept in `~/MDIL-plugin/`:

- `~/MDIL-plugin/mdil-plugin/`: the plugin;
- `~/MDIL-plugin/.claude-plugin/marketplace.json` and `~/MDIL-plugin/.cursor-plugin/marketplace.json`: the private marketplace for Claude Code. They point at `./mdil-plugin`, so there is only one copy of the plugin;

### Claude Code

Run these in a terminal:

```
claude plugin marketplace add ~/MDIL-plugin
claude plugin install mdil@mdil
```

Then restart Claude Code. To move to a newer version later:

```
claude plugin marketplace update mdil
claude plugin update mdil@mdil
```

### Cursor

Copy the plugin folder into Cursor's local plugins folder:

```
mkdir -p ~/.cursor/plugins/local/mdil
cp -R ~/MDIL-plugin/mdil-plugin/. ~/.cursor/plugins/local/mdil/
```

Then reload Cursor (Command Palette → "Developer: Reload Window"). To update, run the same two commands and reload. Keep the `/.` at the end of the source path: it copies the folder's contents, so a second copy does not land inside the first.

### The shared folder on this machine

Every MDIL command and every AI reads the same folder, `~/MDIL-knowledge`. On a machine where that folder has another name or place, write its path (one line) into `~/.config/mdil/home`.

---

## 3. First run

Map the folders in this order: the library first, then the theme, then the project.

**Step 1: the component library**

```
/mdil-map ~/Desktop/design-system-code/core-ds
```

MDIL sees a core-ds library, records it with the version in its `package.json` (for the real code: `core-ds@1.0.0`), and builds the library entries.

**Step 2: the tokens (theme)**

```
/mdil-map ~/Desktop/design-system-code/core DS v1.3/tokens --client bank-a,bank-b
```

`--client bank-a,bank-b` names the clients whose theme modes are in this folder. Each of those values, and any value that contains one (`bank-a-dark`), becomes that client's own layer; the other modes are core. Anything in the folder that may hold tokens but is not read is listed after `NOT READ`.

**Step 3: a product folder**

```
/mdil-map ~/Desktop/design-system-code/Trade
```

MDIL may ask questions. It lists them under `QUESTIONS` and records nothing yet. The AI that runs the command asks you these questions, then runs the same command again with your answers as flags.

| Question | What it means | How to answer |
|---|---|---|
| "What is this folder?" | MDIL could not tell whether it is a library, a theme or a project, because the code shows no use of a mapped library. | `--kind library`, `--kind theme` or `--kind project`. |
| "Which product is this project part of?" | Which product the screens belong to. | `--product trade` (a new name adds a new product). |
| "Which client is this project delivered for?" | Which client's layer applies. | `--client bank-a`, or `--client none` if it is not for one client. |
| "Which library does this project build on?" | Only asked when the code uses more than one mapped library. | `--library core-ds`. |
| "Which version does this project use?" | Only asked when several versions of the library are mapped and nothing (project code, client, product or core default) says which one. | `--library core-ds@1.0.0`. |

In addition, for a theme folder, `--client bank-a,bank-b` names the clients whose theme modes are in it (Step 2).

For Trade you answer the product and the client:

```
/mdil-map ~/Desktop/design-system-code/Trade --product trade --client none
```

When MDIL is done it prints what it recorded and how long each part took.

> **Do not map the whole `design-system-code` folder as one project.** `core-ds` and `core DS v1.3` are the base layer, and `Trade` is the product on top of them. Map each one as shown above. If you map the whole folder by mistake, MDIL stops with `NOT MAPPED` and says what to map instead.

**Step 4: check**

```
/mdil-status
```

It shows the shared folder, the libraries and their versions, the themes, products, clients and projects, how many entries exist, and whether everything is up to date. It also shows the command line path that the map and refresh commands use.

---

## 4. The shared knowledge base: `~/MDIL-knowledge`

```mermaid
flowchart TD
    H["~/MDIL-knowledge"]
    H --> I["overview/index.md<br/>the top map"]
    H --> REG["system/registry.json<br/>what was mapped,<br/>pins, isolation"]
    H --> AP["system/approvals.json<br/>confirmed recipes,<br/>kept by hand"]
    H --> PB["implementations/<br/>product and client entries"]
    H --> PJ["implementations/product-*/projects/<br/>project, folder<br/>and screen entries"]
    H --> PR["design-systems/*/patterns<br/>and layer recipes"]
    H --> LY["layers/<br/>layer order, components,<br/>usage, patterns, rules, gaps"]
    H --> GR["graph/<br/>the data underneath,<br/>not for reading"]
    H --> LIB["design-systems/"]
    LIB --> LV["core-ds/v1.0.0/<br/>one folder per library version:<br/>index.md, tokens.md,<br/>components/"]
    LIB --> VV["core-ds/versions.md<br/>versions and the<br/>changes between them"]
```

Everything except `system/registry.json` and `system/approvals.json` is generated. You can open any entry as a normal Markdown file. Deleting the generated folders is safe: `/mdil-refresh` builds them again.

---

## 5. Layers

Knowledge sits in four layers. The most specific one wins.

```mermaid
flowchart LR
    C["1. Core<br/>a component library at one version<br/>components, settings, tokens"]
    PR["2. Product<br/>e.g. Trade<br/>its projects, recipes, patterns"]
    B["3. Client<br/>one client, e.g. Bank A<br/>its theme and tokens, its own recipes"]
    P["4. Project<br/>one delivery<br/>its own code"]
    C -->|"more specific"| PR
    PR -->|"more specific"| B
    B -->|"more specific"| P
```

Every entry starts with a `Source:` line that names its layer, the file it came from, and the version.

### core code is the base, Trade is built on it

There is no Trade screen without core components. So the core component library (`core-ds`, with the core DS v1.3 code beside it) is the **first layer of knowledge**, and Trade is the layer above it. Trade's screens, patterns and recipes are all rooted in core components: each of them names the core component entries it uses, with the layer, the path and the version. Trade never re-describes a component; the component is described once, in the base layer.

```mermaid
flowchart LR
    subgraph PRODUCT["Product layer: Trade"]
        S["Screens"]
        PA["Patterns"]
        R["Recipes"]
    end
    subgraph BASE["Base layer: core components<br/>core-ds, with core DS v1.3"]
        K["One entry per component<br/>properties, tokens, rules, code"]
    end
    S -->|"uses: layer, path, version"| K
    PA -->|"uses: layer, path, version"| K
    R -->|"uses: layer, path, version"| K
    style PRODUCT fill:#f7f7f7,stroke:#999999,color:#222222
    style BASE fill:#f7f7f7,stroke:#999999,color:#222222
```

Every Trade screen, pattern and recipe entry has a section called "Core components used". This is one line from a real screen entry:

```
- [core-button](../../../design-systems/core-ds/v1.0.0/components/core-button.md) · core layer · …/core DS v1.3/ingredients/button/button.js · core-ds@1.0.0 · version 1.3
```

The link goes to the one core-button entry in the base layer. Usage counts follow from this: "74 coded uses on 11 screens" on the core-button entry counts each place in the mapped projects once.

**Why the library and the product are mapped one at a time.** If the whole `design-system-code` folder were mapped as one project, the components' own code would be read as if Trade used them, and every count would double. MDIL refuses to do that. If you point `/mdil-map` at a folder that holds a library together with a product, it records nothing, says `NOT MAPPED`, and lists the pieces to map one at a time: the library first, then its tokens, then each product folder.

### Client isolation

One setting in `registry.json`, `"isolation"`, controls how much one client can see of another. There is no command for it; you change it by editing that line, then run `/mdil-refresh`.

| Setting | What a client's read contains |
|---|---|
| `walled` (the default) | Core, its product, its own client, and itself. Another client's overrides, recipes and projects are not part of what it reads. |
| `shared-read` | The same, plus patterns seen in other clients' projects. Other clients' overrides (tokens, recipes, content rules) are still left out. |

---

## 6. Versions

A library can be mapped at several versions side by side. Each component then has one entry per version, with an ID written `library/component@version`, for example `core-ds/core-button@26.1.2`. A component's version is the one its own code declares; if it declares none, it takes the library's version. (The real core-ds on your Mac declares library version 1.0.0, and its components declare 1.3, so its button is `core-ds/core-button@1.3`. The 26.1.2 and 27.1.2 below are example versions used to test this.)

### Which version a question means

MDIL looks in this order and stops at the first answer it finds. Every answer says which layer decided.

```mermaid
flowchart LR
    Q["A question about core-button"] --> P1["1. Project pin<br/>from the project's own code"]
    P1 -->|"no pin there"| P2["2. Client pin<br/>Bank A: 26.1.2<br/>Bank B: 27.1.2"]
    P2 -->|"no pin there"| P3["3. Product pin<br/>e.g. Trade"]
    P3 -->|"no pin there"| P4["4. Core default<br/>the fallback"]
    P1 -->|"pin found"| A
    P2 -->|"pin found"| A
    P3 -->|"pin found"| A
    P4 --> A
    A["Answer: one version,<br/>with the layer that decided it"]
```

The **project pin** comes from the project's own code: its `package.json`, a lockfile, an import path, a copied `core-ds` folder, or a `REFERENCE.md` that states a version. If the code names a version that is not mapped, MDIL asks.

### Pinning with `/mdil-pin`

The version you pin must already be mapped.

```
/mdil-pin client bank-a core-ds@26.1.2
/mdil-pin client bank-b core-ds@27.1.2
/mdil-pin product trade core-ds@26.1.2
/mdil-pin core core-ds@26.1.2
/mdil-pin project bank-a-trade core-ds@26.1.2
```

### Example: Bank A 26.1.2, Bank B 27.1.2

The same question, "core-button", read as each client. Only the first lines differ in what version they show; the rest of each entry describes that version.

| Read as Bank A (`client` `Bank A`) | Read as Bank B (`client` `Bank B`) |
|---|---|
| `Read as: client Bank A · core-ds@26.1.2 · decided by the client layer (client pin: Bank A uses core-ds 26.1.2)`<br/><br/>`# core-ds/core-button@26.1.2` | `Read as: client Bank B · core-ds@27.1.2 · decided by the client layer (client pin: Bank B uses core-ds 27.1.2)`<br/><br/>`# core-ds/core-button@27.1.2` |
| `type` default: `"primary"`. No `link` value. `show-right-icon` is there. | `type` default: `"secondary"`. A `link` value is there. `show-right-icon` is gone. |

Without a client or project, a bare `core-button` that exists in two versions is not guessed. MDIL lists the versions to choose from. A full ID such as `core-ds/core-button@27.1.2` always means that version.

### "Changes between versions"

Each component entry has this section. It states the differences from the version before it. It is facts only.

```markdown
## Changes between versions

From core-ds@26.1.2 to core-ds@27.1.2:
- setting show-right-icon removed
- setting type: default "primary" → "secondary"
- setting type: value added link
- setting type: type 'primary' | ... | 'positive' → 'primary' | ... | 'positive' | 'link'
```

The library-level page `design-systems/core-ds/versions.md` (ID `versions:core-ds`) lists every version and the changes between each pair, including components added, removed or renamed, and shows which layer pins which version. A component read also ends with a separate list of the other versions. It is labelled "not part of the answer above".

---

## 7. Using it day to day

You do not run the reading tools yourself. You ask in Claude Code or Cursor, and the AI reads MDIL.

The AI reads a component's **short summary** first: its tag, its properties with defaults and allowed values, its usage rules, the tokens it reads, the code snippet, and one line saying how widely it is used. It loads the long lists (every place it is used, versions and changes between versions, structure, patterns, recipes) only when it needs them. You do not have to ask for this.

| You ask | What the AI reads |
|---|---|
| "What does the core-button look like and what settings does it have?" | The core-button entry. |
| "Show me the Bank A version of the core-button." | The core-button entry with `client` `Bank A`. |
| "Which version of core-ds does Bank B use?" | `versions:core-ds`, or the Bank B client entry. |
| "Where is the core-modal used in Trade?" | The core-modal entry, "Where it is used". |
| "What changed between core-ds 26.1.2 and 27.1.2?" | `versions:core-ds`. |
| "What is on the Trade import-lc list screen?" | The screen entry, for example `screen:trade/import-lc/list`. |
| "Which client themes change button tokens?" | The button entry, "Tokens", and the client entries. |
| "What confirmed recipes are there?" | The top map, then the recipe entries. |

### Example entry excerpt (real core-ds, 1.3)

```markdown
# core-ds/core-button@1.3

Source: core layer · .../core DS v1.3/ingredients/button/button.js · core-ds@1.0.0

ingredient · Button · Buttons & actions · library core-ds@1.0.0 · version 1.3 (declared for this component)

Any clickable action. Pick the type by emphasis.

## Properties

| property | type | default | allowed values | ... |
|---|---|---|---|---|
| size | 'large' \| 'default' \| 'small' | "default" | large: 48 high. ...; default: 40 high. ...; small: 32 high ... | |
| type | 'primary' \| 'secondary' \| 'tertiary' \| 'ghost' \| 'negative' \| 'positive' | "primary" | primary: The one main action of a view or bar; ... | |

## Code (core-ds@1.0.0)

    <core-button
      type="primary"
      size="default"
      ...
    >Button</core-button>

## Where it is used

74 coded uses on 11 screens, in 2 projects; 265 places are hand-built markup that matches core-button.
```

The parts of a component entry, in order: versions; changes between versions; properties; events; structure (made of, slots, part of); tokens; usage notes from the design-system catalog; code; where it is used (grouped by library version, then by project); patterns; confirmed recipes; components used in the same region.

---

## 8. When code changes

MDIL does not watch files. It checks them when it is asked.

```mermaid
flowchart TD
    C["Code changed"] --> S{"/mdil-status<br/>or refresh --check"}
    S -->|"says Up to date"| OK["Nothing to do"]
    S -->|"says Out of date"| F(["/mdil-refresh"])
    F --> R["Rebuilds only the parts<br/>whose code changed"]
    R --> D["Entries up to date"]
```

- `/mdil-refresh --check` only reports what changed.
- `/mdil-refresh` rebuilds the parts that changed, then the entries.
- `/mdil-refresh --force` rebuilds everything.
- A read that ends with "Out of date: ... changed since the last map" means the same thing: run `/mdil-refresh`.

---

## 9. Adding a new project, client or core version

**A new project**

1. `/mdil-map <project folder>`.
2. Answer the questions (product, client) with `--product` and `--client`. The same folder delivered to a second client is a second project: give it its own `--id`.
3. `/mdil-status` to confirm it is listed and up to date.

**Taking a project out**

`/mdil-unmap project <id>` removes a project from the knowledge base. Its entries disappear at the rebuild that follows. The code folder is not touched. The same works for a theme: `/mdil-unmap theme <id>`. Use it, for example, when `/mdil-status` shows `Layer overlap`, which means a project was mapped on top of its library.

**A new client**

1. If the client has its own theme modes, map the tokens folder with `--client <client>`, or map it again with the new client added: `--client bank-a,bank-b,<new client>`.
2. Map the client's projects with `--client <client>`.
3. If the client uses a particular library version, pin it: `/mdil-pin client <client> core-ds@<version>`.

**A new core version**

1. `/mdil-map <folder of the new version's library>`. It is recorded next to the old version; the old one is not changed.
2. Pin it where it applies: `/mdil-pin client bank-b core-ds@<new version>`, and so on.
3. Map or re-pin the projects that use it.
4. Read `versions:core-ds` to see what changed between the versions.

```mermaid
flowchart LR
    N["New core version folder"] --> M(["/mdil-map"])
    M --> S["Recorded side by side<br/>with the old version"]
    S --> P(["/mdil-pin<br/>client, product, project or core"])
    P --> U["Reads as that client or project<br/>return the pinned version"]
```

---

## 10. Troubleshooting

| Problem | What to check |
|---|---|
| **The plugin isn't showing.** | In Claude Code: `claude plugin list` should show `mdil@mdil` enabled. If not, run the two install commands in [Install](#2-install) and restart. In Cursor: check that `~/.cursor/plugins/local/mdil` exists and reload the window. |
| **Old Node.** | `node -v` must be 22.18 or later. Update Node, then try again. |
| **The MCP server isn't connected.** | Run `claude mcp list` and look for the mdil line saying "Connected". Restart the app after an install or update. The reading tools need the shared folder, so run `/mdil-status` to see where it is and whether it has entries. |
| **`is not an MDIL folder and is not empty`.** | `--home`, `MDIL_HOME` or `~/.config/mdil/home` points at a folder with other content. Nothing was written. Point it at an empty folder or at your knowledge base. |
| **A stale warning.** | The answer ends with "Out of date: ... changed since the last map". Run `/mdil-refresh`. Code was edited, moved or added since the last map. |
| **Status says "Older knowledge base found".** | An older knowledge base is still in a folder called `~/MDIL` (or `~/MDIL/knowledge`). MDIL does not use it and does not move it. If you want it, move its contents into `~/MDIL-knowledge` by hand, or write its path into `~/.config/mdil/home`. |
| **Map says `No components found`, `No use of … found` or `No token modes found`.** | The code is in a form MDIL does not read yet; the message says what it looks for. Nothing was recorded. |
| **Status says `Approvals with no recipe`.** | An approval in `system/approvals.json` matches nothing in the mapped code, so no recipe was made. Check its id and `matches`, or remove it if the screens changed. |
| **Map says `NOT MAPPED` about another layer.** | The folder holds code that belongs to another layer, such as a library and a product together. Nothing was recorded. Map the pieces it lists, library first, then tokens, then each product folder. |
| **Status says `Layer overlap`.** | A project in the registry contains library code or another project, so uses would be counted twice, and refresh will not build it. Run `/mdil-unmap project <id>` for the project that sits on top, then map the library and the product folders separately. |
| **Two versions listed.** | A bare component name exists in more than one version, and no client or project was given. Say which client or project you mean ("as Bank A"), or use the full ID (`core-ds/core-button@26.1.2`). To make one version the fallback for everyone, pin the core default: `/mdil-pin core core-ds@<version>`. |
| **Mapping stops with `QUESTIONS`.** | Answer each question with the flag shown, then run the same `/mdil-map` again with the answers. See the table in [First run](#3-first-run). |

---

## 11. What's not in it yet

- **Pins are per library, not per component.** You cannot pin one component to a version different from its library.
- **Bare names across versions.** Without a client or project, a bare name that exists in several versions is listed, not answered. That is deliberate: MDIL does not guess.
- **The core default is set when a second version arrives.** If a second version is mapped and no core default was set, the version that was already there becomes the default. Set it first if you want another.
- **Sharing the knowledge base between Macs.** Every file in it writes paths under your home folder as `~/…`. A Mac that does not have a mapped source folder (or where it was moved or renamed) still reads everything: those parts are kept as last built, and `/mdil-status` lists them as `Not on this machine`. To rebuild them, put the folder back or map it again. Writes are queued on one Mac, but not across Macs: do not map or refresh on two Macs before the folder has synced.
- **React libraries.** The React adapter is generic and covers less detail than the core-ds one. It reads only what a file states outright; the reference lists what it leaves out, such as default and `* as` imports.
- **Node.** Node 22.18 or later is needed.
- **Client themes for other versions.** Each theme folder is mapped for one library version.
