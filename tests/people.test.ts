import { describe, expect, it } from "vitest";
import { hasCode, makeLookup, numberKey, paymentTotals, parseArchive, parseContacts, parseMoney, redactCodes, searchContacts, searchMessages, threadsOf, toArchiveJson, toCsv, toReadableText, toVcf, type Contact, type Sms } from "../shared/people";

const c: Contact[] = [{ id: 1, name: "Aisha Bello", numbers: [{ n: "+234 803 111 2222", t: 2 }], emails: ["a@x.com"] }, { id: 2, name: "Musa", numbers: [{ n: "0701-333-4444", t: 1 }], emails: [] }];
const sms = (a: string, b: string, d: number, t = 1, r = 0): Sms => ({ id: d, a, b, d, t, r });

describe("matching", () => {
  it("treats +234 and 0 forms as the same number", () => {
    expect(numberKey("+2348031112222")).toBe(numberKey("08031112222"));
    expect(numberKey("GTBank")).toBe("gtbank");
    const look = makeLookup(c);
    expect(look("08031112222")).toBe("Aisha Bello");
    expect(look("0999")).toBe(null);
  });
  it("searches contacts by name, email and part of a number", () => {
    expect(searchContacts(c, "aish").length).toBe(1);
    expect(searchContacts(c, "333-4").length).toBe(1);
    expect(searchContacts(c, "").length).toBe(2);
  });
  it("survives broken data", () => {
    expect(parseContacts("nope")).toEqual([]);
    expect(parseContacts('[{"id":1,"name":"A","numbers":[{"n":"1","t":2}],"emails":[]}]').length).toBe(1);
  });
});

describe("messages", () => {
  const look = makeLookup(c);
  const msgs = [sms("+2348031112222", "Meeting Thursday 3pm", 3000), sms("08031112222", "ok", 4000, 2), sms("GTBank", "Credit Alert NGN 25,000.50 from X", 2000)];
  it("groups into threads by person, newest first, counting unread", () => {
    const t = threadsOf(msgs, look);
    expect(t.length).toBe(2);
    expect(t[0].name).toBe("Aisha Bello");
    expect(t[0].count).toBe(2);
    expect(t[0].unread).toBe(1);
  });
  it("searches message text and sender", () => {
    expect(searchMessages(msgs, "thursday", look).length).toBe(1);
    expect(searchMessages(msgs, "", look, { from: "aisha" }).length).toBe(2);
    expect(searchMessages(msgs, "ok", look, { sinceMs: 5000 }).length).toBe(0);
  });
});

describe("privacy and money", () => {
  it("hides one-time codes but not ordinary numbers", () => {
    expect(hasCode("Your OTP is 482913")).toBe(true);
    expect(redactCodes("Your OTP is 482913. Do not share")).toBe("Your OTP is ••••. Do not share");
    expect(redactCodes("Meet at 12345 Main St")).toBe("Meet at 12345 Main St");
  });
  it("reads bank alerts and totals them", () => {
    expect(parseMoney(sms("GTBank", "Credit Alert NGN 25,000.50 from X", 1))).toEqual({ kind: "in", amount: 25000.5, currency: "NGN" });
    expect(parseMoney(sms("GTBank", "Debit of ₦5,000 POS purchase", 1))?.kind).toBe("out");
    expect(parseMoney(sms("08031112222", "Credit NGN 500", 1))).toBe(null);
    expect(parseMoney(sms("GTBank", "Your balance is NGN 100", 1))).toBe(null);
    const t = paymentTotals([sms("GTBank", "Credited NGN 1,000", 10), sms("GTBank", "Debit NGN 400", 11), sms("GTBank", "Credited NGN 9", 1)], 5);
    expect(t).toEqual([{ currency: "NGN", in: 1000, out: 400, countIn: 1, countOut: 1 }]);
  });
});

describe("backup files", () => {
  it("makes a vcf with each contact", () => {
    const v = toVcf(c);
    expect(v.match(/BEGIN:VCARD/g)?.length).toBe(2);
    expect(v).toContain("FN:Aisha Bello");
    expect(v).toContain("TEL;TYPE=CELL:+234 803 111 2222");
    expect(v).toContain("EMAIL:a@x.com");
  });
  it("round-trips the message archive and rejects other files", () => {
    const msgs = [sms("08031112222", "hi, \"there\"", 1000, 2)];
    const back = parseArchive(toArchiveJson(msgs));
    expect(back?.[0].b).toBe('hi, "there"');
    expect(parseArchive("{}")).toBe(null);
    expect(parseArchive("junk")).toBe(null);
  });
  it("writes readable text and csv", () => {
    const look = makeLookup(c);
    const msgs = [sms("08031112222", "hi", 1000, 2)];
    expect(toReadableText(msgs, look)).toContain("Aisha Bello");
    expect(toReadableText(msgs, look)).toContain("Me: hi");
    expect(toCsv(msgs, look)).toContain('"Aisha Bello"');
  });
});
