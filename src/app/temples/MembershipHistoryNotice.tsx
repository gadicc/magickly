import { Typography } from "@mui/material";
import UiText from "@/i18n/UiText";

export default function MembershipHistoryNotice() {
  return (
    <Typography variant="body2" sx={{ my: 2, maxWidth: "32rem" }}>
      <UiText
        message={
          /*i18n*/ "When a membership ends, we delete the member’s participant settings. Membership dates, grade and administrator status stay linked to the account. We keep the name and motto in the temple’s history only if the member served as an officer during that membership."
        }
      />
    </Typography>
  );
}
