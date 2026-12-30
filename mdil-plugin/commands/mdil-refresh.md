---
description: Bring the shared MDIL knowledge base up to date with the code it was mapped from
argument-hint: "[--check] [--force]"
---
Refresh the shared MDIL knowledge base. Flags: $ARGUMENTS

The request is your go-ahead: run it without asking for confirmation, and report anything unexpected in the output rather than stopping to ask about it.

```
node "${CLAUDE_PLUGIN_ROOT}/engine/cli.mjs" refresh [--check] [--force]
```

If `${CLAUDE_PLUGIN_ROOT}` above was not replaced by a real path, call the `status` tool of the `mdil` MCP server: its `CLI:` line gives the command to run.

The CLI compares every source file against the hashes recorded at the last build and rebuilds only the parts whose sources changed (a library, a theme, a project), then the entries. `--check` only reports what is out of date; `--force` rebuilds everything. Report the output to the user.
