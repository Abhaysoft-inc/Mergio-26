import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Section } from "@/components/app/ui";
import { Icon } from "@/components/landing/icon";
import { requireUser } from "@/lib/dal";
import { roleInfo } from "@/lib/registration";
import { ContactForm } from "./contact-form";

export const metadata: Metadata = {
  title: "My profile — Mergio",
};

const statusStyle = {
  APPROVED: { label: "Approved", color: "text-(color:--green)" },
  PENDING: { label: "Under review", color: "text-(color:--gold)" },
  REJECTED: { label: "Not approved", color: "text-[#E5484D]" },
} as const;

// "https://github.com/owner/repo/" -> "owner/repo"
const repoLabel = (url: string) =>
  url.replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "");

export default async function ProfilePage() {
  const user = await requireUser();
  const [profile, registrations] = await Promise.all([
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: {
        college: true,
        graduationYear: true,
        phone: true,
        discord: true,
      },
    }),
    prisma.registration.findMany({
      where: { userId: user.id },
      select: { id: true, role: true, status: true, repoUrl: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const details = [
    {
      label: "GitHub",
      value: user.githubLogin ? `@${user.githubLogin}` : null,
    },
    { label: "Email", value: user.email },
    { label: "College", value: profile?.college },
    { label: "Graduation year", value: profile?.graduationYear },
    { label: "Phone", value: profile?.phone },
    { label: "Discord", value: profile?.discord },
  ];

  return (
    <>
      <PageHeader
        title="My profile"
        description="Your account details and the roles you hold this season."
        actions={
          <Link className="btn btn-ghost btn-sm" href="/notifications">
            <Icon name="bell" size={15} /> Notification preferences
          </Link>
        }
      />

      <section className="panel panel-featured mb-4 flex flex-wrap items-center gap-5 px-6 py-6">
        <div className="size-[72px] flex-none rounded-full bg-[conic-gradient(from_200deg,var(--ice),var(--violet),var(--ice))] p-[3px] shadow-[0_0_28px_-6px_var(--ice-glow)]">
          {user.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote GitHub avatar, no loader configured
            <img
              src={user.image}
              alt=""
              width={72}
              height={72}
              className="size-full rounded-full border-[3px] border-(color:--bg) object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="grid size-full place-items-center rounded-full border-[3px] border-(color:--bg) bg-(color:--surface-2) text-2xl font-semibold"
            >
              {user.name.slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-2xl leading-tight font-semibold tracking-tight break-words">
            {user.name}
          </h2>
          <p className="mt-1 mb-0 inline-flex items-center gap-1.5 font-mono text-sm text-(color:--dim)">
            <Icon name="github" size={15} className="text-(color:--ice)" />
            {user.githubLogin ? (
              <a
                href={`https://github.com/${user.githubLogin}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-(color:--ice)"
              >
                @{user.githubLogin}
              </a>
            ) : (
              "GitHub username unavailable"
            )}
          </p>
        </div>
        {registrations.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {registrations.map((registration) => (
              <li
                key={registration.id}
                className="inline-flex items-center gap-2 rounded-full border border-(color:--border-strong) bg-(color:--ice-faint) py-1 pr-3 pl-3.5 text-sm"
              >
                <span className="font-medium">
                  {roleInfo[registration.role].label}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wide uppercase ${statusStyle[registration.status].color}`}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {statusStyle[registration.status].label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {profile ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Section title="Details" icon="mentor">
            <dl className="m-0">
              {details.map(({ label, value }) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-6 border-b border-(color:--panel-border) py-3 first:pt-0 last:border-b-0 last:pb-0"
                >
                  <dt className="text-sm text-(color:--muted)">{label}</dt>
                  <dd className="m-0 text-right font-medium break-words">
                    {value || (
                      <span className="text-(color:--dim)">Not added</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <ContactForm phone={profile.phone} discord={profile.discord} />
          </Section>

          <Section title="Roles" icon="award">
            {registrations.length > 0 ? (
              <ul className="m-0 list-none p-0">
                {registrations.map((registration) => (
                  <li
                    key={registration.id}
                    className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-(color:--panel-border) py-3 first:pt-0 last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="m-0 font-medium">
                        {roleInfo[registration.role].label}
                      </p>
                      {registration.repoUrl && (
                        <a
                          href={registration.repoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 block truncate font-mono text-[13px] text-(color:--ice) hover:underline"
                        >
                          {repoLabel(registration.repoUrl)}
                        </a>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wide uppercase ${statusStyle[registration.status].color}`}
                    >
                      <span className="size-1.5 rounded-full bg-current" />
                      {statusStyle[registration.status].label}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-(color:--muted)">No roles yet.</p>
            )}
            <Link
              href="/register"
              className="mt-4 inline-block text-sm font-medium text-(color:--ice) hover:underline"
            >
              Add another role →
            </Link>
          </Section>
        </div>
      ) : (
        <section className="panel">
          <EmptyState
            animal="fox"
            title="Nothing here yet"
            action={
              <Link className="btn btn-primary btn-sm" href="/register">
                Register
              </Link>
            }
          >
            Register and your details will show up here.
          </EmptyState>
        </section>
      )}
    </>
  );
}
