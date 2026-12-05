// The desktop app (macOS): starts the app's own Next.js server on this machine, then shows it in
// a translucent window. The server is the standalone build made by `npm run desktop:build`.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell, utilityProcess } from "electron";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { CONFIG_FILE, loadConfig } from "./config.mjs";

const PORT = 3040;
const ORIGIN = `http://localhost:${PORT}`;
const START_TIMEOUT_MS = 30_000;

const here = import.meta.dirname;
// Packaged, the server sits beside the app's code in Contents/Resources; from source it is the build folder.
const serverDir = app.isPackaged
  ? path.join(process.resourcesPath, "standalone")
  : path.join(here, "..", ".next-desktop", "standalone");
const configFile = process.env.TRACKER_DESKTOP_CONFIG || path.join(app.getPath("userData"), CONFIG_FILE);
const logFile = path.join(app.getPath("userData"), "server.log");

let server = null;
let quitting = false;

function fail(title, detail) {
  dialog.showErrorBox(title, detail);
  app.exit(1);
}

function portOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port: PORT });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

/** Starts the server and resolves once it accepts connections. */
async function startServer(env) {
  const entry = path.join(serverDir, "server.js");
  if (!fs.existsSync(entry)) {
    throw new Error(`The server build is missing (${entry}). Run "npm run desktop:build" first.`);
  }
  if (await portOpen()) {
    throw new Error(`Something else on this machine already uses port ${PORT}.`);
  }

  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  // Server output can include connection details, so only this user may read the log.
  // The mode applies only when the file is created, so an older log is removed first.
  // O_EXCL and O_NOFOLLOW: fail rather than write through a file or link put there in between.
  fs.rmSync(logFile, { force: true });
  const { O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW } = fs.constants;
  const log = fs.createWriteStream(logFile, {
    fd: fs.openSync(logFile, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o600),
  });
  server = utilityProcess.fork(entry, [], {
    cwd: serverDir,
    stdio: "pipe",
    serviceName: "Tracker Suite server",
    // Loopback only: nothing off this machine can reach the server.
    env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(PORT), HOSTNAME: "127.0.0.1" },
  });
  server.stdout?.pipe(log, { end: false });
  server.stderr?.pipe(log, { end: false });

  let exited = false;
  server.once("exit", (code) => {
    exited = true;
    server = null;
    // After startup, losing the server leaves a window that cannot load anything
    if (!quitting && BrowserWindow.getAllWindows().length > 0) {
      fail("The server stopped", `It exited with code ${code}. Its output is in:\n${logFile}`);
    }
  });

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`The server exited while starting. Its output is in:\n${logFile}`);
    if (await portOpen()) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`The server did not start within ${START_TIMEOUT_MS / 1000} seconds. Its output is in:\n${logFile}`);
}

function isAppUrl(url) {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
}

function openOutside(url) {
  try {
    const { protocol } = new URL(url);
    if (protocol === "http:" || protocol === "https:" || protocol === "mailto:") shell.openExternal(url);
  } catch {
    // Not a URL: nothing to open
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 400,
    title: app.name,
    // The system blurs whatever is behind the window; the page paints translucent colors over it.
    vibrancy: "under-window",
    visualEffectState: "active",
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Only this app's own pages load in the window; any other link opens in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) return { action: "allow" };
    openOutside(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openOutside(url);
  });

  // Signed out, the dashboard sends the window on to the sign-in page, which ends this load
  // early: that is not a failure.
  win.loadURL(`${ORIGIN}/dashboard`).catch(() => {});
  return win;
}

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: "about" },
          { type: "separator" },
          { label: "Open Settings File", accelerator: "Cmd+,", click: () => shell.openPath(configFile) },
          { label: "Show Server Log", click: () => shell.showItemInFolder(logFile) },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]),
  );
}

// The page reports its theme (see preload.cjs) so the blur behind it is light or dark to match
ipcMain.on("desktop:theme", (event, theme) => {
  if (!isAppUrl(event.senderFrame?.url ?? "")) return;
  if (theme === "dark" || theme === "light") nativeTheme.themeSource = theme;
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.on("before-quit", () => {
    quitting = true;
    server?.kill();
  });

  // Mac convention: the app stays in the Dock with no window, and a Dock click reopens one
  app.on("window-all-closed", () => {});
  app.on("activate", () => {
    if (server && BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.whenReady().then(async () => {
    buildMenu();
    const config = loadConfig(configFile);
    if (config.problem) {
      shell.showItemInFolder(configFile);
      fail("The settings file has a problem", `${config.problem}.\n\nFix it and open the app again:\n${configFile}`);
      return;
    }
    try {
      await startServer(config.env);
    } catch (error) {
      fail("Tracker Suite could not start", error.message);
      return;
    }
    createWindow();
  });
}
