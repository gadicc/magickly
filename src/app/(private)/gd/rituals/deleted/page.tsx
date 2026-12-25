import { Box, Container, Typography } from "@mui/material";
import { connection } from "next/server";
import { getCurrentSqlUserId } from "@/auth/session";
import { sqlRitualLifecycle } from "@/doc/sqlRuntime";
import Link from "@/i18n/PublicLink";
import { privateUiMetadata, requestUiI18n } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import {
  deletedRitualRow,
  purgeHeartbeatLine,
} from "../../../../gd/rituals/deleted/format";
import RecentlyDeletedList from "../../../../gd/rituals/deleted/RecentlyDeletedList";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Recently deleted");
}

/**
 * The deleted rituals the signed-in user may restore (plan 065), for one
 * temple with `?temple=<slug>`. Nothing here purges, so no duration is set.
 */
export default async function RecentlyDeletedPage({
  searchParams,
}: PageProps<"/gd/rituals/deleted">) {
  await connection();
  const temple = (await searchParams).temple;
  const templeSlug = typeof temple === "string" && temple ? temple : undefined;
  const actorId = await getCurrentSqlUserId().catch(() => null);
  const { rows, heartbeat, templeName } = actorId
    ? await sqlRitualLifecycle
        .listDeleted(templeSlug ? { templeSlug } : {})
        .catch(() => ({
          rows: [],
          heartbeat: undefined,
          templeName: undefined,
        }))
    : { rows: [], heartbeat: undefined, templeName: undefined };
  const i18n = await requestUiI18n();
  const presentation = {
    locale: i18n.locale as "en" | "he",
    t: i18n._.bind(i18n),
  };
  const shown = rows.map((row) => deletedRitualRow(row, presentation));
  // Global administrators only: the service returns no heartbeat otherwise.
  const line =
    heartbeat === undefined
      ? undefined
      : purgeHeartbeatLine(heartbeat, new Date(), presentation);
  return (
    <Container maxWidth="sm">
      <Box sx={{ my: 2 }}>
        <Typography variant="h5" component="h1" gutterBottom>
          {templeName ? (
            <UiRichText
              message={/*i18n*/ "Recently deleted in <name>{name}</name>"}
              values={{ name: templeName }}
              components={{ name: <bdi /> }}
            />
          ) : (
            <UiText message={/*i18n*/ "Recently deleted"} />
          )}
        </Typography>
        {!actorId ? (
          <Typography>
            <UiRichText
              message={
                /*i18n*/ "<signin>Sign in</signin> to see the rituals you can restore."
              }
              components={{
                signin: <Link href="/signin?callbackURL=/gd/rituals/deleted" />,
              }}
            />
          </Typography>
        ) : (
          <>
            <Typography sx={{ mb: 2 }}>
              <UiText
                message={
                  /*i18n*/ "You can restore these rituals for 30 days after deletion. They are unavailable online, but downloaded copies may still be readable."
                }
              />
            </Typography>
            <RecentlyDeletedList
              rows={shown}
              actorId={actorId}
              heartbeat={line}
            />
          </>
        )}
        <Typography sx={{ mt: 2 }}>
          <Link href="/gd/rituals">
            <UiText message={/*i18n*/ "Back to rituals"} />
          </Link>
          {templeSlug && (
            <>
              {" · "}
              <Link href="/gd/rituals/deleted">
                <UiText message={/*i18n*/ "Every deleted ritual"} />
              </Link>
            </>
          )}
        </Typography>
      </Box>
    </Container>
  );
}
