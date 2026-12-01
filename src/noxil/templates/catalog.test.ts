import { describe, expect, it } from "vitest";
import { NOXIL_TEMPLATES, instantiateTemplate } from "./catalog.js";

describe("noxil templates", () => {
  it("has unique ids and valid cron on every template", () => {
    expect(new Set(NOXIL_TEMPLATES.map((t) => t.id)).size).toBe(NOXIL_TEMPLATES.length);
    for (const t of NOXIL_TEMPLATES) expect(instantiateTemplate(t.id).schedule.expr).toBe(t.cron);
  });
  it("fills variables, ignores unknown ones, and keeps placeholders out of the prompt", () => {
    const r = instantiateTemplate("news-watch", { vars: { topic: "robots", evil: "x" }, tz: "Asia/Damascus" });
    expect(r.payload.message.includes("robots")).toBe(true);
    expect(r.payload.message.includes("{{")).toBe(false);
    expect(r.schedule.tz).toBe("Asia/Damascus");
  });
  it("rejects unknown template and bad cron", () => {
    let a = false, b = false;
    try { instantiateTemplate("nope"); } catch { a = true; }
    try { instantiateTemplate("morning-brief", { cron: "daily" }); } catch { b = true; }
    expect(a).toBe(true);
    expect(b).toBe(true);
  });
});
