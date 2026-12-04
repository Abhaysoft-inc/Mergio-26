import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, describe, test } from "node:test";
import { prisma } from "@repo/db";
import { registrationDecisionDedupeKey } from "@repo/db/notifications";

// Allow executing Server Component dependencies (`import "server-only"`) under Node test runner.
const req = createRequire(import.meta.url);
const serverOnlyPath = req.resolve("server-only");
req.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

const { reviewParticipant } = await import("./mentor-service");

const RUN_ID = `pg_reg_${randomUUID().slice(0, 8)}`;

describe("registration re-review and concurrency PostgreSQL integration regressions", () => {
  const createdUserIds: string[] = [];

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.syncJob.deleteMany({
        where: {
          OR: createdUserIds.map((id) => ({ dedupeKey: { contains: id } })),
        },
      });
      await prisma.emailOutbox.deleteMany({ where: { toUserId: { in: createdUserIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.registration.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  test("APPROVED -> REJECTED -> APPROVED succeeds without 25P02 rollback and emits per-transition notifications", async () => {
    const adminId = `${RUN_ID}_admin`;
    const applicantId = `${RUN_ID}_applicant`;
    const regId = `${RUN_ID}_reg_cycle`;
    createdUserIds.push(adminId, applicantId);

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          name: "PG Reg Admin",
          email: `${adminId}@example.test`,
          githubLogin: `${RUN_ID}_adm`,
          isAdmin: true,
        },
        {
          id: applicantId,
          name: "PG Reg Applicant",
          email: `${applicantId}@example.test`,
          githubLogin: `${RUN_ID}_app`,
        },
      ],
    });
    await prisma.registration.create({
      data: {
        id: regId,
        userId: applicantId,
        role: "MENTOR",
        status: "PENDING",
      },
    });

    const s1 = await reviewParticipant({ id: adminId, isAdmin: true }, regId, "APPROVED");
    assert.deepEqual(s1, { ok: true, status: "APPROVED" });

    // Repeat same state: no duplicate notification/email
    const s1Repeat = await reviewParticipant({ id: adminId, isAdmin: true }, regId, "APPROVED");
    assert.deepEqual(s1Repeat, { ok: true, status: "APPROVED" });

    const s2 = await reviewParticipant({ id: adminId, isAdmin: true }, regId, "REJECTED");
    assert.deepEqual(s2, { ok: true, status: "REJECTED" });

    const regBeforeReapprove = await prisma.registration.findUniqueOrThrow({ where: { id: regId } });
    assert.equal(regBeforeReapprove.status, "REJECTED");
    assert.ok(regBeforeReapprove.reviewedAt);

    // Re-approve: must commit APPROVED and emit a third distinct notification & email
    const s3 = await reviewParticipant({ id: adminId, isAdmin: true }, regId, "APPROVED");
    assert.deepEqual(s3, { ok: true, status: "APPROVED" });

    const finalReg = await prisma.registration.findUniqueOrThrow({ where: { id: regId } });
    assert.equal(finalReg.status, "APPROVED");

    const notifs = await prisma.notification.findMany({
      where: { userId: applicantId, category: "registration-status" },
      orderBy: { createdAt: "asc" },
    });
    const emails = await prisma.emailOutbox.findMany({
      where: { toUserId: applicantId, category: "registration-status" },
      orderBy: { createdAt: "asc" },
    });

    assert.equal(notifs.length, 3);
    assert.equal(emails.length, 3);
    assert.equal(notifs[0]?.dedupeKey, registrationDecisionDedupeKey(regId, "APPROVED", null));
    assert.equal(
      notifs[2]?.dedupeKey,
      registrationDecisionDedupeKey(regId, "APPROVED", regBeforeReapprove.reviewedAt),
    );
  });

  test("concurrent registration approvals produce exactly one notification and one email", async () => {
    const adminId = `${RUN_ID}_race_admin`;
    const applicantId = `${RUN_ID}_race_applicant`;
    const regId = `${RUN_ID}_reg_race`;
    createdUserIds.push(adminId, applicantId);

    await prisma.user.createMany({
      data: [
        {
          id: adminId,
          name: "Race Admin",
          email: `${adminId}@example.test`,
          githubLogin: `${RUN_ID}_radm`,
          isAdmin: true,
        },
        {
          id: applicantId,
          name: "Race Applicant",
          email: `${applicantId}@example.test`,
          githubLogin: `${RUN_ID}_rapp`,
        },
      ],
    });
    await prisma.registration.create({
      data: {
        id: regId,
        userId: applicantId,
        role: "MAINTAINER",
        status: "PENDING",
      },
    });

    const [a, b] = await Promise.all([
      reviewParticipant({ id: adminId, isAdmin: true }, regId, "APPROVED"),
      reviewParticipant({ id: adminId, isAdmin: true }, regId, "APPROVED"),
    ]);
    assert.deepEqual(a, { ok: true, status: "APPROVED" });
    assert.deepEqual(b, { ok: true, status: "APPROVED" });

    const notifs = await prisma.notification.findMany({
      where: { userId: applicantId, category: "registration-status" },
    });
    const emails = await prisma.emailOutbox.findMany({
      where: { toUserId: applicantId, category: "registration-status" },
    });
    assert.equal(notifs.length, 1);
    assert.equal(emails.length, 1);
  });

  test("concurrent opposite registration decisions (APPROVED vs REJECTED) return 409 for loser and commit only winner's notification", async () => {
    const adminAId = `${RUN_ID}_opp_admin_a`;
    const adminBId = `${RUN_ID}_opp_admin_b`;
    const applicantId = `${RUN_ID}_opp_applicant`;
    const regId = `${RUN_ID}_reg_opp`;
    createdUserIds.push(adminAId, adminBId, applicantId);

    await prisma.user.createMany({
      data: [
        {
          id: adminAId,
          name: "Opp Admin A",
          email: `${adminAId}@example.test`,
          githubLogin: `${RUN_ID}_oadma`,
          isAdmin: true,
        },
        {
          id: adminBId,
          name: "Opp Admin B",
          email: `${adminBId}@example.test`,
          githubLogin: `${RUN_ID}_oadmb`,
          isAdmin: true,
        },
        {
          id: applicantId,
          name: "Opp Applicant",
          email: `${applicantId}@example.test`,
          githubLogin: `${RUN_ID}_oapp`,
        },
      ],
    });
    await prisma.registration.create({
      data: {
        id: regId,
        userId: applicantId,
        role: "MENTOR",
        status: "PENDING",
      },
    });

    const outcomes = await Promise.all([
      reviewParticipant({ id: adminAId, isAdmin: true }, regId, "APPROVED"),
      reviewParticipant({ id: adminBId, isAdmin: true }, regId, "REJECTED"),
    ]);

    const committed = await prisma.registration.findUniqueOrThrow({ where: { id: regId } });
    assert.ok(committed.status === "APPROVED" || committed.status === "REJECTED");

    const winners = outcomes.filter((r) => r.ok);
    const losers = outcomes.filter((r) => !r.ok);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.equal(winners[0]?.status, committed.status);

    const loser = losers[0]!;
    assert.equal(loser.ok, false);
    assert.equal(loser.status, 409);
    assert.equal(loser.currentStatus, committed.status);

    const notifs = await prisma.notification.findMany({
      where: { userId: applicantId, category: "registration-status" },
    });
    const emails = await prisma.emailOutbox.findMany({
      where: { toUserId: applicantId, category: "registration-status" },
    });
    assert.equal(notifs.length, 1);
    assert.equal(emails.length, 1);
    assert.equal(
      notifs[0]?.dedupeKey,
      registrationDecisionDedupeKey(regId, committed.status, null),
    );
  });
});
