import { describe, expect, it } from "vitest";
import {
  GATEWAY_JS_CEILING,
  HALL_JS_CEILING,
  htmlScripts,
  LAZY_JS_CEILING,
  OFFICER_JS_CEILING,
  precacheUrls,
  type ThreeBuild,
  threeBuildProblems,
} from "./checkThreeBuild.mts";

const THREE = "static/chunks/c23c07e0.85c2.js";
const VIEW = "static/chunks/tablet3d.5544.js";
const SHARED = "static/chunks/3441-f3e7.js";
const PAGE = "static/chunks/app/enochian/tablets/page-1a2b.js";
const MAIN = "static/chunks/main-app-9f8e.js";
/** The tool's flat drawing, with the pyramids' rules and side symbols. */
const RULES = "static/chunks/5120-ab12.js";
const PYRAMIDS = "static/chunks/app/enochian/tablets/pyramids/page-3c4d.js";

/** A worker whose precache lists these files, as Serwist writes it. */
const worker = (...files: string[]) =>
  `self.__SW_MANIFEST=[${files.map((file) => `{'revision':null,'url':'/_next/${file}'}`).join(",")}];`;

/** A build that keeps the 3D view off the flat page. */
const good = (): ThreeBuild => ({
  threeChunks: {
    chunks: [
      { id: 1506, files: [VIEW] },
      { id: 9654, files: [THREE] },
    ],
    lazyFiles: [THREE, SHARED, VIEW],
    rules: [
      { files: [RULES], modules: ["TabletPyramids.ts", "pyramidMarks.tsx"] },
    ],
  },
  buildManifest: { rootMainFiles: [MAIN], polyfillFiles: [] },
  clientManifests: {
    "/enochian/tablets/page": {
      clientModules: {
        // Ids and files in turn, as Next writes them.
        tablets: { chunks: ["8123", PAGE] },
        loader: { chunks: ["8123", PAGE] },
      },
    },
    "/_not-found/page": {
      clientModules: { theme: { chunks: ["3441", SHARED] } },
    },
  },
  serviceWorker: worker(MAIN, PAGE, SHARED, "static/css/a.css"),
  gzipBytes: () => 10 * 1024,
  pyramidsFirstLoad: [`/_next/${MAIN}`, `/_next/${PYRAMIDS}`],
});

describe("checkThreeBuild (plan 101, invariant 3)", () => {
  it("passes a build that keeps the 3D view off the flat page", () => {
    expect(threeBuildProblems(good())).toEqual({
      problems: [],
      officerBytes: 0,
      hallBytes: 0,
      gatewayBytes: 0,
      lazyBytes: 30 * 1024,
    });
  });

  it("charges shared files once to each view and enforces the separate ceilings", () => {
    const build = good();
    const chunks = build.threeChunks!;
    chunks.tabletFiles = [...chunks.lazyFiles];
    chunks.hallFiles = [THREE, SHARED, "hall.js"];
    chunks.officerFiles = [...chunks.hallFiles, "officers.js"];
    chunks.gatewayFiles = [
      ...chunks.hallFiles,
      "gateway.js",
      `/_next/${THREE}`,
    ];
    chunks.lazyFiles.push("hall.js", "officers.js", "gateway.js");
    // All views pay for THREE and SHARED. Exercise each boundary even
    // when the budgets change independently.
    const measure = (excess: number) => {
      build.gzipBytes = (file) => {
        if (file === "gateway.js") return GATEWAY_JS_CEILING - HALL_JS_CEILING;
        if (file === "hall.js") return HALL_JS_CEILING - 20 * 1024 + excess;
        if (file === "officers.js") return OFFICER_JS_CEILING - HALL_JS_CEILING;
        return 10 * 1024;
      };
      return threeBuildProblems(build);
    };
    expect(measure(0).problems).toEqual([]);
    expect(measure(1)).toEqual({
      lazyBytes: 30 * 1024,
      gatewayBytes: GATEWAY_JS_CEILING + 1,
      officerBytes: OFFICER_JS_CEILING + 1,
      hallBytes: HALL_JS_CEILING + 1,
      problems: [
        expect.stringMatching(/VR gateway lazy JS/),
        expect.stringMatching(/officer lazy JS/),
        expect.stringMatching(/hall lazy JS/),
      ],
    });
  });

  it("flags a gateway script on first load or in the precache", () => {
    const build = good();
    const file = "static/chunks/vr.js";
    build.threeChunks!.chunks.push({ id: 119, files: [file] });
    build.clientManifests["/vr/page"] = {
      clientModules: { launcher: { chunks: ["119", file] } },
    };
    build.serviceWorker = worker(MAIN, PAGE, SHARED, file);
    expect(threeBuildProblems(build).problems).toEqual([
      `${file} is on the first load of /vr/page`,
      `${file} is in the service worker's precache`,
    ]);
  });

  it("reads Serwist's precache list, quoted either way", () => {
    expect(
      precacheUrls(`[{"revision":"1","url":"/a.js"},{url:'/b.js'}]`),
    ).toEqual(["/a.js", "/b.js"]);
  });

  it("fails when the list is empty, so a lost import cannot pass", () => {
    for (const threeChunks of [null, { chunks: [], lazyFiles: [] }])
      expect(
        threeBuildProblems({ ...good(), threeChunks }).problems,
      ).toContainEqual(expect.stringMatching(/lists no chunk/));
  });

  it("fails when a 3D chunk is on any page's first load", () => {
    const shared = good();
    shared.buildManifest.rootMainFiles = [MAIN, `/${THREE}`];
    expect(threeBuildProblems(shared).problems).toContain(
      `${THREE} is on the first load of every page (rootMainFiles)`,
    );
    const polyfill = good();
    polyfill.buildManifest.polyfillFiles = [VIEW];
    expect(threeBuildProblems(polyfill).problems).toContain(
      `${VIEW} is on the first load of every page (polyfillFiles)`,
    );
    const page = good();
    page.clientManifests["/enochian/tablets/page"].clientModules = {
      loader: { chunks: ["1506", VIEW] },
    };
    expect(threeBuildProblems(page).problems).toContain(
      `${VIEW} is on the first load of /enochian/tablets/page`,
    );
  });

  it("reads chunks Next writes with a deployment's query, or encoded", () => {
    // Vercel sets NEXT_DEPLOYMENT_ID, and Next then writes every client
    // manifest chunk as `encodeURIPath(file)?dpl=<id>`.
    const dpl = (file: string) => `/_next/${encodeURI(file)}?dpl=dpl_abc`;
    const build = good();
    delete build.clientManifests["/_not-found/page"];
    build.clientManifests["/enochian/tablets/page"].clientModules = {
      loader: { chunks: ["1506", dpl(VIEW)] },
      theme: { chunks: ["3441", dpl(SHARED)] },
      app: { chunks: ["77", dpl("static/chunks/app/[tablet]/page-1.js")] },
    };
    build.serviceWorker = worker(
      MAIN,
      PAGE,
      "static/chunks/app/%5Btablet%5D/page-1.js",
    );
    expect(threeBuildProblems(build).problems).toEqual([
      `${VIEW} is on the first load of /enochian/tablets/page`,
      `${SHARED} is on a first load but not precached`,
    ]);
  });

  it("fails when a 3D chunk is precached", () => {
    const build = good();
    build.serviceWorker = worker(MAIN, PAGE, SHARED, THREE);
    expect(threeBuildProblems(build).problems).toEqual([
      `${THREE} is in the service worker's precache`,
    ]);
  });

  it("fails when leaving the 3D chunks out leaves out another page's chunk", () => {
    const build = good();
    build.serviceWorker = worker(MAIN, PAGE);
    expect(threeBuildProblems(build).problems).toEqual([
      `${SHARED} is on a first load but not precached`,
    ]);
  });

  it("fails without a service worker or a precache list to read", () => {
    expect(
      threeBuildProblems({ ...good(), serviceWorker: null }).problems,
    ).toEqual(["no service worker to read"]);
    expect(
      threeBuildProblems({ ...good(), serviceWorker: "self.x=[]" }).problems,
    ).toEqual(["the service worker has no precache list to read"]);
  });

  it("fails without client manifests, except on Vercel", () => {
    const build = { ...good(), clientManifests: {} };
    expect(threeBuildProblems(build).problems).toEqual([
      "no client reference manifests to read",
    ]);
    expect(threeBuildProblems({ ...build, vercel: true }).problems).toEqual([]);
  });

  it("fails when the lazy JS is over its ceiling", () => {
    const build = { ...good(), gzipBytes: () => LAZY_JS_CEILING / 2 };
    expect(threeBuildProblems(build).problems).toEqual([
      "the lazy JS is 300.0 KB gzipped, over its 200 KB",
    ]);
  });

  it("fails when the pyramids' rules or side symbols are in the 3D view's lazy JS or on the pyramids page's first load (plan 108)", () => {
    const rule = `${RULES} (TabletPyramids.ts and pyramidMarks.tsx)`;
    const lazy = good();
    lazy.threeChunks?.lazyFiles.push(RULES);
    expect(threeBuildProblems(lazy).problems).toEqual([
      `${rule} is in the 3D view's lazy JS`,
    ]);
    const page = good();
    page.pyramidsFirstLoad = [
      `/_next/${MAIN}`,
      `/_next/${PYRAMIDS}`,
      `/_next/${RULES}`,
    ];
    expect(threeBuildProblems(page).problems).toEqual([
      `${rule} is on the pyramids page's first load`,
    ]);
    // Without the page to read, except on Vercel.
    expect(
      threeBuildProblems({ ...good(), pyramidsFirstLoad: null }).problems,
    ).toEqual(["no prerendered pyramids page to read"]);
    // Its scripts read as none, or as none of its own or the root's.
    for (const pyramidsFirstLoad of [[], ["/_next/static/chunks/9.js"]])
      expect(
        threeBuildProblems({ ...good(), pyramidsFirstLoad }).problems,
      ).toEqual(["cannot read the pyramids page's scripts from its HTML"]);
    // The page's own chunk alone is enough to read it by.
    expect(
      threeBuildProblems({
        ...good(),
        pyramidsFirstLoad: [`/_next/${PYRAMIDS}`],
      }).problems,
    ).toEqual([]);
  });

  it("reads a page's scripts from its HTML", () => {
    expect(
      htmlScripts(
        `<link rel="preload" href="/a.js"/><script src="/_next/static/chunks/b.js" async=""></script><script>self.x=1</script><script nomodule="" src="/_next/static/chunks/c.js"></script>`,
      ),
    ).toEqual(["/_next/static/chunks/b.js", "/_next/static/chunks/c.js"]);
  });

  it("fails when the plugin finds no chunk holding the rules or the side symbols, its matcher gone blind (plan 108)", () => {
    for (const rules of [undefined, []]) {
      const build = good();
      if (build.threeChunks) build.threeChunks.rules = rules;
      expect(threeBuildProblems(build).problems).toEqual([
        "three-chunks.json lists no chunk holding TabletPyramids.ts: the plugin's RULES_MODULES no longer finds it",
        "three-chunks.json lists no chunk holding pyramidMarks.tsx: the plugin's RULES_MODULES no longer finds it",
      ]);
    }
    const one = good();
    if (one.threeChunks)
      one.threeChunks.rules = [
        { files: [RULES], modules: ["pyramidMarks.tsx"] },
      ];
    expect(threeBuildProblems(one).problems).toEqual([
      "three-chunks.json lists no chunk holding TabletPyramids.ts: the plugin's RULES_MODULES no longer finds it",
    ]);
  });
});
