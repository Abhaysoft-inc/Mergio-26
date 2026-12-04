// All copy for the landing page. Values in [brackets] are placeholders until they are finalised.

import type { IconName } from "@/components/landing/icon";

export const links = {
  register: "/register",
  // Asks people to register as a maintainer first if they haven't.
  submitProject: "/projects/new",
  projects: "/projects",
  leaderboard: "/leaderboard",
  announcements: "/announcements",
  mentor: "/register?role=mentor",
  maintainerGuide: "#",
  sponsor: "#",
  discord: "#",
  rules: "#",
  codeOfConduct: "#",
  instagram: "#",
  linkedin: "#",
};

/** Who is looking at the landing page. Set by the page from the session (getViewer in lib/dal.ts). */
export type Viewer = "signed-out" | "unregistered" | "registered";

/**
 * Where the landing page's "join" buttons lead. Registered people go to their dashboard
 * instead of being asked to register again; people who signed in but never finished the form
 * are sent back to it.
 */
export function accountLink(viewer: Viewer) {
  switch (viewer) {
    case "registered":
      return { href: "/dashboard", label: "Dashboard", long: "Go to your dashboard", icon: "chart" as const };
    case "unregistered":
      // Short label: it has to fit the header pill on a 360px phone.
      return { href: links.register, label: "Finish sign-up", long: "Finish your registration", icon: "github" as const };
    case "signed-out":
      return { href: links.register, label: "Register", long: "Register with GitHub", icon: "github" as const };
  }
}

// Season dates, at midnight IST. The hero, the call to action, the FAQ and the timeline follow
// them, so the site switches on its own when registration opens and the season starts.
const ist = (day: string) => new Date(`${day}T00:00:00+05:30`);

export const seasonDates = {
  /** Registration opens for contributors, maintainers and mentors. */
  registrationsOpen: ist("2026-12-12"),
  /** The contribution month: 1 February up to and including 1 March. */
  contributionsStart: ist("2027-02-01"),
  contributionsEnd: ist("2027-03-02"),
};

/** Whether registration has opened (12 December 2026, IST). */
export function registrationsAreOpen(now = new Date()) {
  return now >= seasonDates.registrationsOpen;
}

/** Every section on the landing page, in order (the footer lists them all). */
export const sectionLinks = [
  { id: "about", label: "About" },
  { id: "how", label: "How it works" },
  { id: "scoring", label: "Scoring" },
  { id: "timeline", label: "Timeline" },
  { id: "prizes", label: "Prizes" },
  { id: "faq", label: "FAQ" },
] as const;

/** The header's section links: About and How it works sit right below the hero, so they're left out
 * to keep the bar short. */
export const navItems = sectionLinks.filter(({ id }) => id !== "about" && id !== "how");

export const heroHighlights = [
  "One month",
  "Free to join",
  "Open to everyone",
  "Beginner friendly",
];

// Kept deliberately short: the hero, Scoring and Maintainers sections carry the detail.
export const about = {
  stats: [
    { value: "1 month", label: "of open source", icon: "calendar" as const },
    {
      value: "Unlimited",
      label: "projects to pick from",
      icon: "repo" as const,
    },
    { value: "48 h", label: "review turnaround", icon: "clock" as const },
    { value: "100%", label: "get a certificate", icon: "award" as const },
  ],
  roles: [
    {
      who: "Students",
      cta: "Register",
      href: links.register,
      icon: "pr" as const,
      // Follows accountLink(): becomes "Dashboard" once registered.
      account: true,
    },
    {
      who: "Maintainers",
      cta: "Submit a project",
      href: links.submitProject,
      icon: "repo" as const,
    },
    {
      who: "Mentors",
      cta: "Become a mentor",
      href: links.mentor,
      icon: "mentor" as const,
    },
  ],
};

export const steps = [
  {
    title: "Register with GitHub",
    body: "Sign in once. Your contributions are tracked automatically.",
    icon: "github" as const,
  },
  {
    title: "Choose a project",
    body: "Pick a repository that matches your skills.",
    icon: "repo" as const,
  },
  {
    title: "Solve an issue",
    body: "Grab a labelled issue and open a pull request, with mentors to help.",
    icon: "issue" as const,
  },
  {
    title: "Get merged",
    body: "Points land on your profile the moment it's merged.",
    icon: "merge" as const,
  },
];

// Levels are shown as ski runs: `run` picks the difficulty marker (green circle, blue square, diamond).
export const levels = [
  {
    level: "Level 1",
    tier: "Easy",
    run: "circle",
    points: 10,
    body: "Documentation, typo fixes, small UI fixes and tests.",
  },
  {
    level: "Level 2",
    tier: "Intermediate",
    run: "square",
    points: 25,
    body: "Bug fixes, small features and refactoring.",
  },
  {
    level: "Level 3",
    tier: "Expert",
    run: "diamond",
    points: 45,
    body: "Major features, performance and architecture work.",
  },
];

export const rules = [
  "Only merged pull requests count",
  "Approved repositories only",
  "Up to 2 assigned issues at a time",
  "Spam leads to disqualification",
];

// Sample rows for the leaderboard preview in Scoring. Illustrative only, labelled "Sample" in the UI.
export const leaderboardPreview = {
  tabs: ["Overall", "Weekly", "College", "First-timers"],
  rows: [
    { handle: "aurora-dev", merged: 14, points: 420 },
    { handle: "pinecone", merged: 12, points: 385 },
    { handle: "frostbyte", merged: 11, points: 340 },
    { handle: "you", merged: 9, points: 295, gained: 25 },
    { handle: "icicle-js", merged: 10, points: 270 },
  ] as { handle: string; merged: number; points: number; gained?: number }[],
};

// Sample issues for the repository mock in the Maintainers section.
export const repoPreview = {
  name: "your-org/your-project",
  openIssues: 12,
  pullRequests: 4,
  issues: [
    {
      title: "Fix broken link in the setup guide",
      labels: ["mergio:level-1", "good first issue"],
      assignee: "icicle-js",
    },
    {
      title: "Add keyboard shortcuts to the editor",
      labels: ["mergio:level-2"],
      assignee: "pinecone",
    },
    {
      title: "Cache API responses on the client",
      labels: ["mergio:level-3"],
      assignee: "aurora-dev",
    },
    {
      title: "Improve README badges",
      labels: ["mergio:level-1"],
      assignee: "frostbyte",
      merged: true,
    },
  ] as {
    title: string;
    labels: string[];
    assignee: string;
    merged?: boolean;
  }[],
};

// Each stage runs from `start` until `end` (exclusive; no end = still going). Its state follows
// the date: done, active (several can run at once) or upcoming. `when` is the date shown.
type Stage = {
  title: string;
  body: string;
  icon: IconName;
  when: string;
  start: Date;
  end?: Date;
};

export type StageState = "done" | "active" | "upcoming";

export function stageState(stage: Stage, now = new Date()): StageState {
  if (now < stage.start) return "upcoming";
  if (stage.end && now >= stage.end) return "done";
  return "active";
}

export const timeline: Stage[] = [
  {
    title: "Planning",
    icon: "calendar",
    body: "Team, sponsors and platform setup.",
    when: "Until Dec 11",
    start: ist("2026-11-01"),
    end: seasonDates.registrationsOpen,
  },
  {
    title: "Call for projects",
    icon: "repo",
    body: "Maintainers submit their repositories.",
    when: "Dec 12 – Jan 31",
    start: seasonDates.registrationsOpen,
    end: seasonDates.contributionsStart,
  },
  {
    title: "Registration",
    icon: "github",
    body: "Sign-ups open for contributors and maintainers.",
    when: "Opens Dec 12",
    start: seasonDates.registrationsOpen,
    end: seasonDates.contributionsStart,
  },
  {
    title: "Onboarding",
    icon: "sprout",
    body: "Opening ceremony and Git sessions.",
    when: "Feb 1",
    start: seasonDates.contributionsStart,
    end: ist("2027-02-02"),
  },
  {
    title: "Contribution month",
    icon: "merge",
    body: "Contribute and climb the leaderboard.",
    when: "Feb 1 – Mar 1",
    start: seasonDates.contributionsStart,
    end: seasonDates.contributionsEnd,
  },
  {
    title: "Results",
    icon: "trophy",
    body: "Winners announced at the closing ceremony.",
    when: "Early March",
    start: seasonDates.contributionsEnd,
  },
];

// Add `prize` to a place once it is confirmed; until then the podium shows "Revealing soon".
type Place = { place: string; prize?: string };

// Three groups win something: top contributors, project maintainers, and every participant.
export const prizes = {
  contributors: {
    kicker: "Contributors",
    title: "Prizes for top contributors",
    body: "Prizes, goodies and certificates of excellence for the highest scorers on the leaderboard.",
    places: [{ place: "1st" }, { place: "2nd" }, { place: "3rd" }] as Place[],
  },
  maintainers: {
    kicker: "Maintainers",
    title: "Prizes for maintainers",
    body: "Project maintainers who review, guide and merge contributions win prizes too.",
  },
  everyone: {
    kicker: "Participants",
    title: "Certificates for everyone",
    body: "Everyone who takes part in Mergio gets a certificate of participation.",
  },
  sponsor: {
    title: "Sponsor Mergio",
    body: "Help new contributors ship their first open-source work.",
    cta: "Become a sponsor",
    href: links.sponsor,
  },
};

// What we look for in a project, shown as short tiles in the Maintainers section.
export const maintainerChecks = [
  { text: "Active, open-source licensed repo", icon: "github" as const },
  { text: "README with setup steps + CONTRIBUTING", icon: "repo" as const },
  { text: "10+ open issues, some beginner-friendly", icon: "issue" as const },
  { text: "Reviews within 48 hours", icon: "clock" as const },
];

export const faqs = [
  {
    q: "Who can participate?",
    a: "Everyone. Students from any school or college, maintainers and mentors, at any skill level.",
  },
  { q: "Is there a registration fee?", a: "No. Mergio is completely free." },
  {
    q: "I have never contributed to open source. Can I join?",
    a: "Yes. Level 1 issues and our onboarding sessions are designed for first-time contributors.",
  },
  {
    q: "How are points calculated?",
    a: "Only merged pull requests with the Mergio label on approved repositories earn points: 10, 25 or 45 depending on the issue level.",
  },
  {
    q: "Do I get a certificate?",
    a: "Yes. Every participant gets a certificate, and top contributors and maintainers win prizes.",
  },
  {
    q: "When does Mergio start?",
    a: "Registrations open on 12 December 2026 for contributors and maintainers. The contribution month runs from 1 February to 1 March 2027.",
  },
  {
    q: "Can I submit my own project?",
    a: 'Yes. Use the "Submit a project" form. Projects are reviewed for documentation, open issues and maintainer availability.',
  },
];

export const organiser = "GDG on Campus KNIT Sultanpur";

export const footerFacts = [
  { value: "1 month", label: "of contributions" },
  { value: "Unlimited", label: "projects" },
  { value: "Free", label: "for everyone" },
];

export const footerColumns = [
  {
    title: "Program",
    links: [
      ...sectionLinks.map(({ id, label }) => ({ label, href: `#${id}` })),
      { label: "Projects", href: links.projects },
      { label: "Leaderboard", href: links.leaderboard },
    ],
  },
  {
    title: "Get involved",
    links: [
      // Replaced by accountLink() in the footer.
      { label: "Register", href: links.register, account: true },
      { label: "Submit a project", href: links.submitProject },
      { label: "Become a mentor", href: links.mentor },
      { label: "Become a sponsor", href: links.sponsor },
    ],
  },
  {
    title: "Community",
    links: [
      { label: "Discord", href: links.discord },
      { label: "Instagram", href: links.instagram },
      { label: "LinkedIn", href: links.linkedin },
      { label: "Rules", href: links.rules },
      { label: "Code of conduct", href: links.codeOfConduct },
    ],
  },
];
