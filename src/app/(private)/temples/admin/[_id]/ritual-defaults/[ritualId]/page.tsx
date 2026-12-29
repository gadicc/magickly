import { Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RitualOfficeMappingEditor } from "@/app/temples/RitualOfficeMappingEditor";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
import { createSqlRitualOfficeMappingService } from "@/temples/ritualOfficeMappingSql";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Ritual office defaults");
}
/** Current management opening is deliberate; edits remain pinned to the returned content and schema. */
export default async function RitualOfficeMappingPage({
  params,
}: {
  params: Promise<{ _id: string; ritualId: string }>;
}) {
  const { _id: templeId, ritualId } = await params;
  if (!isParticipantSettingsId(templeId) || !isParticipantSettingsId(ritualId))
    notFound();
  const actorId = await getCurrentSqlUserId(),
    callbackURL = `/temples/admin/${templeId}/ritual-defaults/${ritualId}`;
  const scope = {
    version: 1 as const,
    expectedActorId: actorId ?? "",
    templeId,
    ritualId,
    locale: "en" as const,
  };
  const initial = actorId
    ? await createSqlRitualOfficeMappingService(
        db,
        getCurrentSqlUserId,
      ).openCurrent(scope)
    : null;
  if (
    initial &&
    !initial.ok &&
    ["NOT_FOUND", "INVALID_REQUEST"].includes(initial.code)
  )
    notFound();
  const signIn =
    !actorId ||
    (initial && !initial.ok && initial.code === "NOT_AUTHENTICATED");
  return (
    <Container maxWidth="sm" sx={{ my: 2, px: 2 }}>
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Ritual office defaults"} />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "Connect ritual roles to offices, independently of the people holding them. Compatible private readings can use these mappings without changing the ritual document."
          }
        />
      </Typography>
      {signIn ? (
        <Typography>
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
        <RitualOfficeMappingEditor scope={scope} initial={initial} />
      ) : (
        <>
          <Typography role="alert" sx={{ my: 2 }}>
            <UiText
              message={
                /*i18n*/ "This ritual’s current output or saved office mapping cannot be opened for editing. It may use an unsupported format or need attention before changes are safe."
              }
            />
          </Typography>
          <Button href={`/temples/admin/${templeId}/ritual-defaults`}>
            <UiText message={/*i18n*/ "Back to ritual office defaults"} />
          </Button>
        </>
      )}
    </Container>
  );
}
