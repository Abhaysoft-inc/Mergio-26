// Renders an email template into a subject, a plain-text body and an HTML body.
//
// Template syntax (what organizers see and edit in the admin panel, /emails/templates):
//   {{name}}                       a variable; in HTML it is escaped, so people's text is safe
//   {{#name}} ... {{/name}}        shown only when the variable has a value
//   {{^name}} ... {{/name}}        shown only when it is empty
//   **bold**   [link text](https://...)   bare https://... links
//   > quoted line                  a highlighted block (e.g. a reviewer's note)
//   - list item
//   [[Button text|https://...]]    a button, on a line of its own
//   A blank line starts a new paragraph.

export type TemplateSource = { subject: string; body: string };
export type TemplateVars = Record<string, string | number | null | undefined>;
export type RenderedEmail = { subject: string; text: string; html: string };
export type RenderOptions = {
  /** One-click unsubscribe link, shown in the footer (announcements, invitations). */
  unsubscribeUrl?: string | null;
  /** Why the person gets this email, shown in the footer. */
  footerNote?: string | null;
};

const SECTION = /\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g;
const VARIABLE = /\{\{\s*(\w+)\s*\}\}/g;
// Placeholders stand in for variables while the template's own markup is converted, so a
// person's text is never read as markup.
const OPEN = "\u0001";
const CLOSE = "\u0002";
const PLACEHOLDER = new RegExp(`${OPEN}(\\w+)${CLOSE}`, "g");

const value = (vars: TemplateVars, name: string) => {
  const raw = vars[name];
  return raw === null || raw === undefined ? "" : String(raw);
};

/** Keeps or drops {{#x}}/{{^x}} sections, innermost first. */
function applySections(source: string, vars: TemplateVars) {
  let current = source;
  for (let pass = 0; pass < 10; pass += 1) {
    const next = current.replace(SECTION, (_match, kind: string, name: string, inner: string) => {
      const present = value(vars, name).trim() !== "";
      return (kind === "#") === present ? inner : "";
    });
    if (next === current) break;
    current = next;
  }
  return current;
}

/** The variable names a template uses (for the editor's warnings). */
export function templateVariables(source: TemplateSource) {
  const names = new Set<string>();
  for (const text of [source.subject, source.body]) {
    for (const match of text.matchAll(VARIABLE)) names.add(match[1]!);
    for (const match of text.matchAll(/\{\{[#^/](\w+)\}\}/g)) names.add(match[1]!);
  }
  return [...names];
}

export function escapeHtml(input: string) {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const safeHref = (href: string) => (/^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : "#");

const URL_IN_TEXT = /https?:\/\/[^\s<]+[^\s<.,;:!?)]/g;

/** Makes bare links clickable, outside tags and existing links only. */
const autolink = (html: string) =>
  html
    .split(/(<a\b[\s\S]*?<\/a>|<[^>]+>)/g)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(URL_IN_TEXT, (url) => `<a href="${url}" style="color:#1f6fd1">${url}</a>`),
    )
    .join("");

function inlineHtml(escaped: string) {
  return autolink(
    escaped
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(
        /\[([^\]]+)\]\(([^)\s]+)\)/g,
        (_m, label: string, href: string) => `<a href="${href}" style="color:#1f6fd1">${label}</a>`,
      ),
  );
}

const BUTTON = /^\[\[([^|\]]+)\|([^\]]+)\]\]$/;

function blocksToHtml(source: string) {
  const blocks = source
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim());
      const button = block.match(BUTTON);
      if (button) {
        return `<p style="margin:0 0 20px"><a href="${escapeHtml(button[2]!.trim())}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#0e1726;color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(button[1]!.trim())}</a></p>`;
      }
      if (lines.every((line) => line.startsWith(">"))) {
        const inner = lines.map((line) => inlineHtml(escapeHtml(line.replace(/^>\s?/, "")))).join("<br>");
        return `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #8ccbff;background:#f4f8fc;color:#0e1726">${inner}</blockquote>`;
      }
      if (lines.every((line) => /^[-*]\s+/.test(line))) {
        const items = lines
          .map((line) => `<li style="margin:0 0 6px">${inlineHtml(escapeHtml(line.replace(/^[-*]\s+/, "")))}</li>`)
          .join("");
        return `<ul style="margin:0 0 16px;padding-left:20px">${items}</ul>`;
      }
      return `<p style="margin:0 0 16px">${lines.map((line) => inlineHtml(escapeHtml(line))).join("<br>")}</p>`;
    })
    .join("\n");
}

function blocksToText(source: string) {
  return source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const button = line.trim().match(BUTTON);
      if (button) return `${button[1]!.trim()}: ${button[2]!.trim()}`;
      return line
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) =>
          label === href ? href : `${label} (${href})`,
        );
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function layout(content: string, options: RenderOptions) {
  const footer = [
    options.footerNote ? escapeHtml(options.footerNote) : null,
    options.unsubscribeUrl
      ? `<a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#5d6a7c">Unsubscribe</a> from these emails.`
      : null,
  ]
    .filter(Boolean)
    .join("<br>");
  return [
    `<!doctype html><html><body style="margin:0;padding:0;background:#f4f8fc">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f8fc;padding:24px 12px">`,
    `<tr><td align="center">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #dbe5f0">`,
    `<tr><td style="padding:22px 28px 0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;font-weight:700;color:#0e1726">&#10052; Mergio</td></tr>`,
    `<tr><td style="padding:18px 28px 8px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#0e1726">${content}</td></tr>`,
    `</table>`,
    footer
      ? `<p style="max-width:560px;margin:14px auto 0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:12px;line-height:1.5;color:#5d6a7c">${footer}</p>`
      : "",
    `</td></tr></table></body></html>`,
  ].join("");
}

/** Renders a template with these variables. Unknown variables render as empty text. */
export function renderTemplate(
  source: TemplateSource,
  vars: TemplateVars,
  options: RenderOptions = {},
): RenderedEmail {
  const subject = applySections(source.subject, vars)
    .replace(VARIABLE, (_m, name: string) => value(vars, name))
    .replace(/\s+/g, " ")
    .trim();

  const body = applySections(source.body, vars);

  const text = [
    blocksToText(body.replace(VARIABLE, (_m, name: string) => value(vars, name))),
    "",
    "—",
    "Mergio",
    ...(options.footerNote ? [options.footerNote] : []),
    ...(options.unsubscribeUrl ? [`Unsubscribe: ${options.unsubscribeUrl}`] : []),
  ].join("\n");

  // HTML: convert the template's markup with placeholders, then put the values in. Inside an
  // href a value is only escaped (and must be http(s)/mailto); elsewhere it is escaped, its line
  // breaks are kept and its links made clickable.
  const marked = blocksToHtml(body.replace(VARIABLE, (_m, name: string) => `${OPEN}${name}${CLOSE}`));
  const withHrefs = marked.replace(/href="([^"]*)"/g, (_m, href: string) => {
    const filled = href.replace(PLACEHOLDER, (_p, name: string) => value(vars, name));
    return `href="${escapeHtml(safeHref(filled.replace(/&amp;/g, "&")))}"`;
  });
  const html = withHrefs
    .split(/(<a\b[\s\S]*?<\/a>)/g)
    .map((part, index) =>
      part.replace(PLACEHOLDER, (_p, name: string) => {
        const escaped = escapeHtml(value(vars, name));
        // Inside a link's text: escaped only. Elsewhere: clickable links and kept line breaks.
        return index % 2 === 1 ? escaped : autolink(escaped).replace(/\n/g, "<br>");
      }),
    )
    .join("");

  return { subject, text, html: layout(html, options) };
}
