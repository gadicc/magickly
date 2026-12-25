import { setupI18n } from "@lingui/core";
import { HEARTBEAT_STALE_MS } from "@/doc/ritualRetention";
import type { SqlDeletedRitual, SqlPurgeHeartbeat } from "@/doc/sqlLifecycle";
import type { UiLocale } from "@/i18n/locales";
import { messages as english } from "@/locales/en/messages.js";
import type {
  DeletedRitualRow,
  PurgeHeartbeatLine,
} from "./RecentlyDeletedList";

/** UTC retention dates never depend on the viewer's time zone. */
export function formatDay(date: Date, locale: UiLocale = "en") {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "he-IL", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

const fallback = setupI18n({ locale: "en", messages: { en: english } });
interface Presentation {
  locale?: UiLocale;
  t?: (message: string, values?: Record<string, string | number>) => string;
}

/** A run longer than this without finishing died midway. */
const RUN_MS = 5 * 60_000;

/** One Recently deleted row, formatted on the server. */
export function deletedRitualRow(
  row: SqlDeletedRitual,
  { locale = "en", t = fallback._.bind(fallback) }: Presentation = {},
): DeletedRitualRow {
  const removal =
    row.state === "removal-delayed"
      ? t(/*i18n*/ "Removal delayed: the nightly run could not finish it.")
      : row.state === "removal-overdue"
        ? t(/*i18n*/ "Removal overdue: it was due on {date}.", {
            date: formatDay(row.purgeAfter, locale),
          })
        : row.state === "being-removed"
          ? t(/*i18n*/ "Being removed, within a day.")
          : t(/*i18n*/ "Scheduled for removal on {date}.", {
              date: formatDay(row.purgeAfter, locale),
            });
  return {
    ritualId: row.ritualId,
    title: row.title,
    where:
      row.scope === "public"
        ? t(/*i18n*/ "Public")
        : row.scope === "group"
          ? t(/*i18n*/ "Group {name}", {
              name:
                locale === "en"
                  ? row.scopeName
                  : "\u2068" + row.scopeName + "\u2069",
            })
          : row.scopeName,
    deleted: t(/*i18n*/ "Deleted by {name} on {date}", {
      name:
        locale === "en" ? row.deletedBy : "\u2068" + row.deletedBy + "\u2069",
      date: formatDay(row.deletedAt, locale),
    }),
    removal,
    late: row.state === "removal-delayed" || row.state === "removal-overdue",
    restorable: row.restorable,
    canPurge: row.canPurge,
    canCancelRemoval: row.canCancelRemoval,
  };
}

/**
 * The global administrators' line about the nightly run. It warns when the
 * run never ran, is more than 36 hours old, died midway, or ended partial
 * or failed (plan 065, review B2).
 */
export function purgeHeartbeatLine(
  heartbeat: SqlPurgeHeartbeat | null,
  now: Date,
  { locale = "en", t = fallback._.bind(fallback) }: Presentation = {},
): PurgeHeartbeatLine {
  if (!heartbeat)
    return {
      text: t(/*i18n*/ "Nightly removal has not run yet."),
      warning: true,
    };
  const at = `${formatDay(heartbeat.startedAt, locale)}, ${new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "he-IL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(heartbeat.startedAt)} UTC`;
  const age = now.getTime() - heartbeat.startedAt.getTime();
  if (!heartbeat.finishedAt)
    return age > RUN_MS
      ? {
          text: t(/*i18n*/ "Nightly removal started {at} and did not finish.", {
            at,
          }),
          warning: true,
        }
      : {
          text: t(/*i18n*/ "Nightly removal is running (started {at}).", {
            at,
          }),
          warning: false,
        };
  return {
    text: t(/*i18n*/ "Nightly removal last ran {at} ({outcome}).", {
      at,
      outcome: t(
        heartbeat.outcome === "ok"
          ? /*i18n*/ "ok"
          : heartbeat.outcome === "partial"
            ? /*i18n*/ "partial"
            : heartbeat.outcome === "failed"
              ? /*i18n*/ "failed"
              : /*i18n*/ "unknown",
      ),
    }),
    warning: heartbeat.outcome !== "ok" || age > HEARTBEAT_STALE_MS,
  };
}
