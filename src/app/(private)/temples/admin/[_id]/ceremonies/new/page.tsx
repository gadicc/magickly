import {
  Button,
  Container,
  List,
  ListItem,
  ListItemButton,
  Typography,
} from "@mui/material";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { privateUiMetadata } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isParticipantSettingsId } from "@/temples/participantSettings";
import {
  type RitualOfficeMappingChoicePage,
  readRitualOfficeMappingChoices,
} from "@/temples/ritualOfficeMappingChooserSql";
import { TempleRitualScopeFailure } from "@/temples/templeRitualScopeSql";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Choose a ritual for this ceremony");
}
/** Private SSR catalog; no mapping data, directory or current-artifact validation is implied by a title. */
export default async function CeremonyRitualChooserPage({
  params,
  searchParams,
}: {
  params: Promise<{ _id: string }>;
  searchParams: Promise<{ after?: string | string[] }>;
}) {
  const { _id: templeId } = await params,
    { after } = await searchParams;
  if (
    !isParticipantSettingsId(templeId) ||
    (after !== undefined && !isParticipantSettingsId(after))
  )
    notFound();
  const callbackURL = `/temples/admin/${templeId}/ceremonies/new`,
    actorId = await getCurrentSqlUserId();
  let choices: RitualOfficeMappingChoicePage | null = null,
    code = actorId ? "UNAVAILABLE" : "NOT_AUTHENTICATED";
  if (actorId) {
    try {
      choices = await readRitualOfficeMappingChoices(
        db,
        getCurrentSqlUserId,
        templeId,
        after,
      );
    } catch (error) {
      if (error instanceof TempleRitualScopeFailure) code = error.code;
    }
  }
  if (!choices && ["NOT_FOUND", "INVALID_REQUEST"].includes(code)) notFound();
  return (
    <Container
      maxWidth="sm"
      sx={{
        my: 2,
        px: 2,
        "@media (pointer: coarse)": {
          "& .MuiButtonBase-root": { minBlockSize: 44, minInlineSize: 44 },
        },
      }}
    >
      <Typography component="h1" variant="h5">
        <UiText message={/*i18n*/ "Choose a ritual for this ceremony"} />
      </Typography>
      <Typography sx={{ my: 2, maxWidth: "32rem" }}>
        <UiText
          message={
            /*i18n*/ "Choose the ritual document for a new dated ceremony. The next screen checks its current format before creation."
          }
        />
      </Typography>
      {code === "NOT_AUTHENTICATED" && !choices ? (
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
      ) : choices ? (
        <>
          <Typography sx={{ my: 2 }}>
            <UiText
              message={
                /*i18n*/ "Rituals without current compiled output are not listed. Opening a ritual checks whether its format supports ceremonies."
              }
            />
          </Typography>
          {choices.rituals.length ? (
            <List disablePadding>
              {choices.rituals.map((ritual) => (
                <ListItem key={ritual.id} disablePadding>
                  <ListItemButton
                    component="a"
                    href={`${callbackURL}/${ritual.id}`}
                    sx={{ minWidth: 0 }}
                  >
                    <Typography
                      component="bdi"
                      sx={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {ritual.title}
                    </Typography>
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          ) : (
            <Typography>
              <UiText
                message={/*i18n*/ "No rituals are available on this page."}
              />
            </Typography>
          )}
          {choices.nextCursor && (
            <Button
              href={`${callbackURL}?${new URLSearchParams({ after: choices.nextCursor })}`}
              sx={{ mt: 2 }}
            >
              <UiText message={/*i18n*/ "Next page"} />
            </Button>
          )}
        </>
      ) : (
        <Typography role="alert">
          <UiText
            message={
              /*i18n*/ "The ritual chooser is unavailable. Try again later."
            }
          />
        </Typography>
      )}
      <Button href="/gd/rituals" sx={{ mt: 2 }}>
        <UiText message={/*i18n*/ "View ritual list"} />
      </Button>
      <Button href={`/temples/admin/${templeId}`} sx={{ mt: 2 }}>
        <UiText message={/*i18n*/ "Back to temple administration"} />
      </Button>
    </Container>
  );
}
