import { getTemplateDefinition } from "@repo/email";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { requireAdmin } from "@/lib/dal";
import { loadTemplate, previewTemplate } from "@/lib/email-admin";
import { TemplateEditor } from "./template-editor";

export const metadata: Metadata = { title: "Edit email template — Mergio" };

export default async function TemplatePage({ params }: { params: Promise<{ key: string }> }) {
  await requireAdmin();
  const { key } = await params;
  const definition = getTemplateDefinition(key);
  if (!definition) notFound();
  const template = await loadTemplate(prisma, key);

  return (
    <div className="w-full">
      <Link href="/admin/emails/templates" className="text-sm text-(color:--muted) hover:text-(color:--text)">
        ← Templates
      </Link>
      <h1 className="mt-3 mb-0 text-3xl font-semibold tracking-tight">{definition.name}</h1>
      <p className="mt-2 max-w-2xl text-(color:--muted)">
        {definition.description}{" "}
        {definition.kind === "BULK"
          ? "It carries an unsubscribe link, and isn't sent to addresses that unsubscribed."
          : "It is always sent: it's about the person's own account or project."}
      </p>
      <TemplateEditor
        templateKey={key}
        initial={{ subject: template.subject, body: template.body, enabled: template.enabled }}
        defaults={{ subject: definition.subject, body: definition.body }}
        customized={template.customized}
        variables={definition.variables}
        initialPreview={previewTemplate(key, template)!}
      />
    </div>
  );
}
