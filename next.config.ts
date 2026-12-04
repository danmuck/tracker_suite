import type { NextConfig } from "next";

// The public build (NEXT_PUBLIC_DEMO=1) keeps all data in the visitor's browser, so it is
// exported as plain static files: no server, no API routes, no proxy.
const isStatic = process.env.NEXT_PUBLIC_DEMO === "1";

// The desktop build (NEXT_DESKTOP=1) is the full server app, packed for the Electron shell in
// desktop/ to run on the same machine.
const isDesktop = process.env.NEXT_DESKTOP === "1";

const nextConfig: NextConfig = isStatic
	? {
			distDir: process.env.NEXT_DIST_DIR || "out",
			output: "export",
			// Every API route.ts and src/proxy.ts are .ts files; pages and layouts are .tsx. Only
			// .tsx files become routes here, so no server code is part of the export.
			pageExtensions: ["tsx"],
			images: { unoptimized: true },
			productionBrowserSourceMaps: false,
		}
	: isDesktop
		? {
				// A self-contained server (server.js plus only the node_modules it needs) that the
				// desktop app starts itself. Kept apart from .next so it never disturbs `next dev`.
				distDir: process.env.NEXT_DIST_DIR || ".next-desktop",
				output: "standalone",
				outputFileTracingRoot: import.meta.dirname,
			}
		: {
				distDir: process.env.NEXT_DIST_DIR || ".next",
				// Lets another machine on the home network open the dev server by the laptop's name
				// or address. Dev only: `next start` ignores it.
				allowedDevOrigins: ["danmuck-air.local", "192.168.50.12"],
			};

export default nextConfig;
