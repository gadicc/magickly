import type { UiLocale } from "@/i18n/locales";
import {
  canonicalRole,
  parseRoleAssignment,
  roleAssignmentLabel,
} from "./ritualRoles";

/** Interface-only assignment summary; canonical expressions and authored role names stay intact. */
export function editorRoleLabel(
  expression: string,
  roles: Record<string, { name: string }>,
  locale: UiLocale,
  t: (message: string, values?: Record<string, string | number>) => string,
): string {
  if (locale === "en") return roleAssignmentLabel(expression, roles);
  const assignment = parseRoleAssignment(expression);
  if (!assignment) return expression;
  const names = [...new Set(assignment.roles.map(canonicalRole))].map(
    (key) =>
      "\u2068" +
      (Object.hasOwn(roles, key)
        ? roles[key].name
        : key.slice(0, 1).toUpperCase() + key.slice(1)) +
      "\u2069",
  );
  const list = new Intl.ListFormat(locale, { type: "conjunction" }).format(
    names,
  );
  if (assignment.basis === "roles") return list;
  if (!list)
    return t(
      assignment.basis === "all"
        ? /*i18n*/ "Everyone"
        : /*i18n*/ "All officers",
    );
  return t(
    assignment.basis === "all"
      ? /*i18n*/ "Everyone except {roles}"
      : /*i18n*/ "All officers except {roles}",
    { roles: list },
  );
}
