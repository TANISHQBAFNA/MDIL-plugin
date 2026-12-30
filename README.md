<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/comic/hero-dark.svg"><img src="docs/assets/comic/hero-light.svg" alt="MDIL, the Multidimensional Intelligence Layer, for Claude Code and Cursor. One shared knowledge layer, built only from code. MDIL reads a component-based codebase (the core design system, product screens, client themes) and writes one shared knowledge layer: Components, Usage, Patterns, Rules and Gaps. Knowledge is layered from the core design system to product, client and project, and the most specific layer wins. Claude Code and Cursor read it, and the AI makes its own design decisions. Read-only: MDIL never changes the code, and never grades, rates or picks." width="100%"></picture>

# Multidimensional Intelligence Layer (MDIL)

MDIL is a plugin for Claude Code and Cursor. It reads a component-based codebase and turns it into one shared knowledge layer. Your AI reads that layer and makes its own design decisions.

MDIL only describes what the code contains. It never grades, rates or picks a component, and it never changes the code.

## What it records

| Knowledge | What it tells the AI |
| --- | --- |
| **Components** | Each component: its settings, allowed values, defaults, tokens and code. |
| **Usage** | Where each component is used, screen by screen. |
| **Patterns** | Recurring patterns and recipes found in the projects. |
| **Rules** | Usage rules written in the code and the design system. |
| **Gaps** | What is missing, unmapped or out of date. |

## Layers

Knowledge sits in four layers: the **core design system**, then the **product**, then the **client**, then the **project**. The most specific layer wins. Each client is kept separate from the others.

A library can be mapped at several versions side by side. A pin says which version a product, client or project uses.

## Install

You need Node.js 22.18 or later (Node 24 is recommended).

**Claude Code.** Run in a terminal, then restart Claude Code:

```
claude plugin marketplace add TANISHQBAFNA/MDIL-plugin
claude plugin install mdil@mdil
```

**Cursor.** Clone this repo, copy the plugin into Cursor's local plugins folder, then reload Cursor:

```
git clone https://github.com/TANISHQBAFNA/MDIL-plugin.git ~/MDIL-plugin
mkdir -p ~/.cursor/plugins/local/mdil
cp -R ~/MDIL-plugin/mdil-plugin/. ~/.cursor/plugins/local/mdil/
```

## Use

| Command | What it does |
| --- | --- |
| `/mdil-map <folder>` | Maps a component library, a client theme or a project. |
| `/mdil-pin <layer> <id> <library>@<version>` | Says which library version a product, client or project uses. |
| `/mdil-refresh` | Rebuilds what changed in the code. |
| `/mdil-status` | Shows what is mapped and whether it is current. |
| `/mdil-unmap project\|theme <id>` | Takes a project or theme out of the knowledge base. The code is not touched. |

Then ask questions in plain words. The AI looks things up in the knowledge base through MDIL's read-only tools.

## Learn more

- [User guide](mdil-plugin/MDIL-GUIDE.md): install, first run, layers, versions and day-to-day use.
- [Visual quick guide](MDIL-guide.html): the same guide as a page you can open in a browser.
- [Technical reference](mdil-plugin/MDIL-REFERENCE.md): commands, settings and file formats.
