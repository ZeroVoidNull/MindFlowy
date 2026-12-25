#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json';
import { createBackendFromConfig } from './backend';
import { attachStdioTransport, McpServer } from './protocol';

export const MCP_SERVER_NAME = 'mindflowy-mcp';
export const MCP_SERVER_VERSION = pkg.version || '1.2.0';

export interface ParsedCliArgs {
  dir?: string;
  serverUrl?: string;
  accessToken?: string;
  spaceId?: string;
  help: boolean;
  version: boolean;
}

export function formatCliHelp(): string {
  return [
    `MindFlowy MCP Server v${MCP_SERVER_VERSION}`,
    '',
    'Usage:',
    '  mindflowy-mcp [options]',
    '',
    'Options:',
    '  --dir <path>       Local workspace directory for mindmaps (env: MINDFLOWY_WORKSPACE_DIR, default: ./data/mindmaps)',
    '  --server <url>     Self-hosted MindFlowy server base URL (env: MINDFLOWY_SERVER_URL)',
    '  --token <token>    Access token for self-hosted server mode (env: MINDFLOWY_ACCESS_TOKEN)',
    '  --space <spaceId>  Optional team space ID for server mode (env: MINDFLOWY_SPACE_ID)',
    '  -h, --help         Show this help message and exit',
    '  -v, --version      Show version number and exit',
    '',
    'Examples:',
    '  mindflowy-mcp --dir ~/Documents/mindmaps',
    '  mindflowy-mcp --server https://mindflowy.example.com --token mf_xxx',
    ''
  ].join('\n');
}

export function parseCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env
): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    dir: env.MINDFLOWY_WORKSPACE_DIR?.trim() || undefined,
    serverUrl: env.MINDFLOWY_SERVER_URL?.trim() || undefined,
    accessToken: env.MINDFLOWY_ACCESS_TOKEN?.trim() || undefined,
    spaceId: env.MINDFLOWY_SPACE_ID?.trim() || undefined,
    help: false,
    version: false
  };

  const readValue = (flag: string, inlineVal: string | undefined, index: number): [string, number] => {
    if (inlineVal !== undefined) {
      if (!inlineVal.trim()) {
        throw new Error(`Missing value for ${flag}`);
      }
      return [inlineVal.trim(), index];
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('-')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return [next.trim(), index + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (raw === '-h' || raw === '--help') {
      parsed.help = true;
      continue;
    }
    if (raw === '-v' || raw === '--version') {
      parsed.version = true;
      continue;
    }

    const eqIdx = raw.indexOf('=');
    const flag = eqIdx >= 0 ? raw.slice(0, eqIdx) : raw;
    const inlineVal = eqIdx >= 0 ? raw.slice(eqIdx + 1) : undefined;

    if (flag === '--dir') {
      const [val, nextIdx] = readValue('--dir', inlineVal, i);
      parsed.dir = val;
      i = nextIdx;
    } else if (flag === '--server') {
      const [val, nextIdx] = readValue('--server', inlineVal, i);
      parsed.serverUrl = val;
      i = nextIdx;
    } else if (flag === '--token') {
      const [val, nextIdx] = readValue('--token', inlineVal, i);
      parsed.accessToken = val;
      i = nextIdx;
    } else if (flag === '--space') {
      const [val, nextIdx] = readValue('--space', inlineVal, i);
      parsed.spaceId = val;
      i = nextIdx;
    } else {
      throw new Error(`Unknown CLI argument: ${raw}`);
    }
  }

  return parsed;
}

export function runCli(argv: string[] = process.argv.slice(2)): void {
  let cli: ParsedCliArgs;
  try {
    cli = parseCliArgs(argv, process.env);
  } catch (err) {
    process.stderr.write(
      `[mindflowy-mcp] ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.stderr.write(formatCliHelp());
    process.exit(1);
    return;
  }

  if (cli.help) {
    process.stdout.write(formatCliHelp());
    process.exit(0);
    return;
  }

  if (cli.version) {
    process.stdout.write(`${MCP_SERVER_VERSION}\n`);
    process.exit(0);
    return;
  }

  const backend = createBackendFromConfig(
    {
      dir: cli.dir,
      serverUrl: cli.serverUrl,
      accessToken: cli.accessToken,
      spaceId: cli.spaceId
    },
    process.env
  );

  const server = new McpServer({
    backend,
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION
  });

  const transport = attachStdioTransport(server, {
    input: process.stdin,
    output: process.stdout,
    errorLog: (line) => process.stderr.write(`${line}\n`)
  });

  process.stderr.write(
    `[mindflowy-mcp] v${MCP_SERVER_VERSION} listening on stdio (${backend.mode}: ${backend.location})\n`
  );

  const shutdown = () => {
    transport.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('end', () => {
    void transport.whenIdle().finally(() => {
      transport.close();
      process.exit(0);
    });
  });
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) return false;
  try {
    const entry = realpathSync(process.argv[1]);
    const self = realpathSync(fileURLToPath(import.meta.url));
    return entry === self;
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1];
  }
}

if (isExecutedDirectly()) {
  runCli();
}
