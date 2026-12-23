import "server-only";

const PROTOCOL_VERSION = "2025-06-18";
const TIMEOUT_MS = 12_000;
const ATTEMPTS = 3;

export class NseMcpError extends Error {}

interface RpcReply {
  id?: number;
  result?: { content?: { type: string; text?: string }[]; isError?: boolean };
  error?: { message?: string };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Minimal Model Context Protocol client for NSE's public servers. They need no key, but NSE only
 * allows its own sites to call them from a browser, so this must stay on the server.
 */
export class NseMcpClient {
  private sessionId: string | undefined;
  private nextId = 0;
  private ready: Promise<void> | undefined;

  constructor(private readonly url: string) {}

  async call<T>(tool: string, args: Record<string, unknown>): Promise<T> {
    this.ready ??= this.connect();
    try {
      await this.ready;
    } catch (error) {
      this.ready = undefined;
      throw error;
    }

    let failure: unknown;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      if (attempt > 0) await wait(400 * 2 ** attempt);
      try {
        const reply = await this.post({ method: "tools/call", params: { name: tool, arguments: args } });
        if (reply?.error) throw new NseMcpError(`${tool}: ${reply.error.message ?? "rejected"}`);
        const text = reply?.result?.content?.[0]?.text;
        if (!text || reply?.result?.isError) throw new NseMcpError(`${tool}: ${text ?? "empty reply"}`);
        const parsed = JSON.parse(text) as T & { error?: string };
        // NSE reports an unknown symbol as a successful reply with an error field.
        if (parsed.error) throw new NseMcpError(`${tool}: ${parsed.error}`);
        return parsed;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  private async connect() {
    await this.post({
      method: "initialize",
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "trademind2", version: "0.1.0" },
      },
    });
    await this.post({ method: "notifications/initialized" }, false);
  }

  private async post(message: Record<string, unknown>, expectReply = true): Promise<RpcReply | null> {
    const id = expectReply ? (this.nextId += 1) : undefined;
    const response = await fetch(this.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": PROTOCOL_VERSION,
        "user-agent": "trademind2/0.1 (educational market research)",
        ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), ...message }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    this.sessionId = response.headers.get("mcp-session-id") ?? this.sessionId;
    const body = await response.text();
    if (!response.ok) throw new NseMcpError(`NSE replied with HTTP ${response.status}`);
    if (id === undefined) return null;
    const reply = parseReply(body, response.headers.get("content-type") ?? "", id);
    if (!reply) throw new NseMcpError("NSE sent a reply that could not be read");
    return reply;
  }
}

/** Replies arrive as plain JSON or as a server-sent event stream. */
export function parseReply(body: string, contentType: string, id: number): RpcReply | null {
  if (!contentType.includes("event-stream")) return body ? (JSON.parse(body) as RpcReply) : null;
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    try {
      const message = JSON.parse(line.slice(5)) as RpcReply;
      if (message.id === id) return message;
    } catch {
      // Keep-alive or partial event.
    }
  }
  return null;
}

/** Runs jobs a few at a time: NSE's edge stalls clients that send large bursts. */
export async function mapLimit<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await job(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
