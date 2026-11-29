import { describe, expect, it } from "vitest";
import { parseDeleteAccountArgs } from "./args";

describe("parseDeleteAccountArgs", () => {
  it("--email だけなら確認だけの扱いになる", () => {
    expect(parseDeleteAccountArgs(["--email", "a@example.com"])).toEqual({
      email: "a@example.com",
      yes: false,
    });
  });

  it("--yes を付けると実際に消す扱いになる", () => {
    expect(parseDeleteAccountArgs(["--yes", "--email=a@example.com"])).toEqual({
      email: "a@example.com",
      yes: true,
    });
  });

  it("前後の空白は取る", () => {
    expect(parseDeleteAccountArgs(["--email", " a@example.com "]).email).toBe("a@example.com");
  });

  it.each([
    [[], "--email"],
    [["--email"], "--email に値がありません"],
    [["--email", "not-an-email"], "--email"],
    [["--email", "a@example.com", "--email", "b@example.com"], "1回だけ"],
    [["--email", "a@example.com", "--yes=no"], "--yes"],
    [["--email", "a@example.com", "--force"], "不明なオプション"],
    [["a@example.com"], "不明な引数"],
  ])("おかしな引数は失敗する %#", (args, message) => {
    expect(() => parseDeleteAccountArgs(args)).toThrow(message);
  });
});
