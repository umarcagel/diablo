import { describe, expect, it } from "vitest";
import { hasCryptoSecret, redactSecrets } from "../shared/secrets";
import { isSensitive } from "../shared/screenshots";

const PHRASE12 = "abandon ability able about above absent absorb abstract absurd abuse access accident";
const PHRASE24 = Array.from({ length: 2 }, () => PHRASE12).join(" ");

describe("crypto secrets", () => {
  it("spots 12 and 24 word recovery phrases, even numbered or on lines", () => {
    expect(hasCryptoSecret(PHRASE12)).toBe(true);
    expect(hasCryptoSecret(PHRASE24)).toBe(true);
    expect(hasCryptoSecret(PHRASE12.split(" ").map((w, i) => `${i + 1}. ${w}`).join("\n"))).toBe(true);
    expect(hasCryptoSecret("my notes: " + PHRASE12 + " end")).toBe(true);
  });
  it("spots keys and addresses", () => {
    expect(hasCryptoSecret("send to 0x52908400098527886E0F7030069857D2E4169EE7")).toBe(true);
    expect(hasCryptoSecret("key 4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318")).toBe(true);
    expect(hasCryptoSecret("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")).toBe(true);
    expect(hasCryptoSecret("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2")).toBe(true);
    expect(hasCryptoSecret("my seed phrase is in the safe")).toBe(true);
  });
  it("leaves ordinary notes alone", () => {
    expect(hasCryptoSecret("Buy rice, beans and oil for the house today. Call Ada about the solar quote on Friday.")).toBe(false);
    expect(hasCryptoSecret("Meeting at 10am at the office with the team about the new project plan")).toBe(false);
    expect(redactSecrets("Buy rice and beans")).toBe("Buy rice and beans");
  });
  it("hides the secret and keeps the rest", () => {
    const r = redactSecrets("Shopping notes\nwallet: " + PHRASE12 + "\nCall Ada");
    expect(r).toContain("Shopping notes");
    expect(r).toContain("Ada");
    expect(r.includes("abandon")).toBe(false);
    expect(redactSecrets("pay 0x52908400098527886E0F7030069857D2E4169EE7 now").includes("0x5290")).toBe(false);
  });
  it("the screenshot filter skips them too", () => {
    expect(isSensitive(PHRASE12)).toBe(true);
    expect(isSensitive("Pay school fees by 12/03/2026")).toBe(false);
  });
});
