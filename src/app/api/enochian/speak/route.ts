import { speakDependencies } from "@/app/enochian/translate/speak/dependencies";
import { respondToSpeak } from "@/app/enochian/translate/speak/respond";

export const runtime = "nodejs";
// Every part's call at once, each at most 40 s (`CALL_TIMEOUT_MS`, which a
// test holds below this), and the reservation before them.
export const maxDuration = 60;

/** The translator's Enochian read aloud (plan 116, §3). */
export function POST(request: Request) {
  return respondToSpeak(request, speakDependencies);
}
