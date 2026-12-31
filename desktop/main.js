const { app, BrowserWindow } = require("electron");
const path = require("node:path");

// Saves live in the app's user-data folder, so game updates do not erase them.
function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: "Roll a Weapon",
    backgroundColor: "#0b1524",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.loadFile(path.join(__dirname, "game.html"));
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
