/**
 * A throwaway Supabase for the browser tests: an empty local database with the real migrations, and a
 * mailbox. It differs from "npm run db" in one way that matters. Links in emails lead back to the site
 * with a one-time code, as the hosted service does, instead of with the session itself.
 *
 * It shares its files with "npm run db", so starting it erases that database.
 *
 *   npx tsx tests/support/supabase.ts        starts it on SUPABASE_PORT (54322)
 *   GET /mailbox?to=<address>                the link in the newest email to that address
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";

const LITE = { host: "127.0.0.1", port: 54321 };
const PORT = Number(process.env.SUPABASE_PORT ?? 54322);
const env = { ...process.env, LITE_TELEMETRY: "0" };

rmSync("supabase/.temp", { recursive: true, force: true });
execFileSync("npx", ["lite", "db", "reset"], { env, stdio: "inherit" });
const lite = spawn("npx", ["lite", "start", "--no-admin"], { env, stdio: ["ignore", "pipe", "inherit"], detached: true });
const stop = () => {
  try {
    process.kill(-lite.pid!);
  } catch {
    // Already gone.
  }
  process.exit();
};
process.on("SIGINT", stop).on("SIGTERM", stop);
lite.on("exit", () => process.exit(1));

const links = new Map<string, string>();
let output = "";
lite.stdout.setEncoding("utf8").on("data", (chunk: string) => {
  process.stdout.write(chunk);
  output += chunk;
  if (output.includes("Ready in") && !server.listening) server.listen(PORT, "127.0.0.1");
  for (const mail of output.matchAll(/^To: (\S+)$[\s\S]*?this link: http:\/\/[^/]+(\S+)\n/gm)) links.set(mail[1], mail[2]);
  output = output.slice(-8000);
});

interface Session {
  access_token: string;
  user: { email: string };
}
/** Challenge of the newest request per address, and sessions waiting for their code to be handed in. */
const challenges = new Map<string, string | null>();
const waiting = new Map<string, { session: Session; challenge: string }>();

const read = async (message: IncomingMessage) => {
  let text = "";
  for await (const chunk of message) text += chunk;
  return text;
};
const reply = (response: ServerResponse, status: number, body: unknown) =>
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

const server = createServer(async (incoming, response) => {
  const url = new URL(incoming.url!, `http://127.0.0.1:${PORT}`);
  const body = await read(incoming);

  if (url.pathname === "/mailbox") {
    const link = links.get(url.searchParams.get("to") ?? "");
    return reply(response, link ? 200 : 404, link ? { link: `http://127.0.0.1:${PORT}${link}` } : {});
  }

  if (incoming.method === "GET" && url.pathname === "/auth/v1/verify") {
    const back = new URL(url.searchParams.get("redirect_to")!);
    const verified = await fetch(`http://${LITE.host}:${LITE.port}/auth/v1/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: process.env.SUPABASE_PUBLISHABLE_KEY! },
      body: JSON.stringify({ type: url.searchParams.get("type"), token_hash: url.searchParams.get("token") }),
    });
    if (!verified.ok) {
      const problem = { error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" };
      for (const [name, value] of Object.entries(problem)) back.searchParams.set(name, value);
      back.hash = new URLSearchParams(problem).toString();
    } else {
      const session = (await verified.json()) as Session;
      const challenge = challenges.get(session.user.email);
      if (challenge) {
        const code = randomUUID();
        waiting.set(code, { session, challenge });
        back.searchParams.set("code", code);
      } else {
        back.hash = new URLSearchParams({ access_token: session.access_token }).toString();
      }
    }
    return response.writeHead(303, { location: back.href }).end();
  }

  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    const { auth_code, code_verifier } = JSON.parse(body) as { auth_code: string; code_verifier: string };
    const entry = waiting.get(auth_code);
    waiting.delete(auth_code);
    const answer = createHash("sha256").update(code_verifier).digest("base64url");
    if (!entry) return reply(response, 404, { error_code: "flow_state_not_found", msg: "invalid flow state" });
    if (entry.challenge !== answer) return reply(response, 400, { error_code: "bad_code_verifier", msg: "code challenge does not match" });
    return reply(response, 200, entry.session);
  }

  if (incoming.method === "POST" && /^\/auth\/v1\/(signup|recover|resend)$/.test(url.pathname)) {
    const { email, code_challenge } = JSON.parse(body) as { email: string; code_challenge?: string | null };
    challenges.set(email, code_challenge ?? null);
  }

  // Everything else is the local Supabase's own business.
  const headers = { ...incoming.headers, host: `${LITE.host}:${LITE.port}`, "content-length": Buffer.byteLength(body) };
  const onward = request(
    { ...LITE, method: incoming.method, path: incoming.url, headers },
    (answer) => {
      response.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(response);
    },
  );
  onward.on("error", () => response.writeHead(502).end());
  onward.end(body);
});
