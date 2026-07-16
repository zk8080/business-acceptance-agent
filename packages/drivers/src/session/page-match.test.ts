import { describe, expect, it } from "vitest";
import {
  findMatchingPages,
  hasPageCriteria,
  pageMatches,
} from "./page-match.js";

describe("pageMatches", () => {
  it("matches urlIncludes", () => {
    expect(
      pageMatches(
        { url: "https://app.example.com/hotline/list", title: "热线" },
        { urlIncludes: ["/hotline"] },
      ),
    ).toBe(true);
  });

  it("requires both url and title when both provided", () => {
    expect(
      pageMatches(
        { url: "https://app.example.com/hotline", title: "工作台" },
        { urlIncludes: ["/hotline"], titleIncludes: ["热线"] },
      ),
    ).toBe(false);
    expect(
      pageMatches(
        { url: "https://app.example.com/hotline", title: "热线管理" },
        { urlIncludes: ["/hotline"], titleIncludes: ["热线"] },
      ),
    ).toBe(true);
  });

  it("finds first matches in list", () => {
    const pages = [
      { index: 0, url: "chrome://newtab", title: "New Tab" },
      { index: 1, url: "https://app.example.com/x", title: "业务" },
    ];
    expect(findMatchingPages(pages, { urlIncludes: ["app.example.com"] })).toEqual([
      pages[1],
    ]);
  });

  it("hasPageCriteria", () => {
    expect(hasPageCriteria({})).toBe(false);
    expect(hasPageCriteria({ urlIncludes: [" "] })).toBe(false);
    expect(hasPageCriteria({ urlIncludes: ["/a"] })).toBe(true);
  });
});
