import MuiLink from "@mui/material/Link";
import type { ReactNode } from "react";
import type { MirroredRegionKey } from "./mirroredPages";
import SourceLink from "./SourceLink";
import {
  citeUrl,
  type LinkedWorkId,
  type Locator,
  mirrorOf,
  WORKS,
  type WorkId,
} from "./works";

type CiteProps<W extends WorkId> = {
  /** The work, as `WORKS` names it. */
  work: W;
  /** The passage the link cites, where the page is mirrored and has one. */
  region?: string;
  /** A bare `<a>`, for pages whose other outside links are bare. */
  plain?: boolean;
  /**
   * The link's text. Optional so a translated message can supply it, as
   * a `UiRichText` component slot.
   */
  children?: ReactNode;
} & Locator<W> &
  Omit<
    React.AnchorHTMLAttributes<HTMLAnchorElement>,
    "href" | "color" | "children"
  >;

/**
 * A citation of a leaf or printed page of a scanned work (plan 094's B1):
 * the site's mirror of it, opened in the lightbox and outlining `region`,
 * where it has one (`SourceLink`); otherwise that page of the scan, on the
 * site that published it. One component, so every citation of a page
 * links the same way and picks up a mirror as soon as one is added.
 *
 *     <Cite work="agrippa1533" leaf={164} region="kameaSigils">leaf 164</Cite>
 *     <Cite work="lenainReissue" page={46}>46</Cite>
 *     <Cite work="lenain1823" page={11} preliminary>title page</Cite>
 */
export default function Cite<W extends WorkId>(props: CiteProps<W>) {
  const { work, region, plain = false, children, ...rest } = props;
  const { leaf, page, front, preliminary, ...anchor } = rest as typeof rest & {
    leaf?: number;
    page?: number | string;
    front?: boolean;
    preliminary?: boolean;
  };
  // A work with no scan is cited in words alone.
  if (!WORKS[work].scan) return <span {...anchor}>{children}</span>;
  const linked = work as LinkedWorkId;
  const at = (
    leaf !== undefined ? { leaf } : { page, front, preliminary }
  ) as Locator<typeof linked>;
  const mirror = mirrorOf(linked, at);
  if (mirror)
    return (
      <SourceLink
        page={mirror}
        region={region as MirroredRegionKey<typeof mirror>}
        plain={plain}
        {...anchor}
      >
        {children}
      </SourceLink>
    );
  const href = citeUrl(linked, at);
  return plain ? (
    <a href={href} {...anchor}>
      {children}
    </a>
  ) : (
    <MuiLink href={href} {...anchor}>
      {children}
    </MuiLink>
  );
}
