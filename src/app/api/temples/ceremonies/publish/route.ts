import { ceremonyEditorHttp } from "@/temples/ceremonyEditorRuntime";

export const runtime = "nodejs";

/** Private bounded ceremony editor transport; the kernel rechecks current authority. */
export async function POST(request: Request) {
  return ceremonyEditorHttp.publish(request);
}
