import { Alert, Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CeremonyEditor } from "@/app/temples/CeremonyEditor";
import { readCeremonyPrivacyAction } from "@/app/temples/ceremonyAdminActions";
import { ceremonyTouchTargets } from "@/app/temples/ceremonyPresentation";
import { getCurrentSqlUserId } from "@/auth/session";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Edit ceremony draft");
}
/** Only small scope metadata crosses RSC; the editor loads full private wording through its bounded HTTP route. */
export default async function CeremonyDraftPage({
  params,
}: {
  params: Promise<{ _id: string; ceremonyId: string }>;
}) {
  const { _id: templeId, ceremonyId } = await params;
  if (
    !isParticipantSettingsId(templeId) ||
    !isParticipantSettingsId(ceremonyId)
  )
    notFound();
  const actor = await getCurrentSqlUserId(),
    path = `/temples/admin/${templeId}/ceremonies/${ceremonyId}`,
    callbackURL = `${path}/draft`;
  const initial = actor
    ? await readCeremonyPrivacyAction({
        version: 1,
        expectedActorId: actor,
        ceremonyId,
        afterRevision: 0,
      })
    : null;
  if (initial?.ok && initial.snapshot.templeId !== templeId) notFound();
  return (
    <Container maxWidth="sm" sx={{ ...ceremonyTouchTargets, my: 2, px: 2 }}>
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Edit ceremony draft"} />
      </Typography>
      {!actor ? (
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
      ) : initial?.ok ? (
        <CeremonyEditor
          scope={{
            version: 1,
            expectedActorId: actor,
            templeId,
            ceremonyId,
            ritualId: initial.snapshot.ritualId,
          }}
        />
      ) : (
        <Alert severity="warning" sx={{ my: 2 }}>
          <UiText
            message={
              /*i18n*/ "The ceremony could not be opened. Reload this page or use its privacy controls."
            }
          />
        </Alert>
      )}
      <Button href={path}>
        <UiText message={/*i18n*/ "Ceremony privacy controls"} />
      </Button>
      <Button href={`/temples/admin/${templeId}/ceremonies`}>
        <UiText message={/*i18n*/ "Back to ceremonies"} />
      </Button>
    </Container>
  );
}
