"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import DocContext from "@/doc/context";
import { roles } from "@/doc/ritualBlocks/roles";
import type { RitualBrowserScopeV2 } from "@/doc/ritualBrowserAdaptersV2Factory";
import UiText from "@/i18n/UiText";

const VerifiedEditor = dynamic(
  () =>
    import("@/doc/RitualVerifiedEditorV2").then(
      (m) => m.RitualVerifiedEditorV2,
    ),
  {
    ssr: false,
    loading: () => <UiText message={/*i18n*/ "Loading ritual editor…"} />,
  },
);
const readingContext = { vars: {}, roles };

/** The verified client fetches and validates its own current grant and source. */
export default function ParticipantEditorShell(scope: RitualBrowserScopeV2) {
  // A route refresh can bring a newer head (including our own Save).
  // Only a new account/ritual or an explicit reopen may replace this owner.
  const [generation] = useState(scope.generation);
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} tabIndex={-1}>
      <DocContext.Provider value={readingContext}>
        <VerifiedEditor
          {...scope}
          generation={generation}
          revealForRecovery={() => root.current?.focus()}
        />
      </DocContext.Provider>
    </div>
  );
}
