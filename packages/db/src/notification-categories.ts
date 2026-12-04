// Canonical notification categories for F-13. Plain data only (safe for client components).

export type NotificationCategoryMeta = {
  key:
    | "registration-status"
    | "project-status"
    | "pr-scored"
    | "pr-invalidated"
    | "badge-earned"
    | "dispute-update"
    | "announcement"
    | "weekly-digest";
  label: string;
  description: string;
  supportsInApp: boolean;
  supportsEmail: boolean;
};

export const NOTIFICATION_CATEGORIES: readonly NotificationCategoryMeta[] = [
  {
    key: "registration-status",
    label: "Registration status",
    description: "Approvals and updates for your mentor or maintainer registration.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "project-status",
    label: "Project status",
    description: "Review decisions and repository approvals for your projects.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "pr-scored",
    label: "Pull request scored",
    description: "Points awarded when your merged pull requests are scored.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "pr-invalidated",
    label: "Pull request invalidated",
    description: "Notices when a pull request's points are reversed or invalidated.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "badge-earned",
    label: "Badges earned",
    description: "Alerts when you unlock a new contributor badge.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "dispute-update",
    label: "Dispute updates",
    description: "Status changes on pull request score disputes you opened.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "announcement",
    label: "Announcements",
    description: "Program updates and announcements from organizers.",
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: "weekly-digest",
    label: "Weekly digest",
    description: "Weekly email summary of your rank, points, and followed project issues.",
    supportsInApp: false,
    supportsEmail: true,
  },
] as const;

export type NotificationCategory = NotificationCategoryMeta["key"];

const CATEGORY_MAP = new Map<string, NotificationCategoryMeta>(
  NOTIFICATION_CATEGORIES.map((item) => [item.key, item]),
);

export function isNotificationCategory(value: unknown): value is NotificationCategory {
  return typeof value === "string" && CATEGORY_MAP.has(value);
}

export function notificationCategoryInfo(category: string): NotificationCategoryMeta | null {
  return CATEGORY_MAP.get(category) ?? null;
}
