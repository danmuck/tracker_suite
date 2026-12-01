"use client";

import { useSyncExternalStore } from "react";
import { Pacifico } from "next/font/google";

// Downloaded at build time and served from this site. Not preloaded: it is used one day a year.
const festive = Pacifico({ weight: "400", subsets: ["latin"], preload: false });

const STEPH_BIRTH_YEAR = 1987;

/** The current year on November 30 (the visitor's own clock), null on any other day. */
function birthdayYear() {
  const now = new Date();
  return now.getMonth() === 10 && now.getDate() === 30 ? now.getFullYear() : null;
}

/** Re-checks once a minute so the banner comes and goes at midnight without a reload. */
function subscribe(listener: () => void) {
  const timer = window.setInterval(listener, 60_000);
  return () => window.clearInterval(timer);
}

/** Null on the server and the first client render: the date is only known in the browser. */
export function useBirthdayYear() {
  return useSyncExternalStore(subscribe, birthdayYear, () => null);
}

/**
 * A strip above the nav bar with one line of text crossing it from right to left. Whatever
 * has left on the left edge comes back in on the right, so the whole line is always on screen.
 * Its height is `--banner-h`, set by the app shell.
 */
export function BirthdayBanner({ year }: { year: number }) {
  const text = `🎂 Happy Birthday Steph & Hunter! (${year - STEPH_BIRTH_YEAR} in case that you forgot... you are getting old x ) 🎉`;
  // Two copies, each in a box as wide as the screen (or the text, if that is wider), so the
  // second sits exactly one screen behind the first. Sliding the pair by one box loops it.
  const box = "min-w-[100vw] shrink-0 pr-12";
  return (
    <div className={`${festive.className} sticky top-0 z-40 flex h-(--banner-h) items-center overflow-hidden bg-blue-900 text-xl tracking-wide whitespace-nowrap text-white motion-reduce:justify-center`}>
      <div className="flex w-max animate-birthday-marquee motion-reduce:hidden">
        <span className={box}>{text}</span>
        <span className={box} aria-hidden>
          {text}
        </span>
      </div>
      <span className="hidden motion-reduce:inline">{text}</span>
    </div>
  );
}
