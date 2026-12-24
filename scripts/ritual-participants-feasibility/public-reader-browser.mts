import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { Browser } from "../docs-screenshots/browser.mts";
import { nativeFlightBuildId } from "./public-reader-build.mts";

// Test-only instrumentation of this fresh window; never shipped in the app.
const instrumentation = `(() => {
  const probe = window.__publicReaderProbe = { errors: [], resources: [], requests: [], writes: [], activeRequests: 0 };
  performance.setResourceTimingBufferSize(10000);
  performance.addEventListener('resourcetimingbufferfull', () => probe.errors.push('Resource timing buffer full'));
  const report = value => { try { return String(value?.stack || value); } catch { return 'unprintable error'; } };
  const original = console.error;
  console.error = (...args) => { probe.errors.push(args.map(report).join(' ')); original.apply(console, args); };
  addEventListener('error', event => {
    if (event.target !== window) probe.resources.push({ tag: event.target?.tagName, url: event.target?.currentSrc || event.target?.src || event.target?.href || '' });
    else probe.errors.push(report(event.error || event.message));
  }, true);
  addEventListener('unhandledrejection', event => probe.errors.push(report(event.reason)));
  const fetchOriginal = window.fetch;
  window.fetch = async function(input, options) {
    probe.requests.push({ kind: 'fetch', url: String(input?.url || input), method: options?.method || input?.method || 'GET' });
    probe.activeRequests++;
    try { return await fetchOriginal.apply(this, arguments); }
    finally { probe.activeRequests--; }
  };
  const xhrInfo = new WeakMap(), xhrOpen = XMLHttpRequest.prototype.open, xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    xhrInfo.set(this, { kind: 'xhr', method: String(method), url: String(url) });
    return xhrOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    probe.requests.push(xhrInfo.get(this)); probe.activeRequests++;
    let ended = false;
    const done = () => { if (!ended) { ended = true; probe.activeRequests--; } };
    this.addEventListener('loadend', done, { once: true });
    try { return xhrSend.apply(this, arguments); } catch(error) { done(); throw error; }
  };
  const beacon = navigator.sendBeacon;
  navigator.sendBeacon = function(url) {
    probe.requests.push({ kind: 'beacon', url: String(url), method: 'POST' });
    return beacon.apply(this, arguments);
  };
  const methods = [
    [Storage.prototype, ['setItem', 'removeItem', 'clear']],
    [IDBObjectStore.prototype, ['add', 'put', 'delete', 'clear']],
    [IDBFactory.prototype, ['open', 'deleteDatabase']],
    [History.prototype, ['pushState', 'replaceState']],
  ];
  if (typeof Cache !== 'undefined') methods.push([Cache.prototype, ['put', 'add', 'addAll', 'delete']]);
  if (typeof CacheStorage !== 'undefined') methods.push([CacheStorage.prototype, ['open', 'delete']]);
  if (globalThis.cookieStore) methods.push([Object.getPrototypeOf(cookieStore), ['set', 'delete']]);
  for (const [prototype, names] of methods) for (const name of names) {
    const original = prototype[name];
    prototype[name] = function() { probe.writes.push(prototype.constructor.name + '.' + name); return original.apply(this, arguments); };
  }
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  if (!cookie?.get || !cookie?.set) throw Error('Missing native cookie descriptor');
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: cookie.configurable, enumerable: cookie.enumerable, get: cookie.get,
    set(value) { probe.writes.push('Document.cookie'); return cookie.set.call(this, value); },
  });
})();`;
const reading = "document.querySelector('[aria-label=\"Ritual reading\"]')";
const form =
  "document.querySelector('form[aria-label=\"Reading settings for Stolistes\"]')";
const image = "document.querySelector('img[alt=\"Synthetic illustration\"]')";
interface BrowserCase {
  index: number;
  title: string;
  forbidden: string[];
}
/** Owned Chromium acceptance against the real running app, without network mocks. */
export async function checkPublicReaderBrowser(options: {
  origin: string;
  output: string;
  buildId: string;
  cookie: string;
  viewerId: string;
  cases: BrowserCase[];
  literal: string;
  fileUrl: string;
  imageSha: string;
  imageLength: number;
  setImageRevoked(revoked: boolean): Promise<void>;
}) {
  const { origin, output } = options;
  const gates: object[] = [];
  let browser: Browser | undefined, other: Browser | undefined;
  let phase = "browser-ownership";
  const profileRoot = process.env.TMPDIR!;
  assert(/^\/tmp\/mpr-[A-Za-z0-9]+$/.test(profileRoot));
  const liveProfiles = () =>
    readdirSync(profileRoot).filter((name) =>
      name.startsWith("docs-screenshots-"),
    );
  assert.deepEqual(liveProfiles(), []);
  const url = (index: number) =>
    origin + "/doc/019af087-0000-7000-8000-" + String(index).padStart(12, "0");
  const minimized = (payload: string, entry: BrowserCase, positive = true) => {
    for (const value of entry.forbidden)
      assert(
        !payload.includes(value),
        `Native browser identity leak: ${value}`,
      );
    if (positive)
      assert(
        payload.includes(options.literal),
        "Public literal remains present",
      );
  };
  const collect = async () =>
    browser!.evaluate<{
      errors: string[];
      resources: { tag: string; url: string }[];
      requests: { kind: string; url: string; method: string }[];
      writes: string[];
      activeRequests: number;
    }>("window.__publicReaderProbe");
  const observedDeploymentResources = new Set<string>();
  const optionalLocalFontFallbacks = new Set<string>();
  const deploymentResources = new Set([
    origin + "/_vercel/insights/script.js",
    origin + "/_vercel/speed-insights/script.js",
  ]);
  const clean = async () => {
    await browser!.evaluate("document.fonts.ready.then(() => true)");
    assert(
      await browser!.evaluate(`performance.getEntriesByType('resource')
      .filter(e => /\\.(?:woff2?|ttf|otf)(?:[?]|$)/.test(new URL(e.name).pathname))
      .every(e => e.responseStatus === 200 && e.decodedBodySize > 0)`),
      "Every observed font response succeeds in each clean case",
    );
    const fontFaces = await browser!.evaluate<{
      failed: string[];
      optionalLocal: string[];
    }>(`(() => {
      const faces = [...document.fonts], normal = family => family.replace(/^['"]|['"]$/g, '');
      const rules = [...document.styleSheets].flatMap(sheet => {
        try { return [...sheet.cssRules].filter(rule => rule.type === CSSRule.FONT_FACE_RULE); }
        catch { return []; }
      });
      const failed = [], optionalLocal = [];
      for (const face of faces.filter(face => face.status === 'error')) {
        const family = normal(face.family), primary = family.endsWith(' Fallback') ? family.slice(0, -9) : null;
        const matching = rules.filter(rule => normal(rule.style.getPropertyValue("font-family")) === family);
        // Next generates an optional local Arial metric fallback. Missing that
        // OS font is harmless only when the real primary face is loaded and
        // this family's complete CSS source is that one local lookup.
        if (primary && matching.length === faces.filter(f => normal(f.family) === family).length && matching.length > 0 &&
            matching.every(rule => rule.style.getPropertyValue('src') === 'local("Arial")') &&
            faces.some(f => normal(f.family) === primary && f.status === 'loaded')) optionalLocal.push(family);
        else failed.push(family);
      }
      return {failed, optionalLocal};
    })()`);
    assert.deepEqual(
      fontFaces.failed,
      [],
      "No failed required FontFace in each clean case",
    );
    for (const family of fontFaces.optionalLocal)
      optionalLocalFontFallbacks.add(family);
    const report = await collect();
    for (const { url } of report.resources)
      if (deploymentResources.has(url)) observedDeploymentResources.add(url);
    assert.deepEqual(
      report.errors,
      [],
      "No browser console/runtime/hydration errors",
    );
    assert.deepEqual(
      report.resources.filter(({ url }) => !deploymentResources.has(url)),
      [],
      "No failed app resources; deployment-only analytics reported separately",
    );
  };
  const settle = async () => {
    await browser!.waitFor("window.__publicReaderProbe.activeRequests === 0");
    // Observe delayed work as well as the immediate React render. This bounds
    // the claim to this window, not arbitrarily late timers or worker globals.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await browser!.waitFor("window.__publicReaderProbe.activeRequests === 0");
    await browser!.evaluate(
      "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    );
  };
  const cookies = async () =>
    (
      await browser!.send<{ cookies: unknown[] }>("Network.getAllCookies")
    ).cookies
      .map((value) => JSON.stringify(value))
      .sort();
  const resourceCount = () =>
    browser!.evaluate<number>(
      "performance.getEntriesByType('resource').length",
    );
  const goto = async (index: number) => {
    await browser!.goto(url(index));
    await browser!.evaluate("document.fonts.ready.then(() => true)");
  };
  try {
    // Old random fixed debugging ports collide deterministically in this probe.
    const random = Math.random;
    Math.random = () => 0;
    try {
      browser = await Browser.launch();
      await browser.goto(url(10));
      await browser.evaluate(
        "window.__ownedBrowserMarker = 'first'; localStorage.setItem('owned-browser-marker', 'first')",
      );
      other = await Browser.launch();
      await other.goto(url(10));
      assert.equal(
        await other.evaluate("window.__ownedBrowserMarker ?? null"),
        null,
      );
      assert.equal(
        await other.evaluate("localStorage.getItem('owned-browser-marker')"),
        null,
      );
      await other.evaluate(
        "window.__ownedBrowserMarker = 'second'; localStorage.setItem('owned-browser-marker', 'second')",
      );
      assert.equal(
        await browser.evaluate("window.__ownedBrowserMarker"),
        "first",
      );
      assert.equal(
        await browser.evaluate("localStorage.getItem('owned-browser-marker')"),
        "first",
      );
    } finally {
      Math.random = random;
    }
    await other.close();
    other = undefined;
    await browser.close();
    browser = undefined;
    assert.deepEqual(liveProfiles(), []);
    await assert.rejects(Browser.launch(`${output}/no-such-chromium`));
    assert.deepEqual(
      liveProfiles(),
      [],
      "Failed launch removes only its new profile",
    );
    gates.push({
      gate: "browser-helper-ownership",
      concurrentProfilesIsolated: true,
      constantRandomCollisionProbe: true,
      failedSpawnCleaned: true,
    });

    phase = "public-hydration-and-local-choices";
    browser = await Browser.launch();
    // Revalidated fonts can be loaded while Resource Timing reports zero body
    // bytes. Observe actual downloads in this owned acceptance profile instead.
    await browser.send("Network.enable");
    await browser.send("Network.setCacheDisabled", { cacheDisabled: true });
    await browser.send("Page.addScriptToEvaluateOnNewDocument", {
      source: instrumentation,
    });
    await goto(10);
    await browser.waitFor(
      `!!(${form} && ${reading} && document.querySelector('figure[data-ritual-frame="gdHall"] svg[role="img"]'))`,
    );
    await clean();
    for (const path of deploymentResources) {
      const response = await fetch(path, { signal: AbortSignal.timeout(5000) });
      assert.equal(
        response.status,
        404,
        "Local Next does not serve deployment analytics",
      );
    }
    const defaults = await browser.evaluate<string>(`${reading}.textContent`);
    assert(defaults.includes("He is ready."));
    assert(defaults.includes("Literal quotation: “Frater Stolistes”."));
    const layout = await browser.evaluate<{
      direction: string;
      width: number;
      fonts: { path: string; status: number; bytes: number }[];
      svg: number[];
    }>(`(() => {
      const region = ${reading}, r = region.getBoundingClientRect();
      const svg = region.querySelector('svg[role="img"]').getBoundingClientRect();
      return { direction: getComputedStyle(region).direction, width: r.width,
        fonts: performance.getEntriesByType('resource').filter(e => /\\.(?:woff2?|ttf|otf)(?:[?]|$)/.test(new URL(e.name).pathname)).map(e => ({path: new URL(e.name).pathname, status:e.responseStatus, bytes:e.decodedBodySize})),
        svg: [svg.width, svg.height] };
    })()`);
    assert.equal(layout.direction, "ltr");
    assert(layout.width > 0);
    assert(layout.svg.every((value) => value > 0));
    assert(layout.fonts.length > 0);
    assert(
      layout.fonts.every((entry) => entry.status === 200 && entry.bytes > 0),
      "All observed font requests succeed with real bytes",
    );
    // clean() already checks every required face and records optional local
    // fallbacks; this first document must also exercise real font downloads.
    const entry10 = options.cases.find((entry) => entry.index === 10)!;
    minimized(
      await browser.evaluate<string>("document.documentElement.outerHTML"),
      entry10,
    );
    await browser.click("summary", "Stolistes");
    await settle();
    const cookiesBeforeChoice = await cookies(),
      resourcesBeforeChoice = await resourceCount();
    await browser.evaluate(
      `window.__publicReaderProbe.requests.length = 0; window.__publicReaderProbe.writes.length = 0`,
    );
    await browser.evaluate(`(() => {
      const select = ${form}.querySelector('select');
      select.value = 'she'; select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await browser.type(
      'form[aria-label="Reading settings for Stolistes"] input',
      "",
    );
    await browser.evaluate(`(() => {
      const input = ${form}.querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Soror');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await browser.click(
      'form[aria-label="Reading settings for Stolistes"] button[type="submit"]',
    );
    await browser.waitFor(`${reading}.textContent.includes('She is ready.')`);
    const choice = await browser.evaluate<{ text: string; bold: string[] }>(
      `({ text: ${reading}.textContent, bold: [...${reading}.querySelectorAll('b,strong')].map(e => e.textContent) })`,
    );
    assert(choice.text.includes("Soror Stolistes"));
    assert(choice.text.includes("Address her with her title."));
    assert(choice.text.includes("Literal quotation: “Frater Stolistes”."));
    assert(choice.bold.includes("Soror"));
    assert(choice.bold.includes("She"));
    await settle();
    const local = await collect();
    assert.deepEqual(
      await cookies(),
      cookiesBeforeChoice,
      "Choice leaves actual browser cookie jar unchanged",
    );
    assert.equal(
      await resourceCount(),
      resourcesBeforeChoice,
      "Choice starts no additional resource requests",
    );
    assert.deepEqual(
      local.writes,
      [],
      "Participant choices do not persist or write history",
    );
    assert.deepEqual(
      local.requests,
      [],
      "Participant choices do not start network requests",
    );
    await clean();
    await browser.evaluate(`(() => {
      const input = ${form}.querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Unapplied native draft');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await settle();
    const draftProbe = await collect();
    assert.deepEqual(
      draftProbe.requests,
      [],
      "Unapplied draft starts no requests before focus",
    );
    assert.deepEqual(draftProbe.writes, []);
    assert.deepEqual(await cookies(), cookiesBeforeChoice);
    assert.equal(await resourceCount(), resourcesBeforeChoice);
    const resourcesBeforeFocus = await resourceCount();
    await browser.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await browser.evaluate(
      "window.__publicReaderProbe.requests.length = 0; window.dispatchEvent(new Event('focus'))",
    );
    await settle();
    const afterFocus = await collect();
    assert.deepEqual(
      afterFocus.writes,
      [],
      "No delayed choice/draft persistence after focus settles",
    );
    assert.deepEqual(await cookies(), cookiesBeforeChoice);
    assert.equal(
      await browser.evaluate(`${form}.querySelector('input').value`),
      "Unapplied native draft",
    );
    assert(
      (await browser.evaluate<string>(`${reading}.textContent`)).includes(
        "She is ready.",
      ),
    );
    gates.push({
      gate: "native-public-hydration",
      zeroErrors: true,
      localSheSororBold: true,
      literalUnchanged: true,
      noObservedChoiceNetworkOrPersistenceCalls: true,
      observationSettleMs: 1500,
      observedSurfaces: [
        "fetch",
        "XHR",
        "sendBeacon",
        "resource timing",
        "Storage",
        "IDB open/writes",
        "Cache",
        "cookieStore",
        "Document.cookie",
        "actual cookie jar",
        "History",
      ],
      unappliedDraftRequests: draftProbe.requests,
      settledFocusRequests: afterFocus.requests,
      focusResourceCounts: {
        before: resourcesBeforeFocus,
        after: await resourceCount(),
      },
      samePageFocusKeepsAppliedAndDraft: true,
      realFontResources: layout.fonts,
      hallSvgBounds: layout.svg,
      englishDirection: layout.direction,
    });

    phase = "real-rsc-navigation-and-prefetch";
    const tree = await browser.evaluate<unknown>(
      "window.history.state?.__PRIVATE_NEXTJS_INTERNALS_TREE?.tree",
    );
    assert(tree, "Installed Next router's real history tree");
    for (const prefetch of [false, true]) {
      const response = await browser.evaluate<{
        status: number;
        type: string;
        body: string;
      }>(`(async () => {
        const headers = { RSC: '1', 'Next-Router-State-Tree': encodeURIComponent(JSON.stringify(window.history.state.__PRIVATE_NEXTJS_INTERNALS_TREE.tree)) };
        ${prefetch ? "headers['Next-Router-Prefetch'] = '1';" : ""}
        const response = await fetch(${JSON.stringify(url(1))}, { headers, cache: 'no-store' });
        return { status: response.status, type: response.headers.get('content-type'), body: await response.text() };
      })()`);
      writeFileSync(
        `${output}/${prefetch ? "prefetch" : "navigation"}-1.rsc`,
        response.body,
        { mode: 0o600 },
      );
      assert.equal(response.status, 200);
      assert(response.type.includes("text/x-component"));
      assert.equal(nativeFlightBuildId(response.body), options.buildId);
      const entry = options.cases.find((entry) => entry.index === 1)!;
      minimized(response.body, entry, !prefetch);
      if (!prefetch) assert(response.body.includes(options.fileUrl));
      gates.push({
        gate: prefetch
          ? "native-rsc-prefetch"
          : "native-rsc-navigation-response",
        realRouterTree: true,
        identityCanariesAbsent: true,
        containsBody: response.body.includes(options.literal),
        actualClientNavigation: false,
      });
    }

    phase = "browser-managed-image";
    await browser.evaluate("window.__nativePublicNavigation = 'retained'");
    await browser.evaluate(`(() => {
      if (!window.next?.router) throw Error('Missing installed Next debug router');
      window.next.router.push(${JSON.stringify(url(1))}); return true;
    })()`);
    await browser.waitFor(
      `location.pathname === ${JSON.stringify(new URL(url(1)).pathname)} && ${reading}?.textContent.includes('He is ready.')`,
    );
    assert.equal(
      await browser.evaluate("window.__nativePublicNavigation"),
      "retained",
      "Real client navigation, without a document reload",
    );
    minimized(
      await browser.evaluate<string>("document.documentElement.outerHTML"),
      options.cases.find((entry) => entry.index === 1)!,
    );
    gates.push({
      gate: "native-public-client-navigation",
      retainedWindow: true,
      differentRitualDefaultsRestored: true,
      identityCanariesAbsent: true,
    });
    await browser.waitFor(`${image}?.complete && ${image}.naturalWidth === 36`);
    assert.deepEqual(
      await browser.evaluate(`[${image}.naturalWidth, ${image}.naturalHeight]`),
      [36, 36],
    );
    assert.equal(
      await browser.evaluate(`${image}.getAttribute('src')`),
      options.fileUrl,
    );
    assert.equal(
      await browser.evaluate(`${image}.currentSrc`),
      origin + options.fileUrl,
    );
    const imageResources = await browser.evaluate<
      { initiator: string; bytes: number }[]
    >(
      `performance.getEntriesByType('resource').filter(e => e.name === ${JSON.stringify(origin + options.fileUrl)}).map(e => ({initiator:e.initiatorType,bytes:e.decodedBodySize}))`,
    );
    writeFileSync(
      `${output}/browser-image-resources.json`,
      JSON.stringify(imageResources, null, 2) + "\n",
    );
    assert(
      imageResources.length > 0,
      "The displayed managed image has a real resource request",
    );
    assert(
      imageResources.every(
        (entry) =>
          ["img", "link"].includes(entry.initiator) &&
          entry.bytes === options.imageLength,
      ),
    );
    if (imageResources.some((entry) => entry.initiator === "link")) {
      assert(
        await browser.evaluate(
          `!![...document.querySelectorAll('link[rel="preload"][as="image"]')].find(e => e.href === ${JSON.stringify(origin + options.fileUrl)})`,
        ),
        "React image preload is for the exact displayed URL",
      );
    }
    const bytes = await browser.evaluate<number[]>(
      `fetch(${JSON.stringify(options.fileUrl)}, {cache:'no-store'}).then(r => { if (!r.ok) throw Error('image verification failed'); return r.arrayBuffer(); }).then(b => [...new Uint8Array(b)])`,
    );
    assert.equal(bytes.length, options.imageLength);
    assert.equal(
      createHash("sha256").update(new Uint8Array(bytes)).digest("hex"),
      options.imageSha,
    );
    await clean();
    await options.setImageRevoked(true);
    await browser.send("Page.reload", { ignoreCache: true });
    await browser.waitFor(`${image}?.complete && ${image}.naturalWidth === 0`);
    const revoked = await collect();
    const expectedFailures = revoked.resources.filter(
      ({ url }) => !deploymentResources.has(url),
    );
    assert.deepEqual(
      expectedFailures.map(({ tag }) => tag).sort(),
      ["IMG", "LINK"],
      "Only the revoked image and its React preload fail",
    );
    assert(
      expectedFailures.every(({ url }) => url === origin + options.fileUrl),
    );
    for (const { url } of revoked.resources)
      if (deploymentResources.has(url)) observedDeploymentResources.add(url);
    assert.deepEqual(revoked.errors, []);
    await options.setImageRevoked(false);
    gates.push({
      gate: "native-managed-image",
      actualImageRequest: true,
      actualResourceInitiators: imageResources.map((entry) => entry.initiator),
      naturalDimensions: [36, 36],
      independentBrowserFetchSha256: options.imageSha,
      originalImageResponseBodyCaptured: false,
      cacheBypassedRevocationFailure: true,
      expectedRevokedResourceElements: ["IMG", "LINK"],
    });

    phase = "signed-in-browser-equivalence";
    await browser.clearSiteData();
    for (const pair of options.cookie.split("; ")) {
      const split = pair.indexOf("=");
      assert(split > 0);
      await browser.send("Network.setCookie", {
        name: pair.slice(0, split),
        value: pair.slice(split + 1),
        url: origin,
        httpOnly: true,
      });
    }
    const actor = await browser.evaluate<string>(
      "fetch('/api/session', {cache:'no-store'}).then(r => r.json()).then(s => s.user.id)",
    );
    assert.equal(actor, options.viewerId);
    await goto(10);
    minimized(
      await browser.evaluate<string>("document.documentElement.outerHTML"),
      entry10,
    );
    assert.equal(await browser.evaluate(`${reading}.textContent`), defaults);
    await clean();
    gates.push({
      gate: "native-signed-in-non-editor",
      actualBrowserSessionVerified: true,
      sameDefaultReadingText: true,
      httpsSecureCookieTransport: false,
    });

    phase = "public-and-private-locale-policy";
    await browser.clearSiteData();
    await browser.send("Network.setCookie", {
      name: "magickly-ui-locale",
      value: "he",
      url: origin,
    });
    await goto(10);
    minimized(
      await browser.evaluate<string>("document.documentElement.outerHTML"),
      entry10,
    );
    assert.equal(await browser.evaluate("document.documentElement.lang"), "en");
    assert.equal(await browser.evaluate("document.documentElement.dir"), "ltr");
    assert.equal(await browser.evaluate(`${reading}.textContent`), defaults);
    await clean();
    gates.push({
      gate: "native-public-locale-policy",
      hebrewPreferencePresent: true,
      englishPublicUiAndBody: true,
    });

    phase = "closed-case-browser-checks";
    for (const entry of options.cases.filter((entry) =>
      [11, 12, 13, 14, 15, 17, 18].includes(entry.index),
    )) {
      await goto(entry.index);
      const html = await browser.evaluate<string>(
        "document.documentElement.outerHTML",
      );
      if ([13, 14, 17].includes(entry.index)) {
        assert.equal(
          await browser.evaluate("document.documentElement.lang"),
          "he",
        );
        assert.equal(
          await browser.evaluate("document.documentElement.dir"),
          "rtl",
        );
      }
      if ([13, 14, 15, 17].includes(entry.index)) {
        assert.equal(await browser.evaluate(reading), null);
        assert(
          await browser.evaluate(
            "document.querySelector('meta[name=robots]')?.content.includes('noindex')",
          ),
        );
        assert(!html.includes(entry.title));
        minimized(html, entry, false);
      } else if (entry.index === 18) {
        await browser.waitFor(
          `${reading}?.textContent.includes('Élle is ready.')`,
        );
        minimized(html, entry);
      } else assert(html.includes("Synthetic native legacy body"));
      await clean();
      gates.push({
        gate: "native-browser-case",
        index: entry.index,
        zeroErrors: true,
      });
    }
    await browser.close();
    browser = undefined;
    assert.deepEqual(
      liveProfiles(),
      [],
      "All captured Chromium profiles removed",
    );
    writeFileSync(
      `${output}/browser-results.json`,
      JSON.stringify(
        {
          gates,
          englishPublicUi: true,
          hebrewPublicUiClaim: false,
          privateClosedCaseHebrewUi: true,
          observedDeploymentOnly404Resources: [...observedDeploymentResources],
          optionalMissingLocalFontFallbacks: [...optionalLocalFontFallbacks],
          httpCachePolicy:
            "CDP HTTP cache disabled for this owned page session; warm-cache behavior not certified",
        },
        null,
        2,
      ) + "\n",
    );
    return gates;
  } catch (error) {
    if (browser) {
      const html = await browser
        .evaluate<string>("document.documentElement.outerHTML")
        .catch(() => "unavailable");
      writeFileSync(`${output}/browser-failure.html`, html, { mode: 0o600 });
      const state = await browser
        .evaluate(`({url: location.href, ready: document.readyState,
        forms: [...document.querySelectorAll('form')].map(e=>e.getAttribute('aria-label')),
        figures: [...document.querySelectorAll('figure')].map(e=>({frame:e.dataset.ritualFrame,svg:!!e.querySelector('svg')})),
        svgs: document.querySelectorAll('svg[role="img"]').length,
        reading: !!document.querySelector('[aria-label="Ritual reading"]'),
        fonts: [...document.fonts].map(f => ({family:f.family,status:f.status,weight:f.weight,style:f.style,unicodeRange:f.unicodeRange})),
        fontRequests: performance.getEntriesByType('resource').filter(e => /\\.(?:woff2?|ttf|otf)(?:[?]|$)/.test(new URL(e.name).pathname)).map(e=>({url:e.name,status:e.responseStatus,bytes:e.decodedBodySize})),
        fontRules: [...document.styleSheets].flatMap(sheet => {try{return [...sheet.cssRules].filter(rule=>rule.type===CSSRule.FONT_FACE_RULE).map(rule=>rule.cssText)}catch{return []}})
        })`)
        .catch(() => null);
      writeFileSync(
        `${output}/browser-failure-state.json`,
        JSON.stringify(state, null, 2) + "\n",
      );
    }
    writeFileSync(
      `${output}/browser-failure.json`,
      JSON.stringify(
        {
          phase,
          error: error instanceof Error ? error.message : "Unknown error",
          gates,
          probe: browser ? await collect().catch(() => null) : null,
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
    throw Error(
      "Native browser acceptance failed; inspect its synthetic phase artifact",
    );
  } finally {
    try {
      await options.setImageRevoked(false);
    } finally {
      try {
        if (other) await other.close();
      } finally {
        if (browser) await browser.close();
      }
    }
  }
}
