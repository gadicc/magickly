import { AdminPanelSettings, Edit } from "@mui/icons-material";
import {
  Button,
  Container,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import Link from "next/link";
import { setTempleHemisphereAction } from "@/app/temples/actions";
import TempleFeedback from "@/app/temples/TempleFeedback";
import { getCurrentSqlUserId } from "@/auth/session";
import { db } from "@/db/neonFull";
import { sqlRitualLifecycle } from "@/doc/sqlRuntime";
import { privateUiMetadata, requestUiI18n } from "@/i18n/server";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { canRunDiscourseSync } from "@/temples/discourseSync";
import { createSqlTempleForumService } from "@/temples/forum";
import { nextEquinox } from "@/temples/nextEquinox";
import { createSqlOfficerReader } from "@/temples/officerRead";
import { createSqlTempleReader } from "@/temples/sql";
import { DiscourseSyncButton } from "../../../../temples/admin/[_id]/DiscourseSyncButton";
import { ForumSettings } from "../../../../temples/admin/[_id]/ForumSettings";
import { InviteManager } from "../../../../temples/admin/[_id]/InviteManager";
import { OfficerAdministration } from "../../../../temples/admin/[_id]/OfficerAdministration";
import { TempleContextWithdrawalPanel } from "../../../../temples/admin/[_id]/TempleContextWithdrawalPanel";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Manage Temple");
}

function signInHref(callbackURL: string) {
  return `/signin?${new URLSearchParams({ callbackURL }).toString()}`;
}

export default async function AdminTemplePage({
  params,
  searchParams,
}: {
  params: Promise<{ _id: string }>;
  searchParams: Promise<{
    error?: string;
    removed?: string;
    hemisphereSaved?: string;
  }>;
}) {
  const ui = await requestUiI18n();

  const { _id } = await params;
  const callbackURL = `/temples/admin/${encodeURIComponent(_id)}`;
  const actorId = await getCurrentSqlUserId();
  if (!actorId)
    return (
      <Container sx={{ my: 2 }}>
        <Typography>
          <UiRichText
            message={/*i18n*/ "<0>Sign in</0> to administer this temple."}
            components={{ 0: <Link href={signInHref(callbackURL)} /> }}
          />
        </Typography>
      </Container>
    );
  const temple = await createSqlTempleReader(db).getAdminTemple(actorId, _id);
  if (!temple)
    return (
      <Container sx={{ my: 2 }}>
        <Typography>
          <UiText
            message={
              /*i18n*/ "This temple was not found, or you cannot manage it."
            }
          />
        </Typography>
        <Link href="/temples/admin">
          <UiText message={/*i18n*/ "Back to temple administration"} />
        </Link>
      </Container>
    );
  const officerSnapshot = await createSqlOfficerReader(db)(actorId, temple.id);
  const query = await searchParams;
  const forumService = createSqlTempleForumService(db, getCurrentSqlUserId);
  const forum = await forumService.read(temple.id);
  // The site-wide forum is for global administrators; a temple's own is for
  // its administrators, who reach this page.
  const showDiscourseSync =
    !!forum?.settings || (await canRunDiscourseSync(db, actorId));
  const date = new Intl.DateTimeFormat(ui.locale === "he" ? "he" : "en-GB", {
    dateStyle: "medium",
  });
  const deleted = await sqlRitualLifecycle
    .listDeleted({ templeSlug: temple.slug })
    .catch(() => ({ count: 0 }));

  return (
    <Container sx={{ my: 2 }}>
      <Typography variant="h5">
        <UiRichText
          message={/*i18n*/ "<0>{temple}</0> Temple"}
          values={{ temple: temple.name }}
          components={{ 0: <bdi /> }}
        />
      </Typography>
      {query.removed ? (
        <Typography color="success" role="status" sx={{ my: 2 }}>
          <UiText message={/*i18n*/ "The member has been removed."} />
        </Typography>
      ) : null}
      {query.error ? (
        <Typography color="error" role="alert" sx={{ my: 2 }}>
          <TempleFeedback text={query.error} />
        </Typography>
      ) : null}

      <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>
        <UiText message={/*i18n*/ "Members"} />
      </Typography>
      <TableContainer component={Paper}>
        <Table
          aria-label={ui._(/*i18n*/ "{temple} members", {
            temple: temple.name,
          })}
        >
          <TableHead>
            <TableRow>
              <TableCell width={80}>
                <UiText message={/*i18n*/ "Grade"} />
              </TableCell>
              <TableCell>
                <UiText message={/*i18n*/ "Name or motto"} />
              </TableCell>
              <TableCell>
                <UiText message={/*i18n*/ "Added"} />
              </TableCell>
              <TableCell width={50}>
                <UiText message={/*i18n*/ "Edit"} />
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {temple.members.map((member) => (
              <TableRow key={member.membershipId}>
                <TableCell>
                  {member.grade}{" "}
                  {member.admin ? (
                    <AdminPanelSettings
                      aria-label={ui._(/*i18n*/ "Temple administrator")}
                      fontSize="small"
                      sx={{ verticalAlign: "bottom" }}
                    />
                  ) : null}
                </TableCell>
                <TableCell>{member.motto || member.displayName}</TableCell>
                <TableCell>{date.format(member.addedAt)}</TableCell>
                <TableCell>
                  <IconButton
                    size="small"
                    aria-label={ui._(/*i18n*/ "Edit {member}", {
                      member: member.displayName,
                    })}
                    href={`/temples/admin/${temple.id}/membership/${member.membershipId}`}
                  >
                    <Edit fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Stack
        component="section"
        id="hemisphere"
        spacing={1}
        sx={{ mt: 4, scrollMarginTop: "5rem", maxInlineSize: "32rem" }}
      >
        <Typography component="h2" variant="h6">
          <UiText message={/*i18n*/ "Temple hemisphere"} />
        </Typography>
        <Typography>
          <UiText
            message={
              /*i18n*/ "This sets the season in suggested installation names. March is spring in the Northern Hemisphere and autumn in the Southern Hemisphere. Existing names and dates stay the same."
            }
          />
        </Typography>
        <Stack
          key={temple.hemisphere}
          component="form"
          action={setTempleHemisphereAction}
          direction={{ xs: "column", sm: "row" }}
          sx={{ gap: 1, pt: 1 }}
        >
          <input type="hidden" name="expectedActorId" value={actorId} />
          <input type="hidden" name="templeId" value={temple.id} />
          <TextField
            select
            name="hemisphere"
            label={ui._(/*i18n*/ "Hemisphere")}
            defaultValue={temple.hemisphere}
            slotProps={{
              select: { native: true },
              inputLabel: { shrink: true },
            }}
            sx={{ flex: 1, minInlineSize: 0 }}
          >
            <option value="north">
              {ui._(/*i18n*/ "Northern Hemisphere")}
            </option>
            <option value="south">
              {ui._(/*i18n*/ "Southern Hemisphere")}
            </option>
          </TextField>
          <Button variant="outlined" type="submit" sx={{ minHeight: 44 }}>
            <UiText message={/*i18n*/ "Save hemisphere"} />
          </Button>
        </Stack>
        {query.hemisphereSaved === "1" && (
          <Typography role="status" color="success">
            <UiText message={/*i18n*/ "Hemisphere saved."} />
          </Typography>
        )}
      </Stack>
      <OfficerAdministration
        naming={{
          hemisphere: temple.hemisphere,
          upcoming: nextEquinox(
            officerSnapshot.ok
              ? officerSnapshot.snapshot.serverTimeMs
              : Date.now(),
          ),
        }}
        actorId={actorId}
        templeId={temple.id}
        initial={officerSnapshot}
      />

      {/* Mapping, ceremony management and withdrawal also require enrollment for global admins. */}
      {temple.members.some((member) => member.userId === actorId) && (
        <>
          <Button
            href={`/temples/admin/${temple.id}/ritual-defaults`}
            sx={{
              mt: 2,
              "@media (pointer: coarse)": {
                minBlockSize: 44,
                minInlineSize: 44,
              },
            }}
          >
            <UiText message={/*i18n*/ "Ritual office defaults"} />
          </Button>
          <Button
            href={`/temples/admin/${temple.id}/ceremonies`}
            sx={{
              mt: 2,
              "@media (pointer: coarse)": {
                minBlockSize: 44,
                minInlineSize: 44,
              },
            }}
          >
            <UiText message={/*i18n*/ "Ceremonies"} />
          </Button>
          <TempleContextWithdrawalPanel
            actorId={actorId}
            templeId={temple.id}
          />
        </>
      )}

      {deleted.count > 0 ? (
        <Typography sx={{ mt: 2 }}>
          <Link
            href={`/gd/rituals/deleted?${new URLSearchParams({ temple: temple.slug })}`}
          >
            <UiText
              message={/*i18n*/ "Recently deleted rituals ({count})"}
              values={{ count: deleted.count }}
            />
          </Link>
        </Typography>
      ) : null}

      <Typography variant="h6" sx={{ mt: 4, mb: 1 }}>
        <UiText message={/*i18n*/ "Join information"} />
      </Typography>
      <Typography sx={{ mb: 2 }}>
        <UiRichText
          message={/*i18n*/ "Temple slug: <0>{slug}</0>"}
          values={{ slug: temple.slug }}
          components={{ 0: <bdi /> }}
        />
      </Typography>
      <InviteManager
        actorId={actorId}
        templeId={temple.id}
        templeName={temple.name}
        slug={temple.slug}
        joinPass={temple.joinPass}
      />
      <ForumSettings
        actorId={actorId}
        templeId={temple.id}
        saved={forum?.settings ?? null}
        canStoreKeys={await forumService.canStoreKeys()}
      />
      {showDiscourseSync ? (
        <DiscourseSyncButton actorId={actorId} templeId={temple.id} />
      ) : null}
    </Container>
  );
}
