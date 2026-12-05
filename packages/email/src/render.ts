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
        return `<p style="margin:4px 0 22px"><a href="${escapeHtml(button[2]!.trim())}" style="display:inline-block;padding:13px 24px;border-radius:10px;background:#2556c4;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px">${escapeHtml(button[1]!.trim())}</a></p>`;
      }
      if (lines.every((line) => line.startsWith(">"))) {
        const inner = lines.map((line) => inlineHtml(escapeHtml(line.replace(/^>\s?/, "")))).join("<br>");
        return `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #8ccbff;background:#f4f8fc;color:#14213d;border-radius:0 8px 8px 0">${inner}</blockquote>`;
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

// Logos are hosted images (Gmail blocks embedded ones): apps/web/public/email, always from the
// live site so emails sent from anywhere show them.
const EMAIL_ASSETS = "https://mergio.in/email";
const FONT = "font-family:'Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";

function layout(content: string, options: RenderOptions) {
  const footer = [
    options.footerNote ? escapeHtml(options.footerNote) : null,
    options.unsubscribeUrl
      ? `<a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#5d6a7c;text-decoration:underline">Unsubscribe</a> from these emails.`
      : null,
  ]
    .filter(Boolean)
    .join("<br>");
  // Tables and inline styles only: email clients ignore most CSS. Colours have bgcolor fallbacks
  // for clients that drop gradients.
  return [
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">`,
    // On phones the header keeps just Mergio (the GDG logo is also in the footer).
    `<style>@media only screen and (max-width:480px){ .m-hide{display:none!important;width:0!important;max-height:0!important;overflow:hidden!important}.m-pad{padding-left:20px!important;padding-right:20px!important} }</style></head>`,
    `<body style="margin:0;padding:0;background:#eef3fa">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef3fa" style="background:#eef3fa;padding:28px 12px">`,
    `<tr><td align="center">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">`,
    // header: Mergio on the left, GDG On Campus KNIT on the right
    `<tr><td bgcolor="#0b1530" style="background:#0b1530;background-image:linear-gradient(135deg,#0b1530 0%,#132b5e 60%,#1f4fa8 100%);border-radius:16px 16px 0 0;padding:22px 26px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`,
    `<td valign="middle" style="${FONT}">`,
    `<table role="presentation" cellpadding="0" cellspacing="0"><tr>`,
    `<td valign="middle" style="padding-right:12px"><img src="${EMAIL_ASSETS}/mergio-logo.png" width="44" height="52" alt="" style="display:block;border:0"></td>`,
    `<td valign="middle" style="${FONT}"><div style="font-size:24px;line-height:26px;font-weight:800;letter-spacing:-0.5px;color:#ffffff">MERGIO</div>`,
    `<div style="font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.5px;color:#8ccbff;text-transform:uppercase;white-space:nowrap">Open source &middot; Winter &rsquo;26</div></td>`,
    `</tr></table></td>`,
    `<td valign="middle" align="right" class="m-hide"><img src="${EMAIL_ASSETS}/gdg-white.png" width="168" height="30" alt="Google Developer Groups On Campus KNIT" style="display:block;border:0;margin-left:auto"></td>`,
    `</tr></table></td></tr>`,
    // accent line
    `<tr><td bgcolor="#8ccbff" style="height:3px;line-height:3px;font-size:0;background:#8ccbff;background-image:linear-gradient(90deg,#46d2be,#8ccbff,#9678ff)">&nbsp;</td></tr>`,
    // body
    `<tr><td bgcolor="#ffffff" class="m-pad" style="background:#ffffff;padding:30px 30px 14px;${FONT};font-size:15px;line-height:1.65;color:#14213d">${content}</td></tr>`,
    // card footer
    `<tr><td bgcolor="#ffffff" class="m-pad" style="background:#ffffff;border-radius:0 0 16px 16px;padding:0 30px 24px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid #e3eaf4;padding-top:16px;${FONT};font-size:12px;line-height:1.6;color:#5d6a7c">`,
    `<a href="https://mergio.in" style="color:#2556c4;font-weight:700;text-decoration:none">mergio.in</a>`,
    ` &nbsp;&middot;&nbsp; <a href="https://www.instagram.com/gdgoncampusknitsul" style="color:#5d6a7c;text-decoration:none">Instagram</a>`,
    ` &nbsp;&middot;&nbsp; A free, month-long open-source program for students`,
    `</td></tr></table></td></tr>`,
    // organized by
    `<tr><td align="center" style="padding:22px 12px 0;${FONT};font-size:11px;letter-spacing:2px;color:#7a8aa6;text-transform:uppercase">Organized by</td></tr>`,
    `<tr><td align="center" style="padding:8px 12px 0"><img src="${EMAIL_ASSETS}/gdg-color.png" width="200" height="36" alt="Google Developer Groups On Campus KNIT" style="display:block;border:0"></td></tr>`,
    footer
      ? `<tr><td align="center" style="padding:16px 18px 0;${FONT};font-size:12px;line-height:1.6;color:#5d6a7c">${footer}</td></tr>`
      : "",
    `</table>`,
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
    "Mergio · mergio.in · organized by Google Developer Groups On Campus KNIT",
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
