import { Typography } from "@mui/material";
import UiText from "@/i18n/UiText";

/** The same officer-sharing and copy-lifetime notice precedes every self-settings edit. */
export default function ParticipantSettingsDisclosure() {
  return (
    <>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "When you hold an office used by a ritual, temple members who can read it can use your relevant title and pronouns as defaults. Only you can edit these settings."
          }
        />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "New readings use your current settings. An open reading keeps its copy until the reader accepts an update, for up to 14 days."
          }
        />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "After you leave or are removed, open readings stop using earlier copies at their next online check, or within 14 days if they stay offline."
          }
        />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "After changing these settings, ask a temple administrator if you need earlier copies withdrawn sooner. Current defaults remain available."
          }
        />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "Changing the interface language does not translate your title or pronouns. Keeping copies in published ceremonies is a separate choice, described below."
          }
        />
      </Typography>
    </>
  );
}
