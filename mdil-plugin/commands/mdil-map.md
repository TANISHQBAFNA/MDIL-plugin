---
description: Map a folder (component library, client theme, or product project) into the shared MDIL knowledge base
argument-hint: <folder> [--product id] [--client id|none] [--name text] [--version x.y.z]
---
Map this folder into the shared MDIL knowledge base: $ARGUMENTS

The request to map is your go-ahead: run the MDIL CLI with the folder (and any flags given above) without asking first.

```
node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" map <folder> [flags]
```

If `${CLAUDE_PLUGIN_ROOT}` above was not replaced by a real path, call the `status` tool of the `mdil` MCP server: its `CLI:` line gives the command to run.

What the CLI does: it reads the folder, says what it found (a component library, a theme with token modes, or a project that uses a mapped library), records it in `system/registry.json` in the shared folder, and rebuilds only the parts that changed.

If the output says `NOT MAPPED` (exit code 4), nothing was recorded. Do not force it; report the reason shown. If it says no components, uses or token modes were found, the code is in a form MDIL does not read yet: tell the user what it looks for, and do not edit their code to fit unless they ask. If the folder holds code that belongs to another layer, for example a component library and a product in one folder, the output lists what is in the folder and which pieces to map one at a time, base layer first: the library, then its tokens as a theme, then each product folder as a project. Map those instead.

If the output ends with `QUESTIONS` (exit code 3), the folder did not settle everything. Where the user already answered a question, in this request or earlier in the conversation, use that answer. Ask the rest together in one message, using the options shown, and never guess a product or client. Then run the same command again with the answers as flags, for example `--product trade --client bank-b`. A new product or client id given this way is added to the registry. If the question is which library version a project uses, answer with `--library <name>@<version>` (a project pin); the code is checked first (package.json, lockfile, import path, copied library folder, REFERENCE.md), then the client, product and core pins. For a theme folder, `--client bank-a` names a client whose token modes are in it.

For a design system whose code does not name or version itself (no package.json), pass `--name product-library --version 1.0.0`; it gets its own folder `design-systems/<name>/`. Each client, product or project gets `implementations/<kind>-<id>/`.

Afterwards, report to the user what was recorded and the build times from the output. The knowledge base is then readable with the `mdil` MCP tools (`map`, `entry`, `links`, `lookup`).
