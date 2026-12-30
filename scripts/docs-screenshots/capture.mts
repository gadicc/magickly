/**
 * Regenerates the images used by the help pages, from synthetic data only.
 * See scripts/docs-screenshots/README.md.
 *
 *   pnpm docs-screenshots:seed      # once, idempotent
 *   pnpm docs-screenshots:capture   # with `./dev` running on :3004
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Browser } from "./browser.mts";
import { captureStills, STILL_FLAGS } from "./stills.mts";
import { SCREENSHOT_TEMPLE } from "./temple.ts";

const base = process.env.DOCS_SCREENSHOTS_ORIGIN ?? "http://localhost:3004";
const outDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/app/help/temples/images",
);
const only = process.argv.slice(2);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = [1100, 800] as const;
const PHONE = [390, 844] as const;
const text = (t: string) => JSON.stringify(t);

type Persona = "creator" | "reader";

interface Shot {
  /** File name under src/app/help/temples/images, without extension. */
  name: string;
  /** Clear any unsaved form state before navigating to the next shot. */
  after?: (b: Browser) => Promise<void>;
  /** Who is signed in; a shot of public pages needs nobody. */
  persona?: Persona;
  /** Chromium flags the shot needs, added at launch. */
  flags?: readonly string[];
  /** Run only when named, never in a run of every shot. */
  optIn?: boolean;
  /**
   * Captures and writes its own files instead of one image here, and
   * returns what it wrote, for the log.
   */
  capture?: (b: Browser) => Promise<string[]>;
  viewport?: readonly [number, number];
  /** Page to open; may be computed from links on an earlier page. */
  open: (b: Browser) => Promise<void>;
  /** Clip expression; omitted means the whole viewport. */
  clip?: string;
  /** CSS pixels kept around the clipped elements. */
  padding?: number;
}

async function hrefOf(
  b: Browser,
  path: string,
  selector: string,
  label: string,
) {
  await b.goto(base + path);
  await b.waitFor(
    `[...document.querySelectorAll(${text(selector)})].some((e) => e.textContent.trim() === ${text(label)} || e.getAttribute('aria-label') === ${text(label)})`,
  );
  return b.evaluate<string>(
    `[...document.querySelectorAll(${text(selector)})].find((e) => e.textContent.trim() === ${text(label)} || e.getAttribute('aria-label') === ${text(label)}).getAttribute('href')`,
  );
}

const templeAdminPath = (b: Browser) =>
  hrefOf(b, "/temples/admin", "a", SCREENSHOT_TEMPLE.name);
const ritualPath = (b: Browser, title: string) =>
  hrefOf(b, "/gd/rituals", "a", title);

const creationArea = '[aria-label="Ritual creation area"]';
const editorReady = `!!document.querySelector('.cm-content, [contenteditable="true"]')`;

async function editor(b: Browser, mode: "visual" | "source" | "split") {
  const path = await ritualPath(b, "Neophyte 0=0");
  await b.goto(`${base}${path}/edit/semantic`);
  await b.waitFor(editorReady);
  await sleep(1500);
  // The switch's buttons read Source, Split and Visual.
  const label = mode.charAt(0).toUpperCase() + mode.slice(1);
  await b.click('[aria-label="Editor layout"] button', label);
  await sleep(800);
}

/**
 * Readers only receive a ritual once its saved version is published, which
 * seeding does not do; press Publish in the editor like an administrator would.
 */
async function publish(b: Browser, title: string) {
  const path = await ritualPath(b, title);
  await b.goto(`${base}${path}/edit/semantic`);
  await b.waitFor(editorReady);
  await sleep(1500);
  await b.click("button", "Publish");
  await b.waitFor(
    `document.body.innerText.includes('ublished for download')`,
    60_000,
  );
}

const shots: Shot[] = [
  {
    // The 3D view's stills for the pyramids page and the tablets' pages
    // (plan 104), into src/app/enochian/tablets/stills: see stills.mts.
    name: "tablet-stills",
    flags: STILL_FLAGS,
    optIn: true,
    open: async () => {},
    capture: (b) => captureStills(b, base),
  },
  {
    name: "(publish)",
    persona: "creator",
    open: (b) => publish(b, "Neophyte 0=0"),
  },
  {
    name: "my-temples",
    persona: "reader",
    viewport: [1000, 600],
    open: (b) => b.goto(`${base}/temples`),
  },
  {
    name: "participant-settings",
    after: async (b) => {
      await b.click("button", "Reset draft to document defaults");
      await b.waitFor(
        `!!document.querySelector('form button[type="submit"]:disabled')`,
      );
    },
    persona: "reader",
    viewport: [640, 900],
    open: async (b) => {
      await b.goto(`${base}/temples`);
      const path = await b.evaluate<string>(`
        [...document.querySelectorAll("li bdi")]
          .find(e => e.textContent === ${text(SCREENSHOT_TEMPLE.name)})
          .closest("li").querySelector('a[href*="/participant-settings/"]').getAttribute("href")
      `);
      await b.goto(base + path);
      await b.waitFor(`!!document.querySelector('form [role="combobox"]')`);
      await b.click('form [role="combobox"]');
      await b.click('[role="option"]', "Soror");
      await b.waitFor(
        `document.querySelector('form [role="combobox"]').textContent === "Soror"`,
      );
    },
    clip: `[document.querySelector('form [role="combobox"]').closest('form')]`,
  },
  {
    name: "create-temple",
    persona: "creator",
    open: (b) => b.goto(`${base}/temples/admin`),
    clip: `[...byTextAll('h5', 'Create a new temple'), document.querySelector('form')]`,
  },
  {
    name: "members",
    persona: "creator",
    open: async (b) => b.goto(base + (await templeAdminPath(b))),
    clip: `[...byTextAll('h5', ${text(SCREENSHOT_TEMPLE.name + " Temple")}), document.querySelector('table').closest('.MuiTableContainer-root')]`,
  },
  {
    name: "hemisphere",
    persona: "creator",
    viewport: [660, 750],
    open: async (b) => {
      await b.goto(base + (await templeAdminPath(b)));
      await b.waitFor("!!document.querySelector('#hemisphere select')");
    },
    clip: `[document.getElementById('hemisphere')]`,
  },
  {
    name: "installation",
    persona: "creator",
    viewport: [680, 960],
    open: async (b) => {
      await b.goto(base + (await templeAdminPath(b)));
      await b.waitFor(
        `[...document.querySelectorAll('button')].some(e => e.textContent === "Add installation" && !e.disabled)`,
      );
      await b.click("button", "Add installation");
      const form = 'form:has(input[type="datetime-local"])';
      await b.waitFor(`!!document.querySelector(${text(form)})`);
      await b.waitFor(
        `!!document.querySelector(${text(form + " input")}).value`,
      );
      await b.waitFor(
        "document.querySelector('form:has(input[type=datetime-local]) input[role=combobox]')?.value === 'Asia/Jerusalem'",
      );
      await b.click(`${form} h6`);
    },
    clip: `[document.querySelector('form:has(input[type="datetime-local"])')]`,
  },
  {
    name: "join-code",
    persona: "creator",
    open: async (b) => b.goto(base + (await templeAdminPath(b))),
    clip: `[...byTextAll('h6', 'Join information'), document.querySelector('canvas, svg[aria-label^="Join"], img[aria-label^="Join"]'), ...byTextAll('button', 'Turn off invitations')]`,
  },
  {
    name: "edit-member",
    persona: "creator",
    open: async (b) => {
      const path = await templeAdminPath(b);
      const edit = await hrefOf(b, path, "a", "Edit Synthetic Member B");
      await b.goto(base + edit);
    },
    clip: `[document.querySelector('h5'), ...document.querySelectorAll('form')]`,
  },
  {
    name: "remove-member",
    persona: "creator",
    open: async (b) => {
      const path = await templeAdminPath(b);
      const edit = await hrefOf(b, path, "a", "Edit Synthetic Member B");
      await b.goto(base + edit);
      await b.click("button", "Remove from temple");
      await b.waitFor(
        `[...document.querySelectorAll('.MuiDialog-paper')].some((e) => e.textContent.includes('Remove member'))`,
      );
      await sleep(500);
    },
    clip: `[...document.querySelectorAll('.MuiDialog-paper')].filter((e) => e.textContent.includes('Remove member'))`,
    padding: 0,
  },
  {
    name: "create-ritual",
    persona: "creator",
    open: async (b) => {
      await b.goto(`${base}/gd/rituals`);
      await b.waitFor(`document.body.innerText.includes('Create ritual')`);
      await b.type(`${creationArea} input`, "Opening for new members");
      await b.click(".MuiTextField-root", "Visibility");
      await b.click(`[role="option"]`, SCREENSHOT_TEMPLE.name);
      await b.waitFor(`document.body.innerText.includes('Min Grade')`);
    },
    clip: `[document.querySelector(${text(creationArea)})]`,
    padding: 6,
  },
  {
    name: "ritual-access",
    persona: "creator",
    viewport: [1100, 800],
    open: async (b) => {
      const path = await ritualPath(b, "Zelator 1=10 (sample)");
      await b.goto(`${base}${path}/edit/semantic`);
      await b.waitFor(editorReady);
      await sleep(1500);
      await b.click("button", "More editor actions");
      await sleep(400);
      await b.click("li", "Who can read this ritual");
      await b.waitFor(
        `document.body.innerText.includes('can currently be read by')`,
      );
      await sleep(500);
    },
    clip: `[...document.querySelectorAll('.MuiDialog-paper')].filter((e) => e.textContent.includes('Who can read this ritual'))`,
    padding: 0,
  },
  {
    name: "delete-ritual",
    persona: "creator",
    viewport: [1100, 800],
    open: async (b) => {
      const path = await ritualPath(b, "Zelator 1=10 (sample)");
      await b.goto(`${base}${path}/edit/semantic`);
      await b.waitFor(editorReady);
      await sleep(1500);
      await b.click("button", "More editor actions");
      await sleep(400);
      await b.click("li", "Delete ritual");
      // Framed without confirming: the sample stays live.
      await b.waitFor(
        `document.body.innerText.includes('lose online access now')`,
      );
      await sleep(500);
    },
    clip: `[...document.querySelectorAll('.MuiDialog-paper')].filter((e) => e.textContent.includes('Delete “'))`,
    padding: 0,
  },
  {
    name: "recently-deleted",
    persona: "creator",
    viewport: [1000, 800],
    open: async (b) => {
      await b.goto(`${base}/gd/rituals/deleted`);
      await b.waitFor(
        `document.body.innerText.includes('Retired opening (sample)')`,
      );
    },
    // The app bar's title is an h1 with the same text: frame the page's own.
    clip: `[byTextAll('h1', 'Recently deleted').at(-1), document.querySelector('[aria-label="Recently deleted rituals"]').closest('.MuiPaper-root')]`,
  },
  {
    name: "delete-permanently",
    persona: "creator",
    viewport: [1100, 800],
    open: async (b) => {
      await b.goto(`${base}/gd/rituals/deleted`);
      await b.waitFor(
        `document.body.innerText.includes('Retired opening (sample)')`,
      );
      await b.click("button", "Delete permanently");
      await b.waitFor(`!!document.querySelector('.MuiDialog-paper input')`);
      // Half the title: the button stays disabled, and nothing is confirmed.
      await b.type(".MuiDialog-paper input", "Retired open");
      await sleep(500);
    },
    clip: `[...document.querySelectorAll('.MuiDialog-paper')].filter((e) => e.textContent.includes('permanently'))`,
    padding: 0,
  },
  {
    name: "forum-settings",
    persona: "creator",
    viewport: [1000, 900],
    open: async (b) => {
      const path = await templeAdminPath(b);
      await b.goto(base + path);
      // Visible button text is CSS-uppercased; existing settings also use Update.
      await b.waitFor(`!!document.querySelector('input[name="apiKey"]')`);
    },
    clip: `[...byTextAll('h6', 'Forum'), document.querySelector('input[name="apiKey"]').closest('form')]`,
  },
  {
    name: "ritual-list-grade-1",
    persona: "reader",
    viewport: [1000, 800],
    open: (b) => b.goto(`${base}/gd/rituals`),
    // Stop at the last seeded grade-one ritual. The dev reader can also
    // have other synthetic test rituals after these two.
    clip: `[document.querySelector('table thead'), byTextAll('a', 'Zelator 1=10 (sample)')[0].closest('tr')]`,
    padding: 0,
  },
  {
    name: "editor-split",
    persona: "creator",
    viewport: [1280, 800],
    open: (b) => editor(b, "split"),
  },
  {
    name: "editor-source",
    persona: "creator",
    viewport: [1280, 800],
    open: (b) => editor(b, "source"),
  },
  {
    name: "editor-visual",
    persona: "creator",
    viewport: [1280, 800],
    open: (b) => editor(b, "visual"),
  },
  {
    name: "editor-phone",
    persona: "creator",
    viewport: PHONE,
    open: (b) => editor(b, "visual"),
  },
  {
    name: "temple-halls-phone",
    persona: "creator",
    viewport: PHONE,
    open: async (b) => {
      await b.goto(`${base}/gd/halls#temple=${SCREENSHOT_TEMPLE.slug}`);
      // The tab fetches Neophyte 0=0 to the device, then draws its hall.
      await b.waitFor(
        `!!document.querySelector('[role="tabpanel"]:not([hidden]) [data-drawn] svg')`,
        90_000,
      );
      await sleep(800);
    },
    clip: `[document.querySelector('[aria-label="Halls by temple"]').closest('.MuiTabs-root'), document.querySelector('[role="tabpanel"]:not([hidden])')]`,
  },
  {
    name: "reader-phone",
    persona: "reader",
    viewport: PHONE,
    open: async (b) => {
      const path = await ritualPath(b, "Neophyte 0=0");
      await b.goto(base + path);
      await b.waitFor(
        `document.body.innerText.includes('Opening of the Hall of the Neophytes')`,
      );
    },
  },
  {
    // Both rails beside the column (plan 089), a little into the opening so
    // directions show. Scrolling back up a step brings the app bar back.
    name: "reader-desktop",
    persona: "reader",
    viewport: [1440, 900],
    open: async (b) => {
      const path = await ritualPath(b, "Neophyte 0=0");
      await b.goto(base + path);
      await b.waitFor(
        `document.body.innerText.includes('Opening of the Hall of the Neophytes')`,
      );
      // The hall drawing fills the first screen; land on the first tasks
      // below it, past the opening title, so the section is marked.
      const y = `document.querySelector('[data-ritual-frame="task"]').getBoundingClientRect().top + window.scrollY - 260`;
      await b.evaluate(`window.scrollTo(0, ${y} + 100)`);
      await sleep(400);
      await b.evaluate(`window.scrollTo(0, ${y})`);
      await sleep(800);
    },
  },
];

const helpers = `
  const byTextAll = (sel, t) => [...document.querySelectorAll(sel)].filter((e) => e.textContent.trim() === t);
`;

async function signIn(b: Browser, persona: Persona) {
  await b.clearSiteData();
  await b.goto(`${base}/signin`);
  const label = persona === "creator" ? "Creator" : "Reader";
  // Recovery verifies browser storage before enabling local test sign-in.
  await b.waitFor(`(() => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${text(label)});
    return button && !button.disabled;
  })()`);
  await b.click("button", label);
  await b.waitFor(`location.pathname !== '/signin'`);
  await sleep(1500);
}

mkdirSync(outDir, { recursive: true });
// Every shot but the opt-in ones, or those named; the steps in
// parentheses before them run when a named shot signs someone in.
const named = shots.filter(
  (shot) =>
    !shot.name.startsWith("(") &&
    (only.length ? only.includes(shot.name) : !shot.optIn),
);
const chosen = shots.filter(
  (shot) =>
    named.includes(shot) ||
    (shot.name.startsWith("(") && named.some((each) => each.persona)),
);
const browser = await Browser.launch(undefined, [
  ...new Set(chosen.flatMap((shot) => shot.flags ?? [])),
]);
try {
  let current: Persona | null = null;
  let failed = 0;
  for (const shot of chosen) {
    try {
      if (shot.capture) {
        for (const line of await shot.capture(browser))
          console.log(`ok    ${shot.name}: ${line}`);
        continue;
      }
      if (shot.persona && shot.persona !== current) {
        await signIn(browser, shot.persona);
        current = shot.persona;
      }
      const [w, h] = shot.viewport ?? DESKTOP;
      await browser.viewport(w, h, w < 500);
      await shot.open(browser);
      await sleep(600);
      await browser.evaluate(
        `document.querySelectorAll('nextjs-portal').forEach((e) => e.remove()); ${helpers} window.byTextAll = byTextAll;`,
      );
      if (shot.name.startsWith("(")) {
        console.log(`ok    ${shot.name}`);
        continue;
      }
      const image = await browser.screenshot(shot.clip, shot.padding);
      await shot.after?.(browser);
      writeFileSync(join(outDir, `${shot.name}.webp`), image);
      console.log(`ok    ${shot.name} (${Math.round(image.length / 1024)} kB)`);
    } catch (error) {
      failed++;
      console.error(`FAIL  ${shot.name}: ${(error as Error).message}`);
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  await browser.close();
}
