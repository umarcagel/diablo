import { describe, expect, it } from "vitest";
import { base64ToBytes, extractLegacyText, isLegacyOffice } from "../shared/legacy-text";

const wide = (s: string): number[] => [...s].flatMap((c) => [c.charCodeAt(0), 0]);
const narrow = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const junk = [0x01, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00, 0x03, 0x00];

describe("older Office files", () => {
  it("recognises the old extensions", () => {
    expect(isLegacyOffice("Report.DOC")).toBe(true);
    expect(isLegacyOffice("budget.xls")).toBe(true);
    expect(isLegacyOffice("deck.ppt")).toBe(true);
    expect(isLegacyOffice("a.docx")).toBe(false);
  });
  it("finds text kept as one byte or two bytes per letter, in order", () => {
    const bytes = new Uint8Array([...junk, ...narrow("Dear Sir, please find the invoice attached."), ...junk, ...wide("Payment is due on the thirtieth of June."), ...junk]);
    expect(extractLegacyText(bytes)).toEqual(["Dear Sir, please find the invoice attached.", "Payment is due on the thirtieth of June."]);
  });
  it("splits paragraphs on Word's carriage return and drops housekeeping noise", () => {
    const bytes = new Uint8Array([...junk, ...narrow("First paragraph of the letter\rSecond paragraph of the letter"), ...junk, ...narrow("Microsoft Office Word document"), ...junk, ...narrow("Times New Roman"), ...junk, ...narrow("1234567890 !!! ###")]);
    expect(extractLegacyText(bytes)).toEqual(["First paragraph of the letter", "Second paragraph of the letter"]);
  });
  it("returns nothing for a file with no text, and does not repeat a line", () => {
    expect(extractLegacyText(new Uint8Array(junk))).toEqual([]);
    const twice = new Uint8Array([...narrow("Same line twice here"), 0x00, ...narrow("Same line twice here")]);
    expect(extractLegacyText(twice)).toEqual(["Same line twice here"]);
  });
  it("decodes base64", () => {
    expect(Array.from(base64ToBytes("SGVsbG8="))).toEqual([72, 101, 108, 108, 111]);
    expect(Array.from(base64ToBytes("SGk"))).toEqual([72, 105]);
  });
});
