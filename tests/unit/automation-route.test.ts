import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));
vi.mock("@/lib/strategy/automation-service", () => ({ runEnabledAutomations: runMock }));

import { GET, POST } from "@/app/api/automation/run/route";

const oldSecret = process.env.AUTOMATION_SCHEDULER_SECRET;
const oldCronSecret = process.env.CRON_SECRET;

function request(secret?: string, header = "authorization", method: "GET" | "POST" = "POST") {
  return new NextRequest("https://example.test/api/automation/run", {
    method,
    headers: secret ? { [header]: header === "authorization" ? `Bearer ${secret}` : secret } : undefined,
    // Vercel Cron's GET has no body. POST retains the local compatibility form.
    ...(method === "POST" ? { body: JSON.stringify({ userId: "caller-must-not-choose-this-user" }) } : {}),
  });
}

beforeEach(() => {
  delete process.env.AUTOMATION_SCHEDULER_SECRET;
  process.env.CRON_SECRET = "a-long-test-scheduler-secret";
  runMock.mockReset();
  runMock.mockResolvedValue({ runs: [], filled: 0, skipped: 0, failed: 0, ignored: 0, freeTierNote: "note" });
});

afterAll(() => {
  if (oldSecret === undefined) delete process.env.AUTOMATION_SCHEDULER_SECRET;
  else process.env.AUTOMATION_SCHEDULER_SECRET = oldSecret;
  if (oldCronSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = oldCronSecret;
});

describe("automation scheduler route", () => {
  it("refuses missing and incorrect secrets before running", async () => {
    expect((await POST(request())).status).toBe(401);
    expect((await POST(request("wrong"))).status).toBe(401);
    expect((await GET(request(undefined, "authorization", "GET"))).status).toBe(401);
    expect(runMock).not.toHaveBeenCalled();
  });

  it("accepts the exact Vercel Cron GET request with its Bearer secret and no body", async () => {
    const schedulerRequest = request("a-long-test-scheduler-secret", "authorization", "GET");
    expect(schedulerRequest.method).toBe("GET");
    expect(schedulerRequest.body).toBeNull();
    expect(schedulerRequest.headers.get("authorization")).toBe("Bearer a-long-test-scheduler-secret");
    const response = await GET(schedulerRequest);
    expect(response.status).toBe(200);
    expect(runMock).toHaveBeenCalledWith();
    expect(await response.json()).toMatchObject({ filled: 0, failed: 0 });
  });

  it("supports the local header form and POST compatibility", async () => {
    delete process.env.CRON_SECRET;
    process.env.AUTOMATION_SCHEDULER_SECRET = "a-long-test-scheduler-secret";
    expect((await POST(request("a-long-test-scheduler-secret", "x-cron-secret"))).status).toBe(200);
  });

  it("reports missing server configuration without calling the runner", async () => {
    delete process.env.CRON_SECRET;
    delete process.env.AUTOMATION_SCHEDULER_SECRET;
    expect((await GET(request("a-long-test-scheduler-secret", "authorization", "GET"))).status).toBe(503);
    expect(runMock).not.toHaveBeenCalled();
  });
});
