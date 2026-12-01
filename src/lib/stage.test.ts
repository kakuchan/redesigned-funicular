import { describe, expect, it } from "vitest";
import { isTestStage } from "./stage";

describe("isTestStage", () => {
  it("test のときだけ試験版になる", () => {
    expect(isTestStage("test")).toBe(true);
  });

  it("未設定やほかの値では試験版にならない", () => {
    expect(isTestStage(undefined)).toBe(false);
    expect(isTestStage("")).toBe(false);
    expect(isTestStage("production")).toBe(false);
  });
});
