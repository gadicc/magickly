import {
  createEnglishParticipantPronouns,
  type EnglishParticipantPronouns,
} from "../doc/ritualParticipantComponents";
import { participantPronounForms } from "../doc/ritualParticipants";
import {
  equalMemberParticipantSettings,
  type MemberParticipantSettings,
  parseMemberParticipantSettings,
} from "./participantSettings";

/** Editable local fields never imply sex or combine incomplete pronoun bundles. */
export interface ParticipantSettingsForm {
  titleChoice: "unset" | "Frater" | "Soror" | "custom";
  customTitle: string;
  pronounsChoice: "unset" | "he" | "she" | "they" | "custom";
  grammar: EnglishParticipantPronouns;
}
const emptyGrammar = (): EnglishParticipantPronouns => ({
  subject: "",
  object: "",
  possessiveDeterminer: "",
  possessivePronoun: "",
  reflexive: "",
  verbAgreement: "singular-verb",
});

/** Keep stored custom forms exact, including an explicitly chosen reflexive. */
export function participantSettingsForm(
  settings: MemberParticipantSettings,
): ParticipantSettingsForm {
  return {
    titleChoice:
      settings.title === null
        ? "unset"
        : settings.title === "Frater" || settings.title === "Soror"
          ? settings.title
          : "custom",
    customTitle: settings.title ?? "",
    pronounsChoice:
      settings.pronouns === null
        ? "unset"
        : ((["he", "she", "they"] as const).find((preset) =>
            equalMemberParticipantSettings(
              { title: null, pronouns: settings.pronouns },
              {
                title: null,
                pronouns: createEnglishParticipantPronouns({ preset }),
              },
            ),
          ) ?? "custom"),
    grammar: settings.pronouns ? { ...settings.pronouns } : emptyGrammar(),
  };
}

/** Presets populate grammar only; a chosen title is independent and retained. */
export function chooseParticipantPronouns(
  form: ParticipantSettingsForm,
  choice: ParticipantSettingsForm["pronounsChoice"],
): ParticipantSettingsForm {
  return {
    ...form,
    pronounsChoice: choice,
    grammar:
      choice === "he" || choice === "she" || choice === "they"
        ? createEnglishParticipantPronouns({ preset: choice })
        : { ...form.grammar },
  };
}

/** Null means visible validation feedback is needed; unset components are explicit null. */
export function participantSettingsFromForm(
  form: ParticipantSettingsForm,
): MemberParticipantSettings | null {
  return parseMemberParticipantSettings({
    title:
      form.titleChoice === "unset"
        ? null
        : form.titleChoice === "custom"
          ? form.customTitle
          : form.titleChoice,
    pronouns: form.pronounsChoice === "unset" ? null : form.grammar,
  });
}

/** Local dirty detection includes invalid drafts so refresh never silently drops them. */
export function equalParticipantSettingsForms(
  a: ParticipantSettingsForm,
  b: ParticipantSettingsForm,
): boolean {
  const left = participantSettingsFromForm(a),
    right = participantSettingsFromForm(b);
  if (left && right) return equalMemberParticipantSettings(left, right);
  return (
    a.titleChoice === b.titleChoice &&
    a.customTitle === b.customTitle &&
    a.pronounsChoice === b.pronounsChoice &&
    a.grammar.verbAgreement === b.grammar.verbAgreement &&
    participantPronounForms.every((key) => a.grammar[key] === b.grammar[key])
  );
}
