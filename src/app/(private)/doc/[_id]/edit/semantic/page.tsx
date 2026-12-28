import { Alert, Button } from "@mui/material";
import { connection } from "next/server";
import ParticipantEditorShell from "@/app/doc/[_id]/edit/semantic/ParticipantEditorShell";
import { getCurrentSqlUserId } from "@/auth/session";
import { savedRitualFormat } from "@/doc/ritualSourceFormat";
import {
  type RitualSemanticDocument,
  semanticFromJrt,
  validateRitualSemantic,
} from "@/doc/semantic";
import {
  createSemanticImportReport,
  type SemanticImportReport,
} from "@/doc/semanticImportReport";
import { withoutEmptyText } from "@/doc/semanticNormalize";
import { SEMANTIC_SOURCE_V2_ENABLED } from "@/doc/sqlEditorRuntime";
import { resolveSqlRitualRouteId, sqlRitualReader } from "@/doc/sqlRuntime";
import { privateUiMetadata } from "@/i18n/server";
import UiText from "@/i18n/UiText";
import SemanticEditorShell from "../../../../../doc/[_id]/edit/semantic/SemanticEditorShell";

export async function generateMetadata() {
  return privateUiMetadata(/*i18n*/ "Edit ritual");
}

export default async function SemanticEditPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ upgrade?: string | string[] }>;
  params: Promise<{ _id: string }>;
}) {
  await connection();
  const ritualId = await resolveSqlRitualRouteId((await params)._id).catch(
    () => null,
  );
  if (!ritualId)
    return (
      <Alert severity="info" sx={{ m: 2 }}>
        <UiText message={/*i18n*/ "Ritual is unavailable."} />
      </Alert>
    );
  const [actorId, current] = await Promise.all([
    getCurrentSqlUserId(),
    sqlRitualReader.getCurrentSource(ritualId),
  ]);
  if (!actorId || !current || !current.ritual.canEdit)
    return (
      <Alert severity="info" sx={{ m: 2 }}>
        <UiText message={/*i18n*/ "Ritual editing is unavailable."} />
      </Alert>
    );
  const format = savedRitualFormat(current.revision);
  // Only an explicit review opens the upgrade for a saved semantic-1 head.
  // Never serialize participant source or draft contents into the page.
  if (
    SEMANTIC_SOURCE_V2_ENABLED &&
    (format === "participants" ||
      (format === "semantic" && (await searchParams).upgrade === "1"))
  ) {
    return (
      <ParticipantEditorShell
        key={`${actorId}:${ritualId}`}
        ownerId={actorId}
        ritualId={ritualId}
        generation={current.currentRevisionId}
      />
    );
  }
  let document: RitualSemanticDocument;
  let importReport: SemanticImportReport | undefined;
  try {
    if (format === "semantic") {
      const value: unknown = JSON.parse(current.revision.source);
      if (validateRitualSemantic(value).length)
        return (
          <Alert severity="error" sx={{ m: 2 }}>
            <UiText
              message={
                /*i18n*/ "This semantic revision needs repair before editing."
              }
            />
          </Alert>
        );
      document = value as RitualSemanticDocument;
    } else if (format === "pug") {
      const rendered = await sqlRitualReader.getRendered(ritualId);
      const latest = await sqlRitualReader.getCurrentSource(ritualId);
      if (
        !rendered ||
        !latest ||
        latest.currentRevisionId !== current.currentRevisionId ||
        latest.version !== current.version
      )
        return (
          <Alert severity="info" sx={{ m: 2 }}>
            <UiText
              message={
                /*i18n*/ "This ritual changed while opening the editor. Reload to use its current revision."
              }
            />
          </Alert>
        );
      const jrt: unknown = JSON.parse(rendered.contentJson);
      document = semanticFromJrt(jrt);
      importReport = createSemanticImportReport(jrt, document);
      if (!importReport.lossless)
        return (
          <Alert severity="error" sx={{ m: 2 }}>
            <UiText
              message={
                /*i18n*/ "This ritual could not be converted without changing its reader tree. Its saved revision is unchanged."
              }
            />
            <Button href={`/doc/${ritualId}/edit?legacy=1`}>
              <UiText message={/*i18n*/ "Open Pug editor"} />
            </Button>
          </Alert>
        );
    } else {
      return (
        <Alert severity="info" sx={{ m: 2 }}>
          <UiText
            message={
              /*i18n*/ "This source format is not supported by the new editor."
            }
          />
        </Alert>
      );
    }
  } catch {
    return (
      <Alert severity="error" sx={{ m: 2 }}>
        <UiText
          message={/*i18n*/ "The ritual could not be converted safely."}
        />
        {format === "pug" && (
          <Button href={`/doc/${ritualId}/edit?legacy=1`}>
            <UiText message={/*i18n*/ "Open Pug editor"} />
          </Button>
        )}
      </Alert>
    );
  }
  // After the import report's exact check: empty text renders nothing.
  document = withoutEmptyText(document);
  return (
    <SemanticEditorShell
      key={ritualId}
      ritualId={ritualId}
      actorId={actorId}
      title={current.ritual.title}
      revisionId={current.currentRevisionId}
      parentVersion={current.version}
      initialDocument={document}
      canReviewUpgrade={SEMANTIC_SOURCE_V2_ENABLED && format === "semantic"}
      importReport={importReport}
      importedFromLegacy={format === "pug"}
    />
  );
}
