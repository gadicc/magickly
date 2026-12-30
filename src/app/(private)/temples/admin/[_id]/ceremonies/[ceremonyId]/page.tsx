import { Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CeremonyPrivacyPanel } from "@/app/temples/CeremonyPrivacyPanel";
import { readCeremonyPrivacyAction } from "@/app/temples/ceremonyAdminActions";
import { getCurrentSqlUserId } from "@/auth/session";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Ceremony privacy");
}
/** Metadata-only privacy management remains independent of ritual readability. */
export default async function CeremonyPrivacyPage({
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
    callbackURL = `/temples/admin/${templeId}/ceremonies/${ceremonyId}`;
  const scope = {
    version: 1 as const,
    expectedActorId: actor ?? "",
    templeId,
    ceremonyId,
  };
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
    <Container maxWidth="sm" sx={{ my: 2, px: 2 }}>
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Ceremony privacy"} />
      </Typography>
      {actor ? (
        <CeremonyPrivacyPanel scope={scope} initial={initial} />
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
      {initial?.ok && (
        <Button href={`${callbackURL}/draft`}>
          <UiText message={/*i18n*/ "Edit ceremony draft"} />
        </Button>
      )}
      <Button href={`/temples/admin/${templeId}/ceremonies`}>
        <UiText message={/*i18n*/ "Back to ceremonies"} />
      </Button>
    </Container>
  );
}
