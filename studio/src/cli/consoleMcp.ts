/**
 * The console's tools as an MCP server (stdio), for Claude Code in the
 * console's session (src-tauri/src/console_claude.rs).
 *
 *   upskale-studio console-mcp
 *
 * It lists the tools the console wrote to UPSKALE_TOOLS, and sends each call
 * to the desktop app over its local bridge (UPSKALE_BRIDGE_PORT, with
 * UPSKALE_BRIDGE_TOKEN), which runs it in the console and answers. Nothing
 * here touches a business's data itself.
 */
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolAnswer {
  ok: boolean;
  content: string;
}

type Call = (name: string, input: unknown) => Promise<ToolAnswer>;

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const PROTOCOL = "2025-06-18";

/** One JSON-RPC message in, its answer out (none for a notification). */
export async function handleMessage(message: RpcMessage, tools: ToolSpec[], call: Call): Promise<object | undefined> {
  const { id, method, params } = message;
  if (id === undefined || id === null) return undefined;
  const answer = (result: object) => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return answer({
        protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "upskale", version: "1.0.0" },
      });
    case "ping":
      return answer({});
    case "tools/list":
      return answer({ tools });
    case "tools/call": {
      const name = String(params?.name ?? "");
      if (!tools.some((tool) => tool.name === name))
        return answer({ content: [{ type: "text", text: `No tool called ${name}.` }], isError: true });
      const result = await call(name, params?.arguments ?? {});
      return answer({ content: [{ type: "text", text: result.content }], isError: !result.ok });
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method ${method}` } };
  }
}

/** A call through the desktop app's bridge: one line out, one line back. */
export function bridgeCall(port: number, token: string): Call {
  return (name, input) =>
    new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1");
      let buffer = "";
      let done = false;
      const finish = (answer: ToolAnswer) => {
        if (done) return;
        done = true;
        socket.destroy();
        resolve(answer);
      };
      socket.setEncoding("utf8");
      socket.on("connect", () => socket.write(JSON.stringify({ token, name, input }) + "\n"));
      socket.on("data", (chunk) => {
        buffer += chunk;
        const end = buffer.indexOf("\n");
        if (end < 0) return;
        try {
          finish(JSON.parse(buffer.slice(0, end)));
        } catch {
          finish({ ok: false, content: "The Upskale app answered with something unreadable." });
        }
      });
      socket.on("error", (error) => finish({ ok: false, content: `Couldn't reach the Upskale app: ${error.message}` }));
      socket.on("close", () => finish({ ok: false, content: "The Upskale app closed the call without an answer." }));
    });
}

export function runConsoleMcp(env: NodeJS.ProcessEnv = process.env): void {
  const tools: ToolSpec[] = JSON.parse(readFileSync(env.UPSKALE_TOOLS ?? "tools.json", "utf8"));
  const call = bridgeCall(Number(env.UPSKALE_BRIDGE_PORT), env.UPSKALE_BRIDGE_TOKEN ?? "");
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    let message: RpcMessage;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    void handleMessage(message, tools, call).then((reply) => {
      if (reply) process.stdout.write(JSON.stringify(reply) + "\n");
    });
  });
}
