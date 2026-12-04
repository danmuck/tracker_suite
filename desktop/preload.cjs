// Runs in the page before its own scripts. Marks the document as the desktop app, which is what
// the translucent styles in src/app/globals.css key on, and tells the main process which theme
// the page shows so the window's blur material matches it.
const { ipcRenderer } = require("electron");

function reportTheme(root) {
  ipcRenderer.send("desktop:theme", root.classList.contains("dark") ? "dark" : "light");
}

function mark() {
  const root = document.documentElement;
  if (!root) return false;
  root.setAttribute("data-desktop", "");
  // next-themes sets the class on <html>; follow every change of it
  new MutationObserver(() => reportTheme(root)).observe(root, { attributes: true, attributeFilter: ["class"] });
  reportTheme(root);
  return true;
}

// At preload time the document may not have its <html> element yet
if (!mark()) {
  const waiting = new MutationObserver(() => {
    if (mark()) waiting.disconnect();
  });
  waiting.observe(document, { childList: true });
}
