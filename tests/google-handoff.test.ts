import { describe, expect, it } from "vitest";
import { parsePhone } from "../shared/offline";
import { buildHandoff, buildJsonl } from "../shared/handoff";
import { buildRequest, buildScript, isScriptUrl, newToken, parseResponse, parseRows } from "../shared/google-api";
import { allowedToolsFor } from "../shared/skills";
import { getTool } from "../shared/agent-tools";

const msg = (id: string, createdAt: string, role: "user" | "assistant", text: string, kind: "text" | "error" = "text") => ({ id, createdAt, role, text, kind });

describe("hand-off pack", () => {
  const messages = [
    msg("b", "2026-11-02T10:05:00.000Z", "assistant", "Done."),
    msg("a", "2026-11-02T10:00:00.000Z", "user", "Set an alarm | for 6"),
    msg("c", "2026-11-03T09:00:00.000Z", "user", "Hello"),
    msg("e", "2026-11-03T09:01:00.000Z", "assistant", "oops", "error"),
  ];
  it("orders messages, skips errors and keeps one line each", () => {
    const lines = buildJsonl(messages).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.map((l) => l.id).join(",")).toBe("a,b,c");
    expect(lines[0].day).toBe("2026-11-02");
  });
  it("builds an index and readme", () => {
    const p = buildHandoff({ messages, exportedAt: "2026-11-04T00:00:00.000Z" });
    expect(p.messages).toBe(3);
    expect(p.days).toBe(2);
    expect(p.index.includes("| 2026-11-02 | 2 | Set an alarm / for 6 |")).toBe(true);
    expect(p.readme.includes("chats.jsonl")).toBe(true);
    expect(p.memory.includes("Memories")).toBe(true);
  });
});

describe("google bridge helpers", () => {
  it("validates addresses and parses responses", () => {
    expect(isScriptUrl("https://script.google.com/macros/s/AKfycb_abc-123/exec")).toBe(true);
    expect(isScriptUrl("https://evil.example.com/macros/s/abc/exec")).toBe(false);
    expect(parseResponse('{"ok":true,"email":"a@b.c"}').ok).toBe(true);
    expect(parseResponse("<html>sign in</html>").ok).toBe(false);
    expect(parseResponse('{"error":"Wrong secret."}')).toEqual({ ok: false, error: "Wrong secret." });
  });
  it("builds requests and scripts with the secret", () => {
    const token = newToken();
    expect(token.length).toBe(48);
    expect(buildScript(token).includes(`const TOKEN = "${token}"`)).toBe(true);
    expect(JSON.parse(buildRequest("ping", {}, token)).action).toBe("ping");
  });
  it("parses rows safely", () => {
    const r = parseRows('[["a",1],["b",2]]');
    expect(r.ok).toBe(true);
    expect(parseRows("nope").ok).toBe(false);
    expect(parseRows("[]").ok).toBe(false);
  });
  it("gates tools behind the google skill and asks before changes", () => {
    expect(allowedToolsFor(["web"]).includes("google_doc_create")).toBe(false);
    expect(allowedToolsFor(["google"]).includes("google_doc_create")).toBe(true);
    expect(getTool("google_trash")?.confirm).toBe("ask");
    expect(getTool("google_search")?.confirm).toBe("none");
  });
  it("parses drive commands", () => {
    expect(parsePhone("back up to google drive")?.kind).toBe("google_backup_now");
    expect(JSON.stringify(parsePhone("search my google drive for budget"))).toBe('{"kind":"google_search","query":"budget"}');
  });
});
