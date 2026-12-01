import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderComponentImage } from "@/render/componentImage";
import { contentDisposition } from "@/render/componentImageUrl";
import { allTabletFiles, tabletFileLink, tabletFileQuery } from "@/seo/tablets";
import { STILLS } from "../../stills/stills";

/**
 * The Enochian tablets' images (plan 100), each tablet flat and as
 * pyramids, a PNG and an SVG of each under the tablet's page, drawn once
 * at build time by the image route's renderer as the kameas' squares and
 * the temple halls' files are (plan 062, decision 3): the canonical,
 * indexable copies, under names a download keeps. Beside them, each
 * tablet's committed 3D stills (plan 104), read from `stills/` at build
 * time. Anything else is a 404 that renders nothing. The pages are in
 * `(public)`; this handler sits beside the tool's components, one segment
 * below each page's URL, since a route handler may not share a segment
 * with a page.
 */
export const dynamicParams = false;

/** What browsers and the CDN may do with a tablet's file: as the halls'. */
const TABLET_FILE_CACHE_CONTROL = "public, max-age=0, must-revalidate";

export function generateStaticParams() {
  return [
    ...allTabletFiles().map(({ tablet, file }) => ({
      tablet,
      file: file.name,
    })),
    ...STILLS.map((still) => ({ tablet: still.tablet, file: still.file })),
  ];
}

/** A drawn file, or a committed still, with its type and its hash. */
async function fileOf(id: string, name: string) {
  const still = STILLS.find((each) => each.tablet === id && each.file === name);
  if (still)
    return {
      // Read only while the route prerenders, as the cards' art is. The
      // folder is spelled out, not STILLS_DIR: under webpack an imported
      // constant is a module's property the file tracer cannot evaluate,
      // and two unknown parts after the root (it, then `name`) make it
      // glob the whole repository into this function, `.git` and
      // `.next/lock` included; Vercel's build failed on the lock. One
      // unknown part, as `name` alone here, it follows. stills.test.ts keeps
      // the folder equal to STILLS_DIR; scripts/checkTraceBuild.mts catches
      // a repeat anywhere.
      bytes: await readFile(
        path.join(
          /*turbopackIgnore: true*/ process.cwd(),
          "src/app/enochian/tablets/stills",
          name,
        ),
      ),
      contentType: "image/webp",
      sha256: still.sha256,
    };
  const found = allTabletFiles().find(
    (entry) => entry.tablet === id && entry.file.name === name,
  );
  if (!found) return undefined;
  const { tablet, file } = found;
  return renderComponentImage(
    tabletFileLink(tablet, file.drawing).slug,
    tabletFileQuery(tablet, file),
  );
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/enochian/tablets/[tablet]/[file]">,
) {
  const { tablet, file: name } = await params;
  const image = await fileOf(tablet, name);
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(image.bytes, {
    headers: {
      "Content-Type": image.contentType,
      "Content-Disposition": contentDisposition("inline", name),
      "X-Content-Type-Options": "nosniff",
      // Stable names, not content-addressed: a tablet keeps its URL if its
      // drawing improves, so a browser revalidates against the ETag every
      // time (plan 062, decision 7).
      "Cache-Control": TABLET_FILE_CACHE_CONTROL,
      ETag: `"${image.sha256}"`,
    },
  });
}
