import { Button, Container, Typography } from "@mui/material";
import Link from "next/link";
import MembershipHistoryNotice from "@/app/temples/MembershipHistoryNotice";
import ParticipantSettingsDisclosure from "@/app/temples/ParticipantSettingsDisclosure";
import { ParticipantSettingsEditor } from "@/app/temples/ParticipantSettingsEditor";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { createSqlParticipantSettingsService } from "@/temples/participantSettingsSql";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Participant settings");
}

/** A personal original-enrollment page; no translated private route or shared participant directory. */
export default async function ParticipantSettingsPage({
  params,
}: {
  params: Promise<{ templeId: string; membershipId: string }>;
}) {
  const { templeId, membershipId } = await params;
  const actorId = await getCurrentSqlUserId();
  const callbackURL = `/temples/${encodeURIComponent(templeId)}/participant-settings/${encodeURIComponent(membershipId)}`;
  const scope = {
    version: 1 as const,
    expectedActorId: actorId ?? "",
    templeId,
    membershipId,
    locale: "en" as const,
  };
  const initial = actorId
    ? await createSqlParticipantSettingsService(db, getCurrentSqlUserId).read(
        scope,
      )
    : null;
  return (
    <Container
      maxWidth="sm"
      sx={{
        my: 2,
        "@media (pointer: coarse)": {
          "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
        },
      }}
    >
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Participant settings"} />
      </Typography>
      {!actorId ? (
        <Typography sx={{ my: 2 }}>
          <UiRichText
            message={
              /*i18n*/ "<0>Sign in</0> to edit your participant settings."
            }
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
        <>
          <Typography sx={{ my: 2 }}>
            <UiRichText
              message={/*i18n*/ "Your language choices in <0>{temple}</0>"}
              values={{ temple: initial.snapshot.templeName }}
              components={{ 0: <bdi /> }}
            />
          </Typography>
          <ParticipantSettingsDisclosure />
          <MembershipHistoryNotice />
          <ParticipantSettingsEditor scope={scope} initial={initial} />
        </>
      ) : (
        <Typography role="alert" sx={{ my: 2 }}>
          <UiText
            message={
              /*i18n*/ "These participant settings are unavailable, or this membership is no longer active for your account."
            }
          />
        </Typography>
      )}
      <Button href="/temples" sx={{ mt: 2 }}>
        <UiText message={/*i18n*/ "Back to My Temples"} />
      </Button>
    </Container>
  );
}
