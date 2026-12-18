import { describe, expect, it } from "vitest";
import { nextAllowedSend } from "./quiet-hours";

const ist = { timezone: "Asia/Kolkata", quietStartMinute: 20 * 60, quietEndMinute: 8 * 60 };
// Write times in IST so the tests read like the rule.
const at = (s: string) => new Date(`${s}+05:30`);

describe("nextAllowedSend (quiet hours 20:00 to 08:00 IST)", () => {
  it.each([
    ["12:00 stays", "2026-12-18T12:00:00", "2026-12-18T12:00:00"],
    ["19:59 stays (last minute before quiet)", "2026-12-18T19:59:00", "2026-12-18T19:59:00"],
    ["08:00 stays (quiet has just ended)", "2026-12-18T08:00:00", "2026-12-18T08:00:00"],
    ["20:00 moves to 08:00 next day", "2026-12-18T20:00:00", "2026-12-19T08:00:00"],
    ["21:59 moves to 08:00 next day", "2026-12-18T21:59:00", "2026-12-19T08:00:00"],
    ["00:30 after midnight moves to 08:00 same day", "2026-12-19T00:30:00", "2026-12-19T08:00:00"],
    ["07:59 moves to 08:00 same day", "2026-12-19T07:59:00", "2026-12-19T08:00:00"],
    ["month end: 31 Dec 23:00 moves to 1 Jan 08:00", "2026-12-31T23:00:00", "2027-01-01T08:00:00"],
  ])("%s", (_name, input, expected) => {
    expect(nextAllowedSend(at(input), ist).toISOString()).toBe(at(expected).toISOString());
  });

  it("works the same whatever the server's own timezone is (input given in UTC)", () => {
    // 15:00 UTC = 20:30 IST -> 08:00 IST next day = 02:30 UTC
    expect(nextAllowedSend(new Date("2026-12-18T15:00:00Z"), ist).toISOString()).toBe("2026-12-19T02:30:00.000Z");
  });

  it("a window that does not cross midnight (13:00 to 14:00) moves to 14:00", () => {
    const lunch = { ...ist, quietStartMinute: 13 * 60, quietEndMinute: 14 * 60 };
    expect(nextAllowedSend(at("2026-12-18T13:30:00"), lunch).toISOString()).toBe(at("2026-12-18T14:00:00").toISOString());
    expect(nextAllowedSend(at("2026-12-18T20:30:00"), lunch).toISOString()).toBe(at("2026-12-18T20:30:00").toISOString());
  });
});
