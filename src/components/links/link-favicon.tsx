"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { IS_DEMO } from "@/lib/data/mode";
import { getFaviconUrl } from "@/lib/links/favicon";
import { cn } from "@/lib/utils";

/** Asked for at twice the largest drawn size (24px), so it stays sharp on a high-density screen */
const FAVICON_SIZE = 64;
/**
 * Google answers a site that has no favicon with its own 16px globe, and a site that has only a
 * 16px one with that. Either is blurred when drawn larger, so the drawn icon is used instead.
 */
const TOO_SMALL = 16;

/** The icon for a link with no usable favicon: drawn, so it is sharp at any size */
function DefaultLinkIcon({ className }: { className?: string }) {
  return <Globe aria-hidden strokeWidth={1.75} className={cn("text-muted-foreground", className)} />;
}

// The public (demo) build never asks Google for favicons: that request would tell Google the
// host of every link a visitor saves, and its CSP allows images from this site only.
export function LinkFavicon({ url, className }: { url: string; className?: string }) {
  if (IS_DEMO) return <DefaultLinkIcon className={className} />;
  const src = getFaviconUrl(url, FAVICON_SIZE);
  // Keyed by address so a new link starts from its own favicon, not the last one's fallback
  return <Favicon key={src} src={src} className={className} />;
}

function Favicon({ src, className }: { src: string; className?: string }) {
  const [unusable, setUnusable] = useState(false);
  if (unusable) return <DefaultLinkIcon className={className} />;

  const check = (img: HTMLImageElement | null) => {
    // Also covers an image that finished loading before this component was ready to listen
    if (img?.complete && img.naturalWidth <= TOO_SMALL) setUnusable(true);
  };
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={check}
      src={src}
      alt=""
      className={className}
      onLoad={(e) => check(e.currentTarget)}
      onError={() => setUnusable(true)}
    />
  );
}
