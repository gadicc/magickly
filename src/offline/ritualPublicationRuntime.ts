import "server-only";

import path from "node:path";
import { getCurrentSqlUserId } from "../auth/session";
import { db } from "../db/neonFull";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { readRitualStorageConfig } from "../files/ritualStorageConfig";
import { readAuthorizedRitualFile } from "../files/runtime";
import {
  createMinioRitualBundleStorage,
  createR2RitualBundleStorage,
} from "./r2RitualBundleStorage";
import { isRitualBundlePublicationPolicyId } from "./ritualBundlePublication";
import { createRitualPublicationBackfillService } from "./ritualPublicationBackfill";
import {
  createRitualPublicationPlanBuilder,
  createRitualPublicationPlanBuilderV2,
} from "./ritualPublicationPlan";
import {
  createRitualPublicationDispatch,
  createRitualPublicationService,
  createRitualPublicationServiceV2,
} from "./ritualPublicationService";
import { loadSqlLegacyRitualImageSources } from "./sqlLegacyRitualImageSources";
import {
  createSqlRitualBundlePublisher,
  createSqlRitualBundlePublisherV2,
  type SqlRitualBundlePublicationDatabase,
} from "./sqlRitualBundlePublications";
import { createSqlRitualSupportedBundleReader } from "./sqlRitualBundleReads";
import {
  createSqlRitualPublicationBackfillReader,
  createSqlRitualPublicationGlobalAdminChecker,
  type SqlRitualPublicationBackfillDatabase,
} from "./sqlRitualPublicationBackfill";
import {
  createSqlRitualPublicationProfileProbe,
  createSqlRitualPublicationSelectionReader,
  createSqlRitualPublicationSelectionReaderV2,
  type SqlRitualPublicationSelectionDatabase,
} from "./sqlRitualPublicationSelection";

type RuntimeEnvironment = Readonly<Record<string, string | undefined>>;
type PublicationDatabase = SqlRitualBundlePublicationDatabase &
  SqlRitualReadDatabase &
  SqlRitualPublicationSelectionDatabase &
  SqlRitualPublicationBackfillDatabase;

function publicationPolicies(environment: RuntimeEnvironment) {
  try {
    const values: unknown = JSON.parse(
      environment.MAGICKLI_RITUAL_BUNDLE_PUBLICATION_POLICY_IDS ?? "",
    );
    if (
      !Array.isArray(values) ||
      values.length < 1 ||
      values.length > 32 ||
      !values.every(isRitualBundlePublicationPolicyId) ||
      new Set(values).size !== values.length
    )
      throw new Error();
    // The first policy is the active writer; following entries remain readable history.
    return values;
  } catch {
    throw new Error("Ritual publication is not configured");
  }
}

/** Compose the actual request-scoped SQL policy, private R2 and evidence builders. */
export function createRitualPublicationRuntime(
  environment: RuntimeEnvironment,
  dependencies: {
    database: PublicationDatabase;
    getVerifiedActorId(): Promise<string | null>;
    publicDirectory: string;
    readAuthorizedPrivateFile: typeof readAuthorizedRitualFile;
  },
) {
  const upload = readRitualStorageConfig(environment);
  const policies = publicationPolicies(environment);
  const activePolicy = policies[0];
  const storageConfig = {
    endpoint: upload.endpoint,
    bucket: upload.bucket,
    credentials: upload.credentials,
    bundlePrefix: "ritual-bundles",
    reservedPrefixes: [upload.stagingPrefix, upload.canonicalPrefix],
  };
  const storage =
    upload.kind === "r2"
      ? createR2RitualBundleStorage({ kind: "r2", ...storageConfig })
      : createMinioRitualBundleStorage({
          kind: "minio",
          ...storageConfig,
        });
  const publisherOptions = {
    publicationPolicyId: activePolicy,
    locations: storage.locations,
  };
  const publisher = createSqlRitualBundlePublisher(
    dependencies.database,
    dependencies.getVerifiedActorId,
    publisherOptions,
  );
  const publisher2 = createSqlRitualBundlePublisherV2(
    dependencies.database,
    dependencies.getVerifiedActorId,
    publisherOptions,
  );
  const loadSelection = createSqlRitualPublicationSelectionReader(
    dependencies.database,
    dependencies.getVerifiedActorId,
  );
  const loadSelection2 = createSqlRitualPublicationSelectionReaderV2(
    dependencies.database,
    dependencies.getVerifiedActorId,
  );
  const planDependencies = {
    publicDirectory: dependencies.publicDirectory,
    environment,
    readAuthorizedPrivateFile: dependencies.readAuthorizedPrivateFile,
    loadLegacySources: (sha256: readonly string[]) =>
      dependencies.database.transaction(
        (transaction: Parameters<typeof loadSqlLegacyRitualImageSources>[0]) =>
          loadSqlLegacyRitualImageSources(transaction, sha256),
        { isolationLevel: "repeatable read", accessMode: "read only" },
      ),
  };
  const publish = createRitualPublicationDispatch({
    probe: createSqlRitualPublicationProfileProbe(
      dependencies.database,
      dependencies.getVerifiedActorId,
    ),
    profile1: createRitualPublicationService({
      loadSelection,
      buildPrepared: createRitualPublicationPlanBuilder(planDependencies),
      publisher,
      storage,
    }),
    profile2: createRitualPublicationServiceV2({
      loadSelection: loadSelection2,
      buildPrepared: createRitualPublicationPlanBuilderV2(planDependencies),
      publisher: publisher2,
      storage,
    }),
  });
  const bundleReader = createSqlRitualSupportedBundleReader(
    dependencies.database,
    dependencies.getVerifiedActorId,
    { acceptedPublicationPolicyIds: policies },
  );
  const backfill = createRitualPublicationBackfillService({
    readPage: createSqlRitualPublicationBackfillReader(
      dependencies.database,
      dependencies.getVerifiedActorId,
      { publicationPolicyId: activePolicy },
    ),
    authorizeGlobalActor: createSqlRitualPublicationGlobalAdminChecker(
      dependencies.database,
      dependencies.getVerifiedActorId,
    ),
    hasCurrentBundle: (candidate, expectedActorId) =>
      bundleReader
        .getManifest({
          expectedActorId,
          ritualId: candidate.ritualId,
        })
        .then((manifest) => manifest !== null),
    publish,
  });
  return Object.freeze({
    publish,
    backfill,
    destroy: () => storage.destroy(),
  });
}

let runtime: ReturnType<typeof createRitualPublicationRuntime> | undefined;

export function getRitualPublicationRuntime() {
  return (runtime ??= createRitualPublicationRuntime(process.env, {
    database: db,
    getVerifiedActorId: getCurrentSqlUserId,
    publicDirectory: path.resolve(process.cwd(), "public"),
    readAuthorizedPrivateFile: readAuthorizedRitualFile,
  }));
}

/** Server-side post-save seam; committed source success never depends on its result. */
export function requestCurrentRitualPublication(
  input: unknown,
  signal?: AbortSignal,
) {
  return getRitualPublicationRuntime().publish(input, signal);
}

export function backfillCurrentRitualPublication(
  input: unknown,
  signal?: AbortSignal,
) {
  return getRitualPublicationRuntime().backfill(input, signal);
}
