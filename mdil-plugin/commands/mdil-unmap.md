---
description: Take a project or theme out of the shared MDIL knowledge base (the code folder is not touched)
argument-hint: project|theme <id>
---
Remove from the shared MDIL knowledge base: $ARGUMENTS

Run the MDIL CLI:

```
node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" unmap project|theme <id>
```

If `${CLAUDE_PLUGIN_ROOT}` above was not replaced by a real path, call the `status` tool of the `mdil` MCP server: its `CLI:` line gives the command to run.

This removes the entry from `system/registry.json` and rebuilds, so its entries disappear. The code folder it was mapped from is never changed. Use it when a project was mapped on top of its library (the status line says `Layer overlap`), or for a project that should no longer be part of the knowledge base. Afterwards run `/mdil-status` and tell the user what remains.
