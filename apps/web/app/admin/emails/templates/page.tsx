import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { listTemplates } from "@/lib/email-admin";
import { formatDate } from "@/lib/format";
import { EmailTabs } from "../tabs";

export const metadata: Metadata = { title: "Email templates — Mergio" };

const GROUPS = [
  { title: "Projects", prefix: "project." },
  { title: "Registrations", prefix: "welcome." },
  { title: "Reviews of mentors and maintainers", prefix: "registration." },
  { title: "Maintainer invitations", prefix: "invitation." },
];

export default async function TemplatesPage() {
  await requireAdmin();
  const templates = await listTemplates();

  return (
    <div className="w-full">
      <EmailTabs
        current="Templates"
        intro="The text of every automatic email. Edit a template to change what people receive from now on; Reset brings back the original."
      />
      {GROUPS.map((group) => (
        <section key={group.prefix} className="panel mt-6 p-6">
          <h2 className="m-0 text-lg font-semibold">{group.title}</h2>
          <ul className="m-0 mt-3 list-none p-0">
            {templates
              .filter(({ definition }) => definition.key.startsWith(group.prefix))
              .map(({ definition, custom }) => (
                <li key={definition.key} className="border-b border-(color:--border) py-3 last:border-b-0 last:pb-0">
                  <Link href={`/admin/emails/templates/${definition.key}`} className="group block">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium group-hover:text-(color:--ice)">{definition.name}</span>
                      {custom && custom.enabled && (
                        <span className="rounded-full border border-(color:--ice) px-2 py-0.5 font-mono text-[11px] text-(color:--ice) uppercase">
                          edited
                        </span>
                      )}
                      {custom && !custom.enabled && (
                        <span className="rounded-full border border-[#E5484D]/60 px-2 py-0.5 font-mono text-[11px] text-[#E5484D] uppercase">
                          off
                        </span>
                      )}
                    </div>
                    <p className="m-0 mt-1 text-sm text-(color:--dim)">
                      {definition.description}
                      {custom ? ` Edited ${formatDate(custom.updatedAt)}${custom.updatedBy ? ` by ${custom.updatedBy.name}` : ""}.` : ""}
                    </p>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
