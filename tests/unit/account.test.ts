import { describe, expect, it, vi } from "vitest";
import { isGuestOnly, isPrivate, safeNext, signInPath } from "@/lib/account/paths";
import { displayNameRule, emailRule, explainAuthError, listNameRule, passwordRule } from "@/lib/account/rules";

describe("where to go after signing in", () => {
  it("keeps addresses on this site", () => {
    expect(safeNext("/stocks/M%26M?period=1Y#chart")).toBe("/stocks/M%26M?period=1Y#chart");
    expect(safeNext("/watchlists")).toBe("/watchlists");
    expect(signInPath("/watchlists?list=1")).toBe("/sign-in?next=%2Fwatchlists%3Flist%3D1");
  });

  it("never leaves the site", () => {
    for (const next of [
      "https://evil.example",
      "javascript:alert(1)",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/.//evil.example",
      "/x/..//evil.example",
      "/%2e//evil.example",
      "/.\\\\evil.example",
      "",
      null,
      ["/account"],
    ])
      expect(safeNext(next), String(next)).toBe("/dashboard");
  });

  it("does not send people back to the sign-in page", () => {
    expect(safeNext("/sign-in?next=/sign-in")).toBe("/dashboard");
    expect(safeNext("/account/../sign-up")).toBe("/dashboard");
  });

  it("knows which pages need an account", () => {
    expect([isPrivate("/account"), isPrivate("/watchlists/1"), isPrivate("/accounts"), isPrivate("/stocks")]).toEqual([true, true, false, false]);
    expect([isGuestOnly("/sign-in"), isGuestOnly("/reset-password")]).toEqual([true, false]);
  });
});

describe("account rules", () => {
  it("tidies names and checks their length", () => {
    expect(displayNameRule.parse("  Asha \n  Rao ")).toBe("Asha Rao");
    expect(listNameRule.safeParse("   ").success).toBe(false);
    expect(listNameRule.safeParse("x".repeat(40)).success).toBe(true);
    expect(listNameRule.safeParse("x".repeat(41)).success).toBe(false);
  });

  it("checks emails and passwords", () => {
    expect(emailRule.parse(" asha@example.com ")).toBe("asha@example.com");
    expect(emailRule.safeParse("asha@example").success).toBe(false);
    expect(passwordRule.safeParse("1234567").success).toBe(false);
    expect(passwordRule.safeParse("x".repeat(72)).success).toBe(true);
    // 25 letters, but 75 bytes, of which the last three would not count.
    expect(passwordRule.safeParse("क".repeat(25)).success).toBe(false);
  });

  it("tells a short wait from the hourly limit on emails", () => {
    const code = "over_email_send_rate_limit";
    const wait = (seconds: number) => `For security purposes, you can only request this after ${seconds} seconds.`;
    expect(explainAuthError({ code, message: wait(43) })).toContain("Wait 43 seconds before");
    expect(explainAuthError({ code, message: wait(0) })).toContain("Wait a second before");
    expect(explainAuthError({ code, message: "email rate limit exceeded" })).toContain("Try again in an hour");
  });

  it("logs errors it does not know and stays vague to the visitor", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(explainAuthError({ code: "unexpected_failure", message: "database is on fire" })).not.toContain("fire");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("says so when the email service refuses an email", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const kind of ["confirmation", "recovery"])
      expect(explainAuthError({ code: "unexpected_failure", status: 500, message: `Error sending ${kind} email` })).toContain(
        "could not send you an email",
      );
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
