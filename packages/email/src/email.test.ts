import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  renderTemplate,
  retryDelayMinutes,
  sampleVars,
  templateVariables,
  TEMPLATES,
  unsubscribeToken,
  unsubscribeUrl,
  verifyUnsubscribeToken,
} from "./index";

const render = (body: string, vars: Record<string, string | null | undefined> = {}, subject = "Hi") =>
  renderTemplate({ subject, body }, vars);

describe("renderTemplate", () => {
  it("fills variables in the subject, text and HTML", () => {
    const out = render("Hello {{firstName}}", { firstName: "Asha" }, "For {{firstName}}");
    assert.equal(out.subject, "For Asha");
    assert.match(out.text, /Hello Asha/);
    assert.match(out.html, /Hello Asha/);
  });

  it("escapes people's text in HTML, so it can't inject markup", () => {
    const out = render("Note: {{reason}}", { reason: `<script>alert(1)</script> & "quotes"` });
    assert.doesNotMatch(out.html, /<script>/);
    assert.match(out.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;quotes&quot;/);
    assert.match(out.text, /<script>alert\(1\)<\/script>/, "plain text keeps it as typed");
  });

  it("doesn't read markup inside a variable's value", () => {
    const out = render("{{reason}}", { reason: "**not bold** [x](https://evil.example)" });
    assert.doesNotMatch(out.html, /<strong>/);
    assert.doesNotMatch(out.html, /href="https:\/\/evil\.example\)"/);
  });

  it("keeps {{#x}} sections only when x has a value, and {{^x}} only when it's empty", () => {
    const body = "{{#reason}}Because: {{reason}}{{/reason}}{{^reason}}No reason given.{{/reason}}";
    assert.match(render(body, { reason: "too small" }).text, /Because: too small/);
    assert.doesNotMatch(render(body, { reason: "too small" }).text, /No reason given/);
    assert.match(render(body, { reason: "" }).text, /No reason given\./);
    assert.match(render(body, {}).text, /No reason given\./);
    assert.match(render(body, { reason: "   " }).text, /No reason given\./, "whitespace counts as empty");
  });

  it("renders buttons, links, bold, lists and quotes", () => {
    const out = render(
      "**Hi**\n\n[[Open|{{url}}]]\n\n- one\n- two\n\n> quoted\n\nSee [the docs](https://mergio.in/docs).",
      { url: "https://mergio.in/x?a=1&b=2" },
    );
    assert.match(out.html, /<strong>Hi<\/strong>/);
    assert.match(out.html, /<a href="https:\/\/mergio\.in\/x\?a=1&amp;b=2"[^>]*>Open<\/a>/);
    assert.match(out.html, /<ul[^>]*><li[^>]*>one<\/li><li[^>]*>two<\/li><\/ul>/);
    assert.match(out.html, /<blockquote[^>]*>quoted<\/blockquote>/);
    assert.match(out.html, /<a href="https:\/\/mergio\.in\/docs"[^>]*>the docs<\/a>/);
    assert.match(out.text, /Open: https:\/\/mergio\.in\/x\?a=1&b=2/);
    assert.match(out.text, /the docs \(https:\/\/mergio\.in\/docs\)/);
  });

  it("refuses non-http links, even from a variable", () => {
    const out = render("[[Click|{{url}}]]\n\nAnd [x]({{url}})", { url: "javascript:alert(1)" });
    assert.doesNotMatch(out.html, /href="javascript:/);
    assert.equal(out.html.match(/href="#"/g)?.length, 2, "both the button and the link are neutralised");
  });

  it("makes bare links clickable without nesting links", () => {
    const out = render("Visit https://mergio.in/projects. Or {{url}}", { url: "https://mergio.in/a" });
    assert.match(out.html, /<a href="https:\/\/mergio\.in\/projects"[^>]*>https:\/\/mergio\.in\/projects<\/a>\./);
    assert.match(out.html, /<a href="https:\/\/mergio\.in\/a"[^>]*>https:\/\/mergio\.in\/a<\/a>/);
    assert.doesNotMatch(out.html, /<a [^>]*><a /);
  });

  it("keeps line breaks of multi-line text", () => {
    const out = render("> {{reason}}", { reason: "line one\nline two" });
    assert.match(out.html, /line one<br>line two/);
  });

  it("adds the unsubscribe link and footer note when given", () => {
    const out = renderTemplate(
      { subject: "s", body: "b" },
      {},
      { unsubscribeUrl: "https://mergio.in/unsubscribe?x=1", footerNote: "Because you registered." },
    );
    assert.match(out.html, /href="https:\/\/mergio\.in\/unsubscribe\?x=1"[^>]*>Unsubscribe/);
    assert.match(out.text, /Unsubscribe: https:\/\/mergio\.in\/unsubscribe\?x=1/);
    assert.match(out.html, /Because you registered\./);
    assert.doesNotMatch(render("b").html, /Unsubscribe/, "no link for transactional email");
  });
});

describe("templates", () => {
  it("have unique keys", () => {
    assert.equal(new Set(TEMPLATES.map((t) => t.key)).size, TEMPLATES.length);
  });

  for (const template of TEMPLATES) {
    it(`${template.key}: declares every variable it uses and renders completely`, () => {
      const declared = new Set(template.variables.map((v) => v.name));
      for (const name of templateVariables(template)) {
        assert.ok(declared.has(name), `{{${name}}} is used but not declared`);
      }
      const out = renderTemplate(template, sampleVars(template));
      for (const part of [out.subject, out.text, out.html]) {
        assert.doesNotMatch(part, /\{\{|\}\}|\[\[|\u0001|\u0002/, "no template syntax left over");
      }
      assert.ok(out.subject.length > 3);
    });
  }

  it("project.approved shows the install button only when there's an install link", () => {
    const approved = TEMPLATES.find((t) => t.key === "project.approved")!;
    const vars = sampleVars(approved);
    assert.match(renderTemplate(approved, vars).html, /Install the GitHub App/);
    const without = renderTemplate(approved, { ...vars, installUrl: "" });
    assert.doesNotMatch(without.html, /Install the GitHub App/);
    assert.match(without.text, /We'll email you when it is ready/);
  });

  it("invitations are BULK (unsubscribe link); account emails are TRANSACTIONAL", () => {
    for (const t of TEMPLATES) {
      assert.equal(t.kind, t.key.startsWith("invitation.") ? "BULK" : "TRANSACTIONAL", t.key);
    }
  });
});

describe("unsubscribe links", () => {
  const secret = "test-secret";

  it("verify only for the address they were made for", () => {
    const token = unsubscribeToken("Asha@Example.com", secret);
    assert.ok(verifyUnsubscribeToken("asha@example.com", token, secret), "case-insensitive");
    assert.ok(!verifyUnsubscribeToken("ravi@example.com", token, secret));
    assert.ok(!verifyUnsubscribeToken("asha@example.com", token, "other-secret"));
    assert.ok(!verifyUnsubscribeToken("asha@example.com", "", secret));
    assert.ok(!verifyUnsubscribeToken("asha@example.com", token, ""), "no secret, no unsubscribe");
  });

  it("build a link carrying the address and token", () => {
    const url = new URL(unsubscribeUrl("https://mergio.in/", "Asha@Example.com", secret));
    assert.equal(url.origin + url.pathname, "https://mergio.in/unsubscribe");
    assert.equal(url.searchParams.get("email"), "asha@example.com");
    assert.ok(verifyUnsubscribeToken("asha@example.com", url.searchParams.get("token")!, secret));
  });
});

describe("retryDelayMinutes", () => {
  it("doubles from 1 minute and caps at 6 hours", () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(retryDelayMinutes), [1, 2, 4, 8, 16]);
    assert.equal(retryDelayMinutes(20), 360);
    assert.equal(retryDelayMinutes(0), 1);
  });
});
