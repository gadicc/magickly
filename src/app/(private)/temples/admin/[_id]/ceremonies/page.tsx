import { Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CeremonyList } from "@/app/temples/CeremonyList";
import { listCeremoniesAction } from "@/app/temples/ceremonyAdminActions";
import { getCurrentSqlUserId } from "@/auth/session";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Ceremonies");
}
/** Selected-temple discovery contains event metadata, never stored participant wording. */
export default async function CeremoniesPage({
  params,
}: {
  params: Promise<{ _id: string }>;
}) {
  const { _id: templeId } = await params;
  if (!isParticipantSettingsId(templeId)) notFound();
  const actor = await getCurrentSqlUserId(),
    callbackURL = `/temples/admin/${templeId}/ceremonies`;
  const scope = { version: 1 as const, expectedActorId: actor ?? "", templeId };
  const initial = actor
    ? await listCeremoniesAction({ ...scope, before: null })
    : null;
  return (
    <Container maxWidth="sm" sx={{ my: 2, px: 2 }}>
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Ceremonies"} />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "A ceremony is a dated event using a ritual document. Its label and privacy controls are separate from that document."
          }
        />
      </Typography>
      {actor ? (
        <CeremonyList scope={scope} initial={initial} />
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
      <Button href={`/temples/admin/${templeId}`}>
        <UiText message={/*i18n*/ "Back to temple administration"} />
      </Button>
    </Container>
  );
}
