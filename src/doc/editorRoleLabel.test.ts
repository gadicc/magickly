import { setupI18n } from "@lingui/core";
import { expect, it } from "vitest";
import { messages as hebrew } from "@/locales/he/messages.js";
import { editorRoleLabel } from "./editorRoleLabel";
import { roleAssignmentLabel } from "./ritualRoles";

const i18n = setupI18n({ locale: "he", messages: { he: hebrew } });
const t = (message: string, values?: Record<string, string | number>) =>
  i18n._(message, values);
const roles = {
  hiero: { name: "Hierophant" },
  scribe: { name: "Temple Scribe" },
};
it("localizes assignment grammar independently of canonical expressions and authored names", () => {
  for (const expression of [
    "hiero",
    "all",
    "all-officers",
    "all-except-scribe",
    "all-officers-except-hiero",
    "hiero,scribe",
  ]) {
    expect(editorRoleLabel(expression, roles, "en", t)).toBe(
      roleAssignmentLabel(expression, roles),
    );
  }
  expect(editorRoleLabel("all", roles, "he", t)).toBe("כולם");
  expect(editorRoleLabel("all-officers", roles, "he", t)).toBe(
    "כל בעלי התפקידים",
  );
  expect(editorRoleLabel("all-except-scribe", roles, "he", t)).toBe(
    "כולם מלבד ⁨Temple Scribe⁩",
  );
  expect(editorRoleLabel("all-officers-except-hiero", roles, "he", t)).toBe(
    "כל בעלי התפקידים מלבד ⁨Hierophant⁩",
  );
  expect(editorRoleLabel("scribe,newrole", roles, "he", t)).toBe(
    "⁨Temple Scribe⁩ ו-⁨Newrole⁩",
  );
  expect(editorRoleLabel("bad role!", roles, "he", t)).toBe("bad role!");
});
