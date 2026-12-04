import { z } from "zod";

// Client-safe schemas, audience metadata, and response types for the announcements feed and admin UI.

export const ANNOUNCEMENT_AUDIENCES = [
  "EVERYONE",
  "CONTRIBUTORS",
  "MENTORS",
  "MAINTAINERS",
  "PROJECT_ADMINS",
] as const;

export type AnnouncementAudienceValue = (typeof ANNOUNCEMENT_AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<AnnouncementAudienceValue, string> = {
  EVERYONE: "Everyone",
  CONTRIBUTORS: "Contributors",
  MENTORS: "Mentors",
  MAINTAINERS: "Maintainers",
  PROJECT_ADMINS: "Project Admins",
};

export const AUDIENCE_OPTIONS: readonly {
  value: AnnouncementAudienceValue;
  label: string;
  description: string;
}[] = [
  {
    value: "EVERYONE",
    label: "Everyone",
    description: "Visible on the public feed and dispatched to all non-banned users.",
  },
  {
    value: "CONTRIBUTORS",
    label: "Contributors",
    description: "Approved contributors only.",
  },
  {
    value: "MENTORS",
    label: "Mentors",
    description: "Approved mentors only.",
  },
  {
    value: "MAINTAINERS",
    label: "Maintainers",
    description: "Registered maintainers (not rejected).",
  },
  {
    value: "PROJECT_ADMINS",
    label: "Project Admins",
    description: "Approved project admins / maintainers only.",
  },
] as const;

export type PublicAnnouncementItem = {
  id: string;
  title: string;
  content: string;
  audience: AnnouncementAudienceValue;
  pinned: boolean;
  publishedAt: string | null;
  createdAt: string;
  author: {
    name: string;
    githubLogin: string | null;
  } | null;
};

export type AdminAnnouncementItem = PublicAnnouncementItem & {
  published: boolean;
  scheduledAt: string | null;
  sendEmail: boolean;
  notificationDispatchedAt: string | null;
  emailDispatchedAt: string | null;
  updatedAt: string;
};

const scheduledAtSchema = z
  .union([z.string(), z.date(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: "custom",
        message: "Scheduled date/time must be a valid ISO timestamp.",
      });
      return z.NEVER;
    }
    return parsed;
  });

export const createAnnouncementSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters.")
      .max(200, "Title must be 200 characters or fewer."),
    content: z
      .string()
      .trim()
      .min(1, "Content is required.")
      .max(20_000, "Content must be 20,000 characters or fewer."),
    audience: z.enum(ANNOUNCEMENT_AUDIENCES).default("EVERYONE"),
    pinned: z.boolean().default(false),
    sendEmail: z.boolean().default(false),
    publishNow: z.boolean().default(false),
    scheduledAt: scheduledAtSchema,
  })
  .superRefine((data, ctx) => {
    if (data.publishNow && data.scheduledAt) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledAt"],
        message: "Clear scheduledAt when publishing immediately.",
      });
    }
  });

export const updateAnnouncementSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters.")
      .max(200, "Title must be 200 characters or fewer.")
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, "Content is required.")
      .max(20_000, "Content must be 20,000 characters or fewer.")
      .optional(),
    audience: z.enum(ANNOUNCEMENT_AUDIENCES).optional(),
    pinned: z.boolean().optional(),
    sendEmail: z.boolean().optional(),
    publishNow: z.boolean().optional(),
    scheduledAt: scheduledAtSchema,
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.content !== undefined ||
      data.audience !== undefined ||
      data.pinned !== undefined ||
      data.sendEmail !== undefined ||
      data.publishNow !== undefined ||
      data.scheduledAt !== undefined,
    { message: "Provide at least one field to update." },
  )
  .superRefine((data, ctx) => {
    if (data.publishNow && data.scheduledAt) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledAt"],
        message: "Clear scheduledAt when publishing immediately.",
      });
    }
  });

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;

export function fieldErrorsFromZod(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "form";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}
