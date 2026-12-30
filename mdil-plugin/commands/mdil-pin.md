---
description: Say which library version a client, product, project or the core default uses
argument-hint: <project|client|product> <id> <library>@<version>  |  core <library>@<version>
---
Pin a library version: $ARGUMENTS

The request is your go-ahead: run the command without asking for confirmation. Ask only if the layer, id or library version is missing.

```
node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" pin <project|client|product> <id> <library>@<version>
node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" pin core <library>@<version>
```

If `${CLAUDE_PLUGIN_ROOT}` above was not replaced by a real path, call the `status` tool of the `mdil` MCP server: its `CLI:` line gives the command to run.

The version must already be mapped. The pin is stored in `system/registry.json` and the affected parts are rebuilt. A project uses its own pin first, then its client's, then its product's, then the core default; every answer names the layer that decided. Report the output to the user.
