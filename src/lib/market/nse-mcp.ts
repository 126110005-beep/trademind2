import "server-only";

const PROTOCOL_VERSION = "2025-06-18";
const TIMEOUT_MS = 12_000;

/**
 * NSE publishes no rate limit, but its edge answered 403 after roughly 200 requests in 12 seconds,
 * and is known to leave busy clients hanging. Requests are therefore spaced evenly, and one refusal
 * stops all of them for a while instead of being retried.
 */
const COOL_DOWN_MS = 2 * 60_000;
const requestInterval = () => Number(process.env.NSE_REQUEST_INTERVAL_MS || 400);

export class NseMcpError extends Error {}

/** NSE turned a request away or left it hanging. Asking again straight away only makes that last longer. */
export class NseRefusedError extends NseMcpError {}

interface RpcReply {
  id?: number;
  result?: { content?: { type: string; text?: string }[]; isError?: boolean };
  error?: { message?: string };
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Shared by every client in this process, because NSE counts them all as one caller.
let nextStart = 0;
let refusedUntil = 0;

/** Milliseconds until NSE may be asked again. */
export const coolDownLeft = () => Math.max(0, refusedUntil - Date.now());

export function resetPacing() {
  nextStart = 0;
  refusedUntil = 0;
}

function refuse(reason: string): never {
  refusedUntil = Date.now() + COOL_DOWN_MS;
  throw new NseRefusedError(reason);
}

async function takeTurn() {
  const start = Math.max(Date.now(), nextStart);
  nextStart = start + requestInterval();
  await wait(start - Date.now());
  if (coolDownLeft() > 0) throw new NseRefusedError("Paused after NSE refused a request");
}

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

    const message = { method: "tools/call", params: { name: tool, arguments: args } };
    const reply = await this.post(message).catch((error: unknown) => {
      if (error instanceof NseRefusedError) throw error;
      // A dropped connection or a brief 5xx is worth one more try.
      return this.post(message);
    });
    if (reply?.error) throw new NseMcpError(`${tool}: ${reply.error.message ?? "rejected"}`);
    const text = reply?.result?.content?.[0]?.text;
    if (!text || reply?.result?.isError) throw new NseMcpError(`${tool}: ${text ?? "empty reply"}`);
    const parsed = JSON.parse(text) as T & { error?: string };
    // NSE reports an unknown symbol as a successful reply with an error field.
    if (parsed.error) throw new NseMcpError(`${tool}: ${parsed.error}`);
    return parsed;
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
    await takeTurn();
    const { response, body } = await this.send(id === undefined ? message : { id, ...message });
    this.sessionId = response.headers.get("mcp-session-id") ?? this.sessionId;
    if (response.status === 403 || response.status === 429) refuse(`NSE replied with HTTP ${response.status}`);
    if (!response.ok) throw new NseMcpError(`NSE replied with HTTP ${response.status}`);
    if (id === undefined) return null;
    const reply = parseReply(body, response.headers.get("content-type") ?? "", id);
    if (!reply) throw new NseMcpError("NSE sent a reply that could not be read");
    return reply;
  }

  private async send(message: Record<string, unknown>) {
    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": PROTOCOL_VERSION,
          "user-agent": "trademind2/0.1 (educational market research)",
          ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...message }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      return { response, body: await response.text() };
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") refuse("NSE did not answer in time");
      throw error;
    }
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

/** Runs jobs a few at a time, in order. The first one that throws stops the rest. */
export async function mapLimit<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await job(items[index]);
      } catch (error) {
        cursor = items.length;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
