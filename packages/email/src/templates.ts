// Every email Mergio sends, with its default text. Organizers can change the subject and body in
// the admin panel (/emails/templates); the change is stored in EmailTemplate and "Reset to default" removes
// it. The keys never change: code refers to them.

export type TemplateVariable = { name: string; description: string; sample: string };

export type EmailKind = "TRANSACTIONAL" | "BULK";

export type TemplateDefinition = {
  key: string;
  name: string;
  /** When it is sent. */
  description: string;
  /** Stored on EmailOutbox.category, to filter the outbox. */
  category: string;
  /** BULK emails carry an unsubscribe link and go after transactional ones. */
  kind: EmailKind;
  variables: TemplateVariable[];
  subject: string;
  body: string;
};

const COMMON: TemplateVariable[] = [
  { name: "firstName", description: "Recipient's first name", sample: "Asha" },
  { name: "siteUrl", description: "Mergio's address", sample: "https://mergio.in" },
];

const PROJECT: TemplateVariable[] = [
  ...COMMON,
  { name: "projectName", description: "Project name", sample: "Rexial" },
  { name: "manageUrl", description: "Link to manage the project", sample: "https://mergio.in/projects/rexial/manage" },
];

const REASON: TemplateVariable = {
  name: "reason",
  description: "The reviewer's message, if any",
  sample: "Please add a CONTRIBUTING.md with setup steps.",
};

const SIGN_OFF = "The Mergio team";

export const TEMPLATES: TemplateDefinition[] = [
  // ------------------------------------------------------------------ projects
  {
    key: "project.submitted",
    name: "Project received",
    description: "A maintainer submits their project for review.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: PROJECT,
    subject: "We received {{projectName}}",
    body: `Hi {{firstName}},

Thanks for submitting **{{projectName}}** to Mergio. The team will review it and email you when its status changes.

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.under_review",
    name: "Project under review",
    description: "An organizer starts reviewing a project.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: PROJECT,
    subject: "{{projectName}} is under review",
    body: `Hi {{firstName}},

The Mergio team has started reviewing **{{projectName}}**.

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.changes_requested",
    name: "Project changes requested",
    description: "An organizer asks the maintainer to change the application.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: [...PROJECT, REASON],
    subject: "Changes requested for {{projectName}}",
    body: `Hi {{firstName}},

The Mergio team reviewed **{{projectName}}** and asked for a few changes before it can be approved.

{{#reason}}**What to change**

> {{reason}}{{/reason}}

Update your application and resubmit it when it is ready.

[[Update your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.approved",
    name: "Project approved",
    description: "An organizer approves a project. Includes the GitHub App install link.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: [
      ...PROJECT,
      { ...REASON, description: "A note from the reviewer, if any", sample: "Welcome to Mergio!" },
      { name: "installUrl", description: "GitHub App install link (empty until the app exists)", sample: "https://github.com/apps/mergio-boat/installations/new" },
    ],
    subject: "{{projectName}} is approved for Mergio",
    body: `Hi {{firstName}},

Good news: **{{projectName}}** is approved and now listed on Mergio.

{{#installUrl}}Next, install the Mergio GitHub App on your repos so contributions are tracked:

[[Install the GitHub App|{{installUrl}}]]{{/installUrl}}{{^installUrl}}Next, you'll be asked to install the Mergio GitHub App on your repos so contributions are tracked. We'll email you when it is ready.{{/installUrl}}

{{#reason}}**A note from the team**

> {{reason}}{{/reason}}

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.rejected",
    name: "Project not approved",
    description: "An organizer rejects a project.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: [...PROJECT, REASON],
    subject: "Update on {{projectName}}",
    body: `Hi {{firstName}},

Thank you for applying with **{{projectName}}**. The Mergio team could not approve it for this season.

{{#reason}}**Reason**

> {{reason}}{{/reason}}

[[View your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.draft",
    name: "Project back to draft",
    description: "A project is moved back to draft.",
    category: "project-status",
    kind: "TRANSACTIONAL",
    variables: [...PROJECT, REASON],
    subject: "{{projectName}} is back to draft",
    body: `Hi {{firstName}},

**{{projectName}}** is back to draft. You can edit it and submit it again.

{{#reason}}> {{reason}}{{/reason}}

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.repo_accepted",
    name: "Repo accepted",
    description: "An organizer accepts a repo added to an approved project.",
    category: "project-repo",
    kind: "TRANSACTIONAL",
    variables: [...PROJECT, { name: "repo", description: "Repository (owner/name)", sample: "rexial/rexial-cli" }, REASON],
    subject: "{{repo}} is now part of {{projectName}}",
    body: `Hi {{firstName}},

The Mergio team accepted **{{repo}}** for {{projectName}}. Contributions to it count once the Mergio GitHub App is installed on it.

{{#reason}}> {{reason}}{{/reason}}

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "project.repo_rejected",
    name: "Repo not accepted",
    description: "An organizer rejects a repo added to an approved project.",
    category: "project-repo",
    kind: "TRANSACTIONAL",
    variables: [...PROJECT, { name: "repo", description: "Repository (owner/name)", sample: "rexial/rexial-cli" }, REASON],
    subject: "{{repo}} was not added to {{projectName}}",
    body: `Hi {{firstName}},

The Mergio team could not add **{{repo}}** to {{projectName}}.

{{#reason}}**Reason**

> {{reason}}{{/reason}}

[[Manage your project|{{manageUrl}}]]

${SIGN_OFF}`,
  },

  // ------------------------------------------------------------- registrations
  {
    key: "welcome.contributor",
    name: "Welcome: contributor",
    description: "Someone registers as a contributor (approved instantly).",
    category: "welcome",
    kind: "TRANSACTIONAL",
    variables: [...COMMON, { name: "dashboardUrl", description: "Link to their dashboard", sample: "https://mergio.in/dashboard" }],
    subject: "Welcome to Mergio, {{firstName}}",
    body: `Hi {{firstName}},

You're registered as a **contributor** for Mergio. Pick a project, solve issues and open pull requests: every merged PR on an approved project counts on the leaderboard.

- Browse the projects: {{siteUrl}}/projects
- Follow your points and PRs on your dashboard

[[Open your dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "welcome.maintainer",
    name: "Welcome: maintainer",
    description: "Someone registers as a maintainer.",
    category: "welcome",
    kind: "TRANSACTIONAL",
    variables: [...COMMON, { name: "submitUrl", description: "Link to submit a project", sample: "https://mergio.in/projects/new" }],
    subject: "Thanks for joining Mergio as a maintainer",
    body: `Hi {{firstName}},

Thanks for registering as a **maintainer** for Mergio. Next, submit your open-source project: the team reviews it, and once it's approved, contributors can start working on it.

What we look for: a public repo with an open-source license, a README with setup steps, a CONTRIBUTING guide, and some beginner-friendly issues.

[[Submit your project|{{submitUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "welcome.mentor",
    name: "Welcome: mentor",
    description: "Someone registers as a mentor (reviewed by the team).",
    category: "welcome",
    kind: "TRANSACTIONAL",
    variables: [...COMMON, { name: "dashboardUrl", description: "Link to their dashboard", sample: "https://mergio.in/dashboard" }],
    subject: "Thanks for offering to mentor at Mergio",
    body: `Hi {{firstName}},

Thanks for registering as a **mentor** for Mergio. The team will review your registration and email you when it's approved. After that, project maintainers can add you to their projects.

[[Open your dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "registration.mentor_approved",
    name: "Mentor approved",
    description: "An organizer approves a mentor registration.",
    category: "registration-status",
    kind: "TRANSACTIONAL",
    variables: [...COMMON, { name: "dashboardUrl", description: "Link to their dashboard", sample: "https://mergio.in/dashboard" }],
    subject: "You're approved as a Mergio mentor",
    body: `Hi {{firstName}},

You're approved as a **mentor** for Mergio. Once a project admin adds you to their project, its review queue appears on your dashboard.

[[Open your dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "registration.maintainer_approved",
    name: "Maintainer approved",
    description: "An organizer approves a maintainer registration.",
    category: "registration-status",
    kind: "TRANSACTIONAL",
    variables: [...COMMON, { name: "dashboardUrl", description: "Link to their dashboard", sample: "https://mergio.in/dashboard" }],
    subject: "You're approved as a Mergio maintainer",
    body: `Hi {{firstName}},

You're approved as a **maintainer** for Mergio. You can submit your project from your dashboard.

[[Open your dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "registration.rejected",
    name: "Registration not approved",
    description: "An organizer rejects a mentor or maintainer registration.",
    category: "registration-status",
    kind: "TRANSACTIONAL",
    variables: [
      ...COMMON,
      { name: "role", description: "\"mentor\" or \"maintainer\"", sample: "mentor" },
      { name: "dashboardUrl", description: "Link to their dashboard", sample: "https://mergio.in/dashboard" },
    ],
    subject: "Your Mergio {{role}} registration",
    body: `Hi {{firstName}},

Thanks for registering as a {{role}} for Mergio. The team couldn't approve it this time. You can still take part as a contributor.

[[Open your dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },

  // ------------------------------------------------------------- scoring & disputes (F-13)
  {
    key: "pr.scored",
    name: "Pull request scored",
    description: "A contributor's merged pull request earns points.",
    category: "pr-scored",
    kind: "TRANSACTIONAL",
    variables: [
      ...COMMON,
      { name: "prNumber", description: "Pull request number", sample: "42" },
      { name: "repo", description: "Repository (owner/name)", sample: "rexial/rexial-cli" },
      { name: "prTitle", description: "Pull request title", sample: "Fix token refresh race" },
      { name: "points", description: "Total points awarded for the PR", sample: "30" },
      { name: "notes", description: "Scoring notes or bonus details, if any", sample: "Quality bonus (+5)" },
      { name: "prsUrl", description: "Link to the pull requests dashboard", sample: "https://mergio.in/dashboard/prs" },
    ],
    subject: "PR #{{prNumber}} scored (+{{points}} pts) — {{repo}}",
    body: `Hi {{firstName}},

Your pull request **{{repo}}#{{prNumber}}** ("{{prTitle}}") earned **{{points}} points**.

{{#notes}}> {{notes}}{{/notes}}

[[View pull requests|{{prsUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "pr.invalidated",
    name: "Pull request invalidated",
    description: "A pull request's points are withheld or reversed.",
    category: "pr-invalidated",
    kind: "TRANSACTIONAL",
    variables: [
      ...COMMON,
      { name: "prNumber", description: "Pull request number", sample: "42" },
      { name: "repo", description: "Repository (owner/name)", sample: "rexial/rexial-cli" },
      { name: "prTitle", description: "Pull request title", sample: "Update README" },
      { name: "reason", description: "Why the pull request was invalidated", sample: "Invalidated by maintainer" },
      { name: "prsUrl", description: "Link to the pull requests dashboard", sample: "https://mergio.in/dashboard/prs" },
    ],
    subject: "PR #{{prNumber}} invalidated — {{repo}}",
    body: `Hi {{firstName}},

Your pull request **{{repo}}#{{prNumber}}** ("{{prTitle}}") was invalidated: **{{reason}}**.

If you believe this was marked in error, you can open a dispute from your pull requests dashboard.

[[View pull requests|{{prsUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "badge.earned",
    name: "Badge earned",
    description: "A contributor unlocks a new season badge.",
    category: "badge-earned",
    kind: "TRANSACTIONAL",
    variables: [
      ...COMMON,
      { name: "badgeName", description: "Name of the unlocked badge", sample: "First Merge" },
      { name: "badgeDescription", description: "How the badge was earned", sample: "Have your first PR scored this season" },
      { name: "dashboardUrl", description: "Link to the contributor dashboard", sample: "https://mergio.in/dashboard" },
    ],
    subject: "Badge earned: {{badgeName}}",
    body: `Hi {{firstName}},

You unlocked the **{{badgeName}}** badge ({{badgeDescription}}).

[[Open dashboard|{{dashboardUrl}}]]

${SIGN_OFF}`,
  },
  {
    key: "dispute.update",
    name: "Dispute update",
    description: "An organizer updates the status of a contributor's score dispute.",
    category: "dispute-update",
    kind: "TRANSACTIONAL",
    variables: [
      ...COMMON,
      { name: "statusTitle", description: "Headline status (e.g. Dispute upheld)", sample: "Dispute upheld" },
      { name: "repo", description: "Repository (owner/name)", sample: "rexial/rexial-cli" },
      { name: "prNumber", description: "Pull request number", sample: "42" },
      { name: "summary", description: "Status outcome summary", sample: "was upheld. Any score adjustment has been applied to your ledger." },
      { name: "note", description: "Optional organizer note", sample: "Verified label history." },
      { name: "prsUrl", description: "Link to the pull requests dashboard", sample: "https://mergio.in/dashboard/prs" },
    ],
    subject: "{{statusTitle}}: {{repo}}#{{prNumber}}",
    body: `Hi {{firstName}},

Your dispute for **{{repo}}#{{prNumber}}** {{summary}}

{{#note}}**Organizer note**

> {{note}}{{/note}}

[[View pull requests|{{prsUrl}}]]

${SIGN_OFF}`,
  },

  // --------------------------------------------------------------- invitations
  {
    key: "invitation.maintainer",
    name: "Maintainer invitation",
    description: "An organizer invites a maintainer to bring their project to Mergio.",
    category: "invitation",
    kind: "BULK",
    variables: [
      { name: "firstName", description: "Their first name, or \"there\"", sample: "Asha" },
      { name: "siteUrl", description: "Mergio's address", sample: "https://mergio.in" },
      { name: "inviterName", description: "The organizer who invited them", sample: "Rajkumar" },
      { name: "repoUrl", description: "Their repository, if given", sample: "https://github.com/rexial/rexial" },
      { name: "note", description: "A personal note from the organizer, if any", sample: "We loved your work on Rexial!" },
      { name: "inviteUrl", description: "Their personal invitation link", sample: "https://mergio.in/invite/abc123" },
    ],
    subject: "Bring your open-source project to Mergio",
    body: `Hi {{firstName}},

{{inviterName}} from the Mergio team invites you to bring {{#repoUrl}}**{{repoUrl}}**{{/repoUrl}}{{^repoUrl}}your open-source project{{/repoUrl}} to **Mergio**, a month-long open-source program by GDG on Campus KNIT where students contribute to real projects, with mentors and a leaderboard.

{{#note}}> {{note}}{{/note}}

As a maintainer you get motivated contributors working on your issues, and mentors who help review their pull requests.

[[Join as a maintainer|{{inviteUrl}}]]

It takes a few minutes: sign in with GitHub, then submit your project for review.

${SIGN_OFF}`,
  },
  {
    key: "invitation.reminder",
    name: "Maintainer invitation reminder",
    description: "An organizer re-sends an invitation that hasn't been accepted yet.",
    category: "invitation",
    kind: "BULK",
    variables: [
      { name: "firstName", description: "Their first name, or \"there\"", sample: "Asha" },
      { name: "siteUrl", description: "Mergio's address", sample: "https://mergio.in" },
      { name: "repoUrl", description: "Their repository, if given", sample: "https://github.com/rexial/rexial" },
      { name: "inviteUrl", description: "Their personal invitation link", sample: "https://mergio.in/invite/abc123" },
    ],
    subject: "A reminder: bring your project to Mergio",
    body: `Hi {{firstName}},

A quick reminder: we'd love to have {{#repoUrl}}**{{repoUrl}}**{{/repoUrl}}{{^repoUrl}}your project{{/repoUrl}} in Mergio this season.

[[Join as a maintainer|{{inviteUrl}}]]

${SIGN_OFF}`,
  },
  // ------------------------------------------------------------ organizing team
  {
    key: "team.invitation",
    name: "Organizing team ID card",
    description: "An organizer emails a team member their personal code for the Organizing Team ID card.",
    category: "team",
    kind: "TRANSACTIONAL",
    variables: [
      { name: "firstName", description: "Their first name, or \"there\"", sample: "Asha" },
      { name: "siteUrl", description: "Mergio's address", sample: "https://mergio.in" },
      { name: "inviterName", description: "The organizer who sent it", sample: "Rajkumar" },
      { name: "title", description: "Their designation, shown on the card", sample: "Tech Lead" },
      { name: "team", description: "Their team, if given", sample: "Tech" },
      { name: "code", description: "Their personal single-use code", sample: "MRG-7KQ4-X9PD" },
      { name: "joinUrl", description: "Link to claim the card, with the code filled in", sample: "https://mergio.in/team/join?code=MRG-7KQ4-X9PD" },
    ],
    subject: "Your Mergio 2027 Organizing Team ID card",
    body: `Hi {{firstName}},

Thank you for being part of the team behind **Mergio 2027**! {{inviterName}} added you to the organizing team as **{{title}}**{{#team}} in the **{{team}}** team{{/team}}.

You get an official **Organizing Team ID card**, verified on mergio.in, as proof that you helped organize Mergio.

[[Get my ID card|{{joinUrl}}]]

Your personal code: **{{code}}**

- Click the button above (or open [{{siteUrl}}/team/join]({{siteUrl}}/team/join))
- Sign in with GitHub
- Your code is already filled in: click "Get my team card"

Then download your card and share your verification link on LinkedIn. The code works once, so please keep it to yourself.

No profile picture on GitHub? Add your own photo (or use your initials) at [{{siteUrl}}/card-photo]({{siteUrl}}/card-photo).

${SIGN_OFF}`,
  },
];

export const TEMPLATE_KEYS = TEMPLATES.map((template) => template.key);

export function getTemplateDefinition(key: string) {
  return TEMPLATES.find((template) => template.key === key) ?? null;
}

/** Sample values for every variable of a template (previews and test emails). */
export function sampleVars(definition: TemplateDefinition) {
  return Object.fromEntries(definition.variables.map((variable) => [variable.name, variable.sample]));
}
