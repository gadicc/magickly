import "server-only";

import { getCurrentSqlUserId } from "../auth/session";
import { db } from "../db/neonFull";
import type { SqlRitualReadDatabase } from "../doc/sqlReads";
import { resolveRitualRouteId } from "../doc/sqlRitualRoute";
import { readRitualStorageConfig } from "../files/ritualStorageConfig";
import {
  createMinioRitualBundleStorage,
  createR2RitualBundleStorage,
} from "./r2RitualBundleStorage";
import { readSupportedRitualBundleAsset } from "./readRitualBundleAsset";
import { isRitualBundlePublicationPolicyId } from "./ritualBundlePublication";
import {
  createRitualHttpHandlers,
  type RitualHttpServices,
} from "./ritualHttp";
import { createSqlRitualPermissionChecker } from "./sqlPermissionCheck";
import { createSqlRitualReadPermissionChecker } from "./sqlReadPermissionCheck";
import {
  createSqlRitualBundleReader,
  createSqlRitualSupportedBundleReader,
} from "./sqlRitualBundleReads";
import {
  createRitualCatalogHandler,
  createSqlRitualCatalogReader,
} from "./sqlRitualCatalog";

type RuntimeEnvironment = Readonly<Record<string, string | undefined>>;
interface RuntimeDependencies {
  db: SqlRitualReadDatabase;
  getVerifiedActorId(): Promise<string | null>;
}

const BUNDLE_PREFIX = "ritual-bundles";
const RESERVED_FILE_PREFIXES = ["ritual-staging", "ritual-files"] as const;

function stringArray(value: string | undefined): string[] | null {
  if (value === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) &&
      parsed.every((row) => typeof row === "string")
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function publicationPolicies(environment: RuntimeEnvironment): string[] {
  const values = stringArray(
    environment.MAGICKLI_RITUAL_BUNDLE_PUBLICATION_POLICY_IDS,
  );
  return values &&
    values.length <= 32 &&
    values.every(isRitualBundlePublicationPolicyId)
    ? [...new Set(values)]
    : [];
}

function bundleStorage(environment: RuntimeEnvironment) {
  try {
    const upload = readRitualStorageConfig(environment);
    const config = {
      endpoint: upload.endpoint,
      bucket: upload.bucket,
      credentials: upload.credentials,
      bundlePrefix: BUNDLE_PREFIX,
      reservedPrefixes: RESERVED_FILE_PREFIXES,
    };
    return upload.kind === "r2"
      ? createR2RitualBundleStorage({ kind: "r2", ...config })
      : createMinioRitualBundleStorage({ kind: "minio", ...config });
  } catch {
    return null;
  }
}

/**
 * Compose existing SQL policy and byte services from explicit deployment input.
 * Missing or malformed policy/provider settings stay unavailable; no ambient AWS
 * configuration, public URL, fallback bucket, or network probe is attempted.
 */
export function createSqlRitualRuntime(
  environment: RuntimeEnvironment,
  dependencies: RuntimeDependencies,
) {
  const policies = publicationPolicies(environment);
  const reader = createSqlRitualBundleReader(
    dependencies.db,
    dependencies.getVerifiedActorId,
    { acceptedPublicationPolicyIds: policies },
  );
  const supported = createSqlRitualSupportedBundleReader(
    dependencies.db,
    dependencies.getVerifiedActorId,
    { acceptedPublicationPolicyIds: policies },
  );
  const storage = bundleStorage(environment);
  const services: RitualHttpServices = {
    resolveRouteAlias: (alias) => resolveRitualRouteId(dependencies.db, alias),
    checkPermission: createSqlRitualPermissionChecker(
      dependencies.db,
      dependencies.getVerifiedActorId,
    ),
    getManifest: reader.getManifest,
    readAsset: (input, signal) =>
      storage
        ? readSupportedRitualBundleAsset(supported, storage, input, { signal })
        : Promise.resolve(null),
  };
  const catalog = createSqlRitualCatalogReader(
    dependencies.db,
    dependencies.getVerifiedActorId,
    {
      acceptedPublicationPolicyIds: policies,
      deliveryAvailable: storage !== null,
    },
  );
  return Object.freeze({
    handlers: {
      ...createRitualHttpHandlers(services, {
        read: {
          checkPermission: createSqlRitualReadPermissionChecker(
            dependencies.db,
            dependencies.getVerifiedActorId,
          ),
          getManifest: supported.getManifest,
        },
      }),
      catalog: createRitualCatalogHandler(catalog),
    },
    publicationPoliciesConfigured: policies.length > 0,
    storageConfigured: storage !== null,
  });
}

let runtime: ReturnType<typeof createSqlRitualRuntime> | undefined;

/** One validated server runtime; Next supplies `.env*` before this is evaluated. */
export function getSqlRitualRuntime() {
  return (runtime ??= createSqlRitualRuntime(process.env, {
    db,
    getVerifiedActorId: getCurrentSqlUserId,
  }));
}
