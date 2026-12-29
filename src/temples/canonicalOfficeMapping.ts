import { canonicalRole } from "../doc/ritualRoles";
import { isTempleOfficerKey } from "./officerKeys";

/** Explicit identity defaults only; custom/group roles need a later configured binding. */
export const CANONICAL_OFFICE_MAPPING_VERSION = "canonical-office-v1";
const offices = new Set([
  "imperator",
  "praemonstrator",
  "cancellarius",
  "hierophant",
  "pastHierophant",
  "hiereus",
  "hegemon",
  "keryx",
  "stolistes",
  "dadouchos",
  "sentinel",
  "chiefAdept",
  "secondAdept",
  "thirdAdept",
  "psaltis",
]);

/** Machine-role identity, never display-name matching or a generic custom-office guess. */
export function canonicalOfficeForRole(role: string): string | null {
  const key = canonicalRole(role);
  return offices.has(key) && isTempleOfficerKey(key) ? key : null;
}
