// MDIL MCP server (stdio, newline-delimited JSON-RPC). Read-only: it has no tool that writes.
// Mapping and refreshing go through the CLI (the /mdil-map and /mdil-refresh commands).
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { homeDir } from './home.mjs';
import { Reader } from './read.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, existsSync(join(here, 'cli.mjs')) ? 'cli.mjs' : 'cli.ts');
const project = {
  client: { type: 'string', description: 'Optional client id (e.g. "acme"). Reads as that client: the library version its layer pins decides which version of a component you get (the answer names the deciding layer), and other clients are walled off. Combine with project to read as one project.' },
  project: { type: 'string', description: 'Optional project id. Answers only from what that project reads: the library version it uses (its own pin, else its client\'s, its product\'s, the core default), its product, its own client and itself. Other clients are walled off.' },
};
const TOOLS = [
  { name: 'map', description: 'The top map of the MDIL knowledge base: libraries, products, clients, projects, confirmed recipes, and the layer order.', inputSchema: { type: 'object', properties: { ...project } } },
  { name: 'entry', description: 'One knowledge-base entry (component, library, versions, tokens, product, client, project, folder, screen, pattern, recipe or layer) by id, title or path. A component id is library/component@version, e.g. "acme-ui/button@2.1.0". A bare "button" with client="acme" (or a project) returns the version that client pins, with the deciding layer named; the other versions and the changes between them come after the answer, as facts. Others: "client:acme", "screen:shop/checkout/list", "versions:acme-ui". A component comes back in its short summary form by default (tag, properties with defaults and allowed values, usage rules, tokens read, the snippet, and one line on how widely it is used). Pass summary=false for the full entry: versions, changes between versions, structure, where it is used, patterns and recipes. Read summaries first. A token name such as "--font-family" returns only that token: its value in every mode, with file:line.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, summary: { type: 'boolean', description: 'Default true: the short summary of a component. false: the full entry, with the long lists (where it is used, versions, patterns).' }, ...project }, required: ['name'] } },
  { name: 'links', description: 'What an entry links to and what links to it.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, ...project }, required: ['name'] } },
  { name: 'lookup', description: 'Entries whose id or title contain all the words, A–Z.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, ...project }, required: ['query'] } },
  { name: 'status', description: 'Where the shared MDIL folder is, what is registered in it, whether it is up to date, and the CLI path the map and refresh commands run.', inputSchema: { type: 'object', properties: {} } },
];

// Cache the Reader (and its in-memory store + scoped wikis) until registry, approvals, or rebuilt views change on disk.
let cachedKey = '';
let cachedReader = null;
function stamp(file) {
  if (!existsSync(file)) return '0';
  const s = statSync(file);
  return `${s.mtimeMs}:${s.size}`;
}
function rd() {
  const dir = homeDir();
  const key = [dir, stamp(join(dir, 'system', 'registry.json')), stamp(join(dir, 'system', 'approvals.json')), stamp(join(dir, 'graph', 'parts', 'views.sources.json'))].join('|');
  if (!cachedReader || cachedKey !== key) {
    cachedKey = key;
    cachedReader = new Reader(dir);
  }
  return cachedReader;
}
async function call(name        , a                                                )                  {
  const sc = { project: a.project, client: a.client };
  if (name === 'map') return rd().map(sc);
  if (name === 'entry') return rd().entry(a.name, sc, { summary: a.summary !== false && a.summary !== 'false' });
  if (name === 'links') return rd().links(a.name, sc);
  if (name === 'lookup') return rd().find(a.query, sc);
  if (name === 'status') return rd().status(CLI);
  throw new Error(`unknown tool ${name}`);
}

const send = (x         ) => process.stdout.write(JSON.stringify(x) + '\n');
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let m                                                        ;
  try { m = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  const reply = (result         ) => m.id !== undefined && send({ jsonrpc: '2.0', id: m.id, result });
  try {
    if (m.method === 'initialize') return reply({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mdil', version: '0.2.5' } });
    if (m.method === 'ping') return reply({});
    if (m.method === 'tools/list') return reply({ tools: TOOLS });
    if (m.method === 'tools/call') {
      try { return reply({ content: [{ type: 'text', text: await call(m.params.name, m.params.arguments ?? {}) }] }); }
      catch (e) { return reply({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true }); }
    }
    if (m.method.startsWith('notifications/')) return;
    if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  } catch (e) { if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } }); }
});
