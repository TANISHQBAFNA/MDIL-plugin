---
name: mdil
description: How the MDIL component knowledge base is laid out and how to read it. Use when a question is about components, design patterns, recipes, tokens, client themes, products or projects that MDIL has mapped (design systems, apps and client themes of any stack), including which version of a library a client or project uses.
---
# Reading the MDIL knowledge base

MDIL is one shared folder. It is `~/MDIL-knowledge` by default; `MDIL_HOME` or the one-line path in `~/.config/mdil/home` overrides it. It holds what was mapped from code: component libraries, client themes, and the product projects that use them. Every entry is built from code (plus `system/approvals.json` for confirmed recipes). Entries describe what the code contains; they carry no ratings or picks, and lists are A–Z or in file order.

## Layers

Knowledge sits in four layers (the design system is the base; each implementation sits above it in its own folder), from base to most specific:

1. Core: a component library at one version (components, properties, allowed values, slots, tokens, code).
2. Product: what is shared across one product, such as checkout (its projects, confirmed recipes, patterns).
3. Client: one client's layer (theme and token changes, its own recipes, changes to product patterns, content rules).
4. Project: one delivery. It uses one version of a library and at most one client.

The base is always the component library (for example a web-component, React or CSS library). A product is built from those components, so there is no screen without a core component. Everything in a product layer (its screens, patterns and recipes) points back to core component entries: the `Core components used` section of a screen, pattern or recipe entry names each component with its layer, path and version. A product never re-declares a component, and a project folder never contains library code. MDIL refuses to map a folder that holds both a library and a product as one project, and says which pieces to map separately (library first, then tokens, then each product folder).

The most specific layer wins: a project's own code over its client's layer, the client's layer over the product's, the product's over core. Every entry starts with a `Source:` line naming its layer, path and version.

## Versions

A library can be mapped at several versions side by side. Every component has one entry per version, written `library/component@version`, for example `core-ds/core-button@26.1.2`. A component's version is the one its own code declares, else its library's.

Which version a question means is decided in layer order: the project's own pin (found in its code: package.json, a lockfile, an import path, a copied library folder, or a REFERENCE.md), then its client's pin, then its product's pin, then the core default. If none decides and several versions are mapped, the read says so and lists the versions. Every answer names the layer that decided.

Reading as a client (`client`) or a project (`project`) applies that rule: `entry` with name `button` and `client` `acme` returns the version that client pins, with its code, properties, allowed values, usage on the screens that client (and the no-client projects) reads, and the client's own layer. With `client` `Bank B` the same name returns Bank B's version. Without `client` or `project`, a bare name that exists in several versions is not guessed: the read lists the versions to choose from. A full id (`core-ds/core-button@27.1.2`) always means that version.

Each component entry has a "Changes between versions" section: facts about what differs from the version before it (settings, values, defaults, events, slots, tokens added, removed or renamed). `design-systems/<ds>/versions.md` (id `versions:<library>`) holds the changes between every pair of versions and which layer pins which version. A read of a component ends with the other versions and what the later versions do to it, set apart as facts, not part of the answer. Changes are facts about code; they do not say which version to use.

Client isolation is one registry setting (`isolation`). With `walled` (the default), a client's project reads core, its product, its own client and itself; another client's overrides, recipes and projects are not part of what it reads.

## Reading it

The `mdil` MCP server (this knowledge base) is read-only. Its tools:

- `map`: the top map (libraries, products, clients, projects, confirmed recipes, the five knowledge layers).
- `entry`: one entry by id, title or path. **Read summaries first.** A component comes back in its short summary form by default: tag, properties with defaults and allowed values, usage rules, tokens read, the snippet, and one line on how widely it is used. Pass `summary` `false` only when the long lists are needed (versions, changes between versions, structure, every place it is used, patterns, recipes); the CLI equivalent is `entry <name> --full`. Other entries are always whole. A token name (`--core-font-family`) returns only that token, so there is no need to load the tokens page for one value. Examples: `button` (with `client`), `core-ds/core-button@26.1.2`, `versions:core-ds`, `client:bank-a`, `product:trade`, `screen:trade/import-lc/list`, `recipe:chat-message-box`.
- `links`: what an entry links to and what links to it.
- `lookup`: entries whose id or title contain all the words, A–Z.
- `status`: where the folder is, what is registered, and whether it is up to date.

Each read tool takes an optional `client` (client id) and an optional `project` id. With either, the answer holds only what that client or project reads under the layer rule and the isolation setting, and the library version is the one its layers pin. When working for a client or inside its project, pass `client` or the project id.

**Read narrowly.** Start with the one entry the question is about, in its summary form, and use `lookup` when you don't know its id. Open a full entry, a layer page or a versions page only if that first look does not answer the question.

**Answer in full.** The user does not see the entries you read, so give everything in them that answers the question: the properties, allowed values, versions or places asked about, and the layer that decided the version. Keep each point tight, but do not drop points to make the answer shorter.

The same entries are plain Markdown files in the folder, so they can also be opened directly. The folder is organised design system first, then one folder per implementation:

- `overview/index.md` (the top map), `system/entries.json` (every entry with its kind, layer, path and links), `system/registry.json`, `system/approvals.json`, `layers/` (layer order and the five knowledge layers)
- `design-systems/<ds>/`: one folder per design system (core-ds, product-library, ...). It holds what the DS itself knows:
  - `versions.md`; `recipes/` (confirmed recipes of the core layer)
  - `v<version>/index.md`, `v<version>/tokens.md`, `v<version>/components/<component>.md`, `v<version>/patterns/…` (one folder per mapped version)
- `implementations/<kind>-<id>/`: one folder per client or product (`client-bank-a`, `product-trade`). A project sits inside its product: `implementations/product-<product>/projects/<project>/`. Every one has the same shape: `index.md` first, then `recipes/` (confirmed recipes of that layer), and for a project `screens/` and `folders/`.
- `graph/parts/*.jsonl` (the graph underneath)

Any coded design system can be mapped with `/mdil-map <folder>`: a Custom Elements Manifest (`custom-elements.json`: Lit, Stencil, Shoelace, FAST), TypeScript custom elements (`observedAttributes` + `define('x-y', Class)`), a React library (`react` as a peer dependency), a CSS/BEM library (any folder layout), and core-ds as a preset. Tokens come from CSS custom properties or W3C design-token JSON (`*.tokens.json`). `clientLabel` in `system/registry.json` sets what pages call a client.

The full component entry has: its version and the version before it; changes between versions; properties with types, defaults and allowed values; events; structure (made of, slots, part of); tokens and the clients whose layer changes them; code from the library; every place it is used, grouped by the library version each project is pinned to, then by project with its product and client; patterns; confirmed recipes; and components used in the same regions.

If an answer ends with "Out of date", the code changed since the last map; `/mdil-refresh` brings it up to date. To add a folder, use `/mdil-map <folder>`. To fix which version a client, product, project or the core default uses, use `/mdil-pin`.
