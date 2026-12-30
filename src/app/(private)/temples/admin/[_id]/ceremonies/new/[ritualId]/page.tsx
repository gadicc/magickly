import { Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CeremonyCreateForm } from "@/app/temples/CeremonyCreateForm";
import { prepareCeremonyCreateAction } from "@/app/temples/ceremonyAdminActions";
import { getCurrentSqlUserId } from "@/auth/session";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Create ceremony");
}
/** The fixed ritual route keeps pagination separate from one creation intent. */
export default async function CeremonyCreatePage({
  params,
}: {
  params: Promise<{ _id: string; ritualId: string }>;
}) {
  const { _id: templeId, ritualId } = await params;
  if (!isParticipantSettingsId(templeId) || !isParticipantSettingsId(ritualId))
    notFound();
  const actor = await getCurrentSqlUserId(),
    callbackURL = `/temples/admin/${templeId}/ceremonies/new/${ritualId}`;
  const scope = {
    version: 1 as const,
    expectedActorId: actor ?? "",
    templeId,
    ritualId,
  };
  const initial = actor ? await prepareCeremonyCreateAction(scope) : null;
  return (
    <Container maxWidth="sm" sx={{ my: 2, px: 2 }}>
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Create ceremony"} />
      </Typography>
      {actor ? (
        <CeremonyCreateForm scope={scope} initial={initial} />
      ) : (
        <Typography sx={{ my: 2 }}>
          <UiRichText
            message={/*i18n*/ "<0>Sign in</0> to administer this temple."}
            components={{
              0: (
                <Link
                  href={`/signin?${new URLSearchParams({ callbackURL })}`}
                />
              ),
            }}
          />
        </Typography>
      )}
      <Button href={`/temples/admin/${templeId}/ceremonies`}>
        <UiText message={/*i18n*/ "Back to ceremonies"} />
      </Button>
    </Container>
  );
}
