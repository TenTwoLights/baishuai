const { app, BrowserWindow, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { access, appendFile, copyFile, mkdir } = require("node:fs/promises");
const path = require("node:path");

const PRODUCT_DIR = "ShortDramaStudio";
const FIRST_PORT = 3210;
let backend = null;
let mainWindow = null;
let quitting = false;
let logFile = "";

app.setAppUserModelId("com.baishuai.shortdramastudio");
app.setPath("userData", path.join(app.getPath("appData"), PRODUCT_DIR));

function exists(filePath) {
  return access(filePath).then(() => true, () => false);
}

async function appendLog(message) {
  if (!logFile) return;
  try {
    await appendFile(logFile, new Date().toISOString() + " " + message + "\n", "utf8");
  } catch {}
}

function probePort(port) {
  return new Promise(resolve => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

async function findPort() {
  for (let port = FIRST_PORT; port < FIRST_PORT + 20; port++) {
    if (await probePort(port)) return port;
  }
  throw new Error("本机 3210–3229 端口均被占用，请关闭其他本地开发服务后重试。");
}

async function waitForBackend(url, child) {
  const deadline = Date.now() + 60000;
  let lastError = "等待本地服务启动";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error("本地服务进程提前退出（代码 " + child.exitCode + "）。请查看日志：" + logFile);
    }
    try {
      const response = await fetch(url + "/api/studio", {
        cache: "no-store",
        signal: AbortSignal.timeout(1500)
      });
      if (response.ok) return;
      lastError = "本地 API 返回 HTTP " + response.status;
    } catch (error) {
      lastError = error && error.message ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("本地服务启动超时：" + lastError + "。请查看日志：" + logFile);
}

async function startBackend() {
  const resources = process.resourcesPath;
  const appDir = path.join(resources, "app");
  const nodeExe = path.join(resources, "runtime", "node.exe");
  const serverFile = path.join(appDir, "server.js");
  const templateDb = path.join(appDir, "prisma", "installer-template.db");

  for (const required of [nodeExe, serverFile, templateDb]) {
    if (!(await exists(required))) throw new Error("安装文件缺失：" + required);
  }

  const userData = app.getPath("userData");
  const dataDir = path.join(userData, "data");
  const storageDir = path.join(userData, "generated");
  const logDir = path.join(userData, "logs");
  const dbFile = path.join(dataDir, "studio.db");
  logFile = path.join(logDir, "studio.log");

  await Promise.all([
    mkdir(dataDir, { recursive: true }),
    mkdir(storageDir, { recursive: true }),
    mkdir(logDir, { recursive: true })
  ]);

  if (!(await exists(dbFile))) {
    await copyFile(templateDb, dbFile);
  }

  const port = await findPort();
  const url = "http://127.0.0.1:" + port;
  const env = {
    ...process.env,
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    DATABASE_URL: "file:" + dbFile.replace(/\\/g, "/"),
    APP_STORAGE_DIR: storageDir,
    APP_ENABLE_PAID_GENERATION: "false",
    BYTEPLUS_API_KEY: "",
    SEEDREAM_ESTIMATED_USD_PER_IMAGE: "",
    SEEDANCE_ESTIMATED_USD_PER_5S_1080P: "",
    NEXT_TELEMETRY_DISABLED: "1"
  };

  await appendLog("Starting local server at " + url);
  backend = spawn(nodeExe, [serverFile], {
    cwd: appDir,
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });

  backend.stdout.on("data", chunk => appendLog("[stdout] " + chunk.toString()));
  backend.stderr.on("data", chunk => appendLog("[stderr] " + chunk.toString()));
  backend.on("error", error => appendLog("[process error] " + error.message));
  backend.on("exit", (code, signal) => {
    appendLog("[process exit] code=" + code + " signal=" + signal);
    if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox("短剧工场本地服务已停止", "本地服务意外退出。日志位置：\n" + logFile);
    }
  });

  await waitForBackend(url, backend);
  return url;
}

async function createWindow() {
  const url = await startBackend();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: "短剧工场",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith("https://")) shell.openExternal(target);
    return { action: "deny" };
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  await mainWindow.loadURL(url);
}

app.whenReady().then(async () => {
  try {
    await createWindow();
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    await appendLog("[startup error] " + message);
    dialog.showErrorBox("短剧工场启动失败", message + "\n\n日志位置：" + (logFile || "尚未创建日志"));
    app.quit();
  }
});

app.on("before-quit", () => {
  quitting = true;
  if (backend && backend.exitCode === null) {
    backend.kill();
  }
});

app.on("window-all-closed", () => {
  app.quit();
});
