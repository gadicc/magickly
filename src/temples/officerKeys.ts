import { canonicalRole } from "../doc/ritualRoles";

/** Custom canonical offices are allowed; role groups and ceremony participants are not offices. */
export function isTempleOfficerKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-z][A-Za-z0-9]{0,63}$/.test(value) &&
    canonicalRole(value) === value &&
    !["all", "candidate", "member"].includes(value)
  );
}
