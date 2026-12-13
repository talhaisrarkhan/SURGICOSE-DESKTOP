import { describe, expect, it } from "vitest";
import { addDays, daysBetween, formatDate, formatDmy, isExpired, isIsoDay, karachiDay, parseDmy } from "@shared/dates";

describe("karachiDay", () => {
  it("uses Asia/Karachi (UTC+5), not UTC", () => {
    // 20:00 UTC on 12 Dec is already 01:00 on 13 Dec in Karachi.
    expect(karachiDay(new Date("2026-12-12T20:00:00Z"))).toBe("2026-12-13");
    expect(karachiDay(new Date("2026-12-12T18:59:59Z"))).toBe("2026-12-12");
  });
});

describe("calendar maths", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("counts days", () => expect(daysBetween("2026-12-08", "2026-12-13")).toBe(5));
  it("validates days", () => {
    expect(isIsoDay("2026-02-29")).toBe(false);
    expect(isIsoDay("2028-02-29")).toBe(true);
  });
});

describe("formatting", () => {
  it("shows 13 Dec 2026", () => expect(formatDate("2026-12-13")).toBe("13 Dec 2026"));
  it("drops the leading zero", () => expect(formatDate("2026-12-08")).toBe("8 Dec 2026"));
  it("dd/mm/yyyy round trip", () => {
    expect(formatDmy("2026-12-08")).toBe("08/12/2026");
    expect(parseDmy("8/12/2026")).toBe("2026-12-08");
    expect(parseDmy("08-12-26")).toBe("2026-12-08");
    expect(parseDmy("31/02/2026")).toBeNull();
  });
});

describe("isExpired", () => {
  it("is expired on the expiry day itself", () => {
    expect(isExpired("2026-12-13", "2026-12-13")).toBe(true);
    expect(isExpired("2026-12-14", "2026-12-13")).toBe(false);
    expect(isExpired(null, "2026-12-13")).toBe(false);
  });
});
