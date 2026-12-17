import { describe, expect, it } from "vitest";
import robots from "./robots";
import sitemap from "./sitemap";

describe("SEO metadata routes", () => {
  it("robots permite / e bloqueia /dashadmin e /api/", () => {
    const res = robots();
    expect(res.rules).toMatchObject({
      userAgent: "*",
      allow: "/",
      disallow: ["/dashadmin", "/api/"],
    });
    expect(res.sitemap).toMatch(/\/sitemap\.xml$/);
  });

  it("sitemap lista /, /login e /cadastro", () => {
    const entries = sitemap();
    const urls = entries.map((e) => new URL(e.url).pathname);
    expect(urls).toEqual(["/", "/login", "/cadastro"]);
  });
});
