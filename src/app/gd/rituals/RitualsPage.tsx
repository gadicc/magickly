import { setupI18n } from "@lingui/core";
import { Edit } from "@mui/icons-material";
import {
  Box,
  Chip,
  Container,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import { connection } from "next/server";
import { getCurrentSqlUserId } from "@/auth/session";
import type { SqlDeletedRitual } from "@/doc/sqlLifecycle";
import { sqlRitualLifecycle, sqlRitualReader } from "@/doc/sqlRuntime";
import { loadCatalog } from "@/i18n/catalogs";
import type { UiLocale } from "@/i18n/locales";

import Link from "@/i18n/PublicLink";
import { publicEdition } from "@/i18n/publications";
import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import { isUuidV7 } from "@/lib/ids";
import { Breadcrumbs, pageTrail } from "@/seo/Breadcrumbs";
import DeletedRitualUndo from "./DeletedRitualUndo";
import SqlDocAdmin from "./SqlDocAdmin";

const builtInDocs = [
  {
    id: "neophyte",
    title: "0=0 Grade of the Neophyte (Regardie, S.M.)",
    canEdit: false,
    templeSlug: null,
  },
  {
    id: "zelator",
    title: "1=10 Grade of the Zelator (Regardie, S.M.)",
    canEdit: false,
    templeSlug: null,
  },
  {
    id: "theoricus",
    title: "2=9 Grade of the Theoricus (Regardie, S.M.)",
    canEdit: false,
    templeSlug: null,
  },
];

export default async function RitualsPage({
  searchParams,
  locale = "en",
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale?: UiLocale;
}) {
  // Session and SQL grants are request-scoped; private catalog rows are never prerendered.
  await connection();
  const i18n = setupI18n({
    locale,
    messages: { [locale]: await loadCatalog(locale) },
  });
  const privateDocs = await sqlRitualReader.listMetadata().catch(() => []);
  const deleted = await sqlRitualLifecycle
    .listDeleted()
    .catch(() => ({ rows: [] as SqlDeletedRitual[], count: 0 }));
  // After a delete the editor comes here with the ID, never the title; the
  // title comes from what the caller may restore.
  const justDeletedId = (await searchParams).deleted;
  const justDeleted =
    typeof justDeletedId === "string" && isUuidV7(justDeletedId)
      ? deleted.rows.find(
          (row) => row.ritualId === justDeletedId && row.restorable,
        )
      : undefined;
  const actorId = justDeleted
    ? await getCurrentSqlUserId().catch(() => null)
    : null;
  const docs = [
    ...builtInDocs,
    ...privateDocs.map((ritual) => ({
      id: ritual.id,
      title: ritual.title,
      canEdit: ritual.canEdit,
      templeSlug: ritual.templeSlug,
    })),
  ];

  return (
    <>
      <Breadcrumbs
        trail={
          pageTrail("/gd/rituals")?.map((crumb) => ({
            title: i18n._(crumb.title),
            url: publicEdition(crumb.url, locale) ?? crumb.url,
          })) ?? null
        }
      />
      <Container maxWidth="sm">
        <Box>
          <p>
            <UiRichText
              message={
                /*i18n*/ "A collection of public Golden Dawn documents, remodelled for clearer visibility on mobile and other devices, with additional helpful features. When signed in, this list also includes private rituals you are currently authorized to read. See a <demo>short demo</demo>."
              }
              components={{
                demo: <a href="https://www.youtube.com/watch?v=iEFiXtxPxu0" />,
              }}
            />
          </p>
          <TableContainer component={Paper}>
            <Table aria-label={i18n._(/*i18n*/ "Rituals")}>
              <TableHead>
                <TableRow>
                  <TableCell>
                    <UiText>{/*i18n*/ "Name"}</UiText>
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {docs.map((ritual) => (
                  <TableRow key={ritual.id}>
                    <TableCell scope="row">
                      <Link href={`/doc/${ritual.id}`}>
                        <bdi>{ritual.title}</bdi>
                      </Link>{" "}
                      {ritual.templeSlug && (
                        <Chip
                          label={<bdi>{ritual.templeSlug}</bdi>}
                          size="small"
                          sx={{ mx: 0.5 }}
                        />
                      )}{" "}
                      {ritual.canEdit && (
                        <IconButton
                          size="small"
                          href={`/doc/${ritual.id}/edit`}
                          aria-label={i18n._(/*i18n*/ "Edit {title}", {
                            title:
                              locale === "en"
                                ? ritual.title
                                : "\u2068" + ritual.title + "\u2069",
                          })}
                        >
                          <Edit />
                        </IconButton>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <p>
            <Link href="/offline/ritual">
              <UiText>{/*i18n*/ "Open downloaded rituals"}</UiText>
            </Link>
            {deleted.count > 0 && (
              <>
                {" · "}
                <Link href="/gd/rituals/deleted">
                  {/* The count component preserves the existing English search prose placeholder. */}
                  <UiRichText
                    message={
                      /*i18n*/ "Recently deleted (<count>{count}</count>)"
                    }
                    values={{
                      count: new Intl.NumberFormat(locale).format(
                        deleted.count,
                      ),
                    }}
                    components={{ count: <span /> }}
                  />
                </Link>
              </>
            )}
          </p>
          {justDeleted && actorId && (
            <DeletedRitualUndo
              ritualId={justDeleted.ritualId}
              title={justDeleted.title}
              actorId={actorId}
            />
          )}
          <SqlDocAdmin />
          <br />
          <p>
            <UiRichText
              message={
                /*i18n*/ "To share private rituals with temple members, open <temples>My Temples</temples>. From there, you can join an existing temple or create and manage one; the <guide>temples guide</guide> explains how."
              }
              components={{
                temples: <Link href="/temples" />,
                guide: <Link href="/help/temples" />,
              }}
            />
          </p>
          <p style={{ fontSize: "80%" }}>
            <Link href="/about#credits">
              <UiText>{/*i18n*/ "Image credits"}</UiText>
            </Link>
          </p>
        </Box>
      </Container>
    </>
  );
}
