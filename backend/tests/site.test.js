// Static checks on the shipped site (SEO / OG / a11y / legal). These verify markup exists — not rendered behaviour.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "fs";
const html = fs.readFileSync("public/index.html", "utf-8");
test("SEO + Open Graph + favicon tags", () => {
  for (const re of [/<html lang="en"/, /<title>[^<]{10,70}<\/title>/, /name="description" content="[^"]{50,}/, /rel="canonical"/, /property="og:title"/, /property="og:image"/, /name="twitter:card"/, /rel="icon"/, /application\/ld\+json/, /name="viewport"/])
    assert.match(html, re, String(re));
});
test("a11y: skip link, labels linked, alerts, reduced motion, keyboard ball", () => {
  assert.match(html, /class="skip-link"/); assert.match(html, /<label for="loginEmail"/); assert.match(html, /role="alert"/);
  assert.match(html, /prefers-reduced-motion/); assert.match(html, /id="baseball"[^>]*tabindex="0"/);
});
test("legal pages, consent notice, footer links", () => {
  assert.match(html, /href="\/privacy"/); assert.match(html, /href="\/terms"/); assert.match(html, /id="consent"/);
  for (const f of ["privacy", "terms", "404"]) assert.ok(fs.existsSync(`public/${f}.html`));
});
test("discovery files + images exist", () => { for (const f of ["robots.txt", "sitemap.xml", "favicon.svg", "og-image.png", "apple-touch-icon.png"]) assert.ok(fs.existsSync(`public/${f}`), f); });
test("no hardcoded localhost API in production path & no secrets in repo files", () => {
  assert.match(html, /: "\/api";/);
  for (const f of ["server.js", "auth.js", "db.js", "routes/auth.js", "public/index.html"]) assert.ok(!/sk-[A-Za-z0-9_-]{20,}/.test(fs.readFileSync(f, "utf-8")), f);
});
test("placeholders flagged for launch", () => { assert.match(html, /YOUR-DOMAIN\.com/); /* reminder: replace before go-live */ });
