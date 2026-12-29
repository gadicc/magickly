// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import type {
  templeOfficerAppointments,
  templeOfficerTerms,
} from "../db/schema/templeOfficers";
import {
  InvalidOfficerSqlProjection,
  officerAppointmentInsertValues,
  officerAppointmentSetValues,
  officerEnrollmentFromSql,
  officerHistoryFromSql,
  officerTermInsertValues,
  officerTermSetValues,
} from "./officerSqlRows";
import type {
  TempleOfficerAppointment,
  TempleOfficerTerm,
} from "./officerTerms";

vi.mock("server-only", () => ({}));

const now = Date.parse("2026-11-27T10:00:00.123Z");
const term: TempleOfficerTerm = {
  id: "synthetic-term",
  templeId: "synthetic-temple",
  label: "Synthetic term",
  timeZone: "Asia/Jerusalem",
  startsAtMs: 0,
  endsAtMs: null,
};
const appointment: TempleOfficerAppointment = {
  id: "synthetic-appointment",
  termId: term.id,
  membershipId: "synthetic-enrollment",
  userId: "synthetic-person",
  office: "stolistes",
};

describe("officer SQL row boundary", () => {
  it("clears inherited bounds and markers with SQL NULL, never undefined", () => {
    expect(officerAppointmentSetValues(appointment, now)).toEqual({
      startsAt: null,
      endsAt: null,
      cancelledAt: null,
      voidedAt: null,
      voidReason: null,
      updatedAt: new Date(now),
    });
    expect(officerTermSetValues(term, now)).toEqual({
      label: term.label,
      timeZone: term.timeZone,
      startsAt: new Date(0),
      endsAt: null,
      voidedAt: null,
      voidReason: null,
      updatedAt: new Date(now),
    });
  });

  it("preserves epoch-zero overrides and exact millisecond markers", () => {
    expect(
      officerAppointmentSetValues(
        {
          ...appointment,
          startsAtMs: 0,
          endsAtMs: now,
          cancelledAtMs: 0,
          voidedAtMs: now,
          voidReason: "Synthetic correction",
        },
        now,
      ),
    ).toEqual({
      startsAt: new Date(0),
      endsAt: new Date(now),
      cancelledAt: new Date(0),
      voidedAt: new Date(now),
      voidReason: "Synthetic correction",
      updatedAt: new Date(now),
    });
  });

  it("adds immutable identity and one sampled creation clock only on insert", () => {
    const termInsert = officerTermInsertValues(term, now);
    expect(termInsert).toEqual({
      ...officerTermSetValues(term, now),
      id: term.id,
      templeId: term.templeId,
      createdAt: new Date(now),
    });
    expect(
      officerAppointmentInsertValues(appointment, term.templeId, now),
    ).toEqual({
      ...officerAppointmentSetValues(appointment, now),
      id: appointment.id,
      templeId: term.templeId,
      termId: term.id,
      membershipId: appointment.membershipId,
      userId: appointment.userId,
      office: appointment.office,
      createdAt: new Date(now),
    });
  });

  it("projects retained facts without leaking SQL metadata or manufacturing overrides", () => {
    const termRow: typeof templeOfficerTerms.$inferSelect = {
      ...officerTermInsertValues(term, now),
      id: term.id,
      templeId: term.templeId,
      label: term.label,
      timeZone: term.timeZone,
      startsAt: new Date(0),
      endsAt: null,
      voidedAt: null,
      voidReason: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    const appointmentRow: typeof templeOfficerAppointments.$inferSelect = {
      id: appointment.id,
      templeId: term.templeId,
      termId: term.id,
      membershipId: appointment.membershipId,
      userId: appointment.userId,
      office: appointment.office,
      startsAt: null,
      endsAt: null,
      cancelledAt: null,
      voidedAt: null,
      voidReason: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    expect(officerHistoryFromSql([termRow], [appointmentRow])).toEqual({
      terms: [term],
      appointments: [appointment],
    });
    expect(
      officerHistoryFromSql(
        [{ ...termRow, voidedAt: new Date(now), voidReason: "Synthetic void" }],
        [
          {
            ...appointmentRow,
            startsAt: new Date(0),
            cancelledAt: new Date(0),
          },
        ],
      ),
    ).toEqual({
      terms: [{ ...term, voidedAtMs: now, voidReason: "Synthetic void" }],
      appointments: [{ ...appointment, startsAtMs: 0, cancelledAtMs: 0 }],
    });
    // Preserve an inconsistent marker so the graph validator can reject it.
    expect(
      officerHistoryFromSql([{ ...termRow, voidReason: "Unpaired" }], []),
    ).toMatchObject({ terms: [{ voidReason: "Unpaired" }] });
    expect(() =>
      officerHistoryFromSql([{ ...termRow, startsAt: new Date(NaN) }], []),
    ).toThrow(InvalidOfficerSqlProjection);
  });

  it("keeps original enrollment identity and requires an explicit actual lock fact", () => {
    const row = {
      membershipId: appointment.membershipId,
      userId: appointment.userId,
      templeId: term.templeId,
      leftAt: null,
    };
    expect(officerEnrollmentFromSql(row)).toEqual({
      membershipId: row.membershipId,
      userId: row.userId,
      templeId: row.templeId,
      leftAtMs: null,
      grantLocked: false,
    });
    expect(
      officerEnrollmentFromSql({ ...row, leftAt: new Date(0) }, true),
    ).toEqual({
      membershipId: row.membershipId,
      userId: row.userId,
      templeId: row.templeId,
      leftAtMs: 0,
      grantLocked: true,
    });
    expect(() =>
      officerEnrollmentFromSql({ ...row, leftAt: new Date(NaN) }),
    ).toThrow(InvalidOfficerSqlProjection);
  });
});
