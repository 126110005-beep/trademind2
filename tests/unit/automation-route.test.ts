import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));
vi.mock("@/lib/strategy/automation-service", () => ({ runEnabledAutomations: runMock }));

import { GET, POST } from "@/app/api/automation/run/route";

const oldSecret = process.env.AUTOMATION_SCHEDULER_SECRET;
const oldCronSecret = process.env.CRON_SECRET;

function request(secret?: string, header = "authorization") {
  return new NextRequest("https://example.test/api/automation/run", {
    method: "POST",
    headers: secret ? { [header]: header === "authorization" ? `Bearer ${secret}` : secret } : undefined,
    body: JSON.stringify({ userId: "caller-must-not-choose-this-user" }),
  });
}

beforeEach(() => {
  process.env.AUTOMATION_SCHEDULER_SECRET = "a-long-test-scheduler-secret";
  delete process.env.CRON_SECRET;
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
    expect(runMock).not.toHaveBeenCalled();
  });

  it("runs with the scheduler secret and does not accept a caller user id", async () => {
    const response = await POST(request("a-long-test-scheduler-secret"));
    expect(response.status).toBe(200);
    expect(runMock).toHaveBeenCalledWith();
    expect(await response.json()).toMatchObject({ filled: 0, failed: 0 });
  });

  it("supports the local header form and rejects GET", async () => {
    expect((await POST(request("a-long-test-scheduler-secret", "x-cron-secret"))).status).toBe(200);
    expect((await GET()).status).toBe(405);
  });

  it("reports missing server configuration without calling the runner", async () => {
    delete process.env.AUTOMATION_SCHEDULER_SECRET;
    expect((await POST(request("a-long-test-scheduler-secret"))).status).toBe(503);
    expect(runMock).not.toHaveBeenCalled();
  });
});
