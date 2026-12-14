import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import About from "./page";

describe("/about's credits", () => {
  it("links both earlier projects to the Neophyte Hall acknowledgements", () => {
    const html = renderToString(<About />);
    const credits = html.slice(html.indexOf('id="credits"'));
    expect(credits).toContain("Virtual Temple: Order of the Golden Dawn");
    expect(credits).toContain("The Golden Dawn Experience");
    expect(credits).toContain(
      'href="/gd/halls/neophyte#earlier-virtual-temples"',
    );
  });
  it("credit moon-phase's BSD licence for the Moon's drawing", () => {
    const html = renderToString(<About />);
    const credits = html.slice(html.indexOf('id="credits"'));
    expect(credits).toContain(
      'href="https://github.com/tingletech/moon-phase"',
    );
    expect(credits).toContain("Regents of the University of California");
    expect(credits).toContain(
      'href="https://github.com/gadicc/magickly/blob/main/packages/magick-components/LICENSE.txt"',
    );
  });
});
