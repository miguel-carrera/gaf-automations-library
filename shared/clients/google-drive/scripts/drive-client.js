/**
 * project_name Google Drive Client
 *
 * Authenticated client for reading and writing files in Google Drive.
 * Uses config.json in parent folder — no external dependencies at runtime.
 *
 * If the token is missing or invalid, runs authorize:{test|production} automatically
 * to open the OAuth flow. Complete the browser consent, then retry.
 *
 * Prerequisites:
 *   - GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET env vars
 *
 * @example
 *   const { createDriveClient } = await import('./shared/clients/google-drive/scripts/drive-client.js');
 *   const client = await createDriveClient('test');
 *   const files = await client.listFilesInFolder(client.getRootFolderId());
 */

import path from "node:path";
import fs from "node:fs";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { google } from "googleapis";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isAuthError(err) {
  const msg = (err?.message || "").toLowerCase();
  const code = err?.code ?? err?.response?.status;
  const dataError = err?.response?.data?.error?.message?.toLowerCase() ?? "";
  const fullMsg = msg + " " + dataError;
  return (
    code === 401 ||
    code === 403 ||
    fullMsg.includes("invalid_grant") ||
    fullMsg.includes("invalid credentials") ||
    (fullMsg.includes("token") && fullMsg.includes("expired")) ||
    fullMsg.includes("credential has been")
  );
}

async function runAuthorize(env) {
  const scriptPath = path.join(__dirname, "authorize-drive.js");
  return new Promise((resolve, reject) => {
    const child = spawn("node", [scriptPath, env], {
      stdio: "inherit",
      cwd: path.resolve(__dirname, "..", "..", ".."),
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Authorization failed with exit code ${code}`));
    });
    child.on("error", reject);
  });
}

function expandPath(p) {
  if (p.startsWith("~")) {
    const home = process.env.HOME || process.env.USERPROFILE || "";
    return path.join(home, p.slice(2));
  }
  return p;
}

function loadConfig() {
  const configPath = path.join(__dirname, "..", "config.json");
  if (!fs.existsSync(configPath)) {
    throw new Error(`config.json not found at ${configPath}. See config.example.json.`);
  }
  return JSON.parse(fs.readFileSync(configPath, "utf8"));
}

function loadTokens(env) {
  const config = loadConfig();
  const tokenPath = config.tokens?.[env];
  if (!tokenPath) {
    throw new Error(`config.json must have tokens.${env}`);
  }
  const fullPath = expandPath(tokenPath);
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

function getEnv(name) {
  const val = process.env[name];
  if (!val) {
    throw new Error(`${name} is not set. Set it before using the Drive client.`);
  }
  return val;
}

/**
 * Create an authenticated Drive client for the given environment.
 * Runs authorize script if token is missing or invalid.
 * @param { 'test' | 'production' } env - Environment (test or production)
 * @param { boolean } isRetry - Internal: prevent infinite retry loop
 * @returns { Promise<DriveClient> } Authenticated client with helper methods
 */
export async function createDriveClient(env, isRetry = false) {
  const clientId = getEnv("GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = getEnv("GOOGLE_OAUTH_CLIENT_SECRET");
  const config = loadConfig();
  const folderId = config.folder_ids?.[env];
  if (!folderId) {
    throw new Error(`config.json must have folder_ids.${env}`);
  }

  let tokens = loadTokens(env);
  if (!tokens) {
    if (isRetry) {
      throw new Error(
        `Token file not found after authorization. Ensure config.json has tokens.${env} set.`
      );
    }
    console.warn("\nToken not found. Running authorization flow...\n");
    await runAuthorize(env);
    tokens = loadTokens(env);
    if (!tokens) {
      throw new Error(`Token file still missing after authorization.`);
    }
  }

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    "http://localhost:3000/oauth2callback"
  );
  oauth2Client.setCredentials(tokens);

  oauth2Client.on("tokens", (newTokens) => {
    if (newTokens.refresh_token) {
      const tokenPath = expandPath(config.tokens[env]);
      const current = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
      const updated = { ...current, ...newTokens };
      fs.writeFileSync(tokenPath, JSON.stringify(updated, null, 2), "utf8");
    }
  });

  const drive = google.drive({ version: "v3", auth: oauth2Client });

  // Verify token with a lightweight API call
  try {
    await drive.files.get({
      fileId: folderId,
      fields: "id",
      supportsAllDrives: true,
    });
  } catch (err) {
    if (isAuthError(err) && !isRetry) {
      console.warn("\nToken invalid or expired. Running authorization flow...\n");
      await runAuthorize(env);
      return createDriveClient(env, true);
    }
    throw err;
  }

  return {
    _drive: drive,
    _folderId: folderId,

    /** Root folder ID for this environment */
    getRootFolderId() {
      return this._folderId;
    },

    /** List files in a folder (default: root folder for this env) */
    async listFilesInFolder(folderId = this._folderId, pageSize = 100) {
      const res = await this._drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        pageSize,
        fields: "nextPageToken, files(id, name, mimeType, size, createdTime)",
        orderBy: "name",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      return res.data.files || [];
    },

    /** List subfolders (direct children) of a folder */
    async listFolders(parentFolderId = this._folderId) {
      const res = await this._drive.files.list({
        q: `'${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        pageSize: 100,
        fields: "files(id, name)",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      return res.data.files || [];
    },

    /** Get file metadata */
    async getFile(fileId) {
      const res = await this._drive.files.get({
        fileId,
        fields: "id, name, mimeType, size, createdTime, modifiedTime, parents",
        supportsAllDrives: true,
      });
      return res.data;
    },

    /** Download file content as Buffer (for binary) or string (for text) */
    async downloadFile(fileId, encoding = null) {
      const res = await this._drive.files.get(
        { fileId, alt: "media" },
        { responseType: encoding ? "text" : "arraybuffer" }
      );
      return encoding ? res.data : Buffer.from(res.data);
    },

    /** Update an existing file's content */
    async updateFile(fileId, content, mimeType = "text/plain") {
      const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
      const res = await this._drive.files.update({
        fileId,
        media: {
          mimeType,
          body: Readable.from(buffer),
        },
      });
      return res.data;
    },

    /** Upload a file to a folder */
    async uploadFile(folderId, fileName, content, mimeType = "application/octet-stream") {
      const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
      const res = await this._drive.files.create({
        requestBody: {
          name: fileName,
          parents: [folderId],
        },
        supportsAllDrives: true,
        media: {
          mimeType,
          body: Readable.from(buffer),
        },
      });
      return res.data;
    },

    /** Find a folder by name inside a parent folder */
    async findFolderByName(parentFolderId, folderName) {
      const res = await this._drive.files.list({
        q: `'${parentFolderId}' in parents and name = '${folderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id, name)",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      const files = res.data.files || [];
      return files[0] || null;
    },

    /** Get or create a folder by name inside a parent */
    async getOrCreateFolder(parentFolderId, folderName) {
      const existing = await this.findFolderByName(parentFolderId, folderName);
      if (existing) return existing;

      const res = await this._drive.files.create({
        requestBody: {
          name: folderName,
          mimeType: "application/vnd.google-apps.folder",
          parents: [parentFolderId],
        },
        supportsAllDrives: true,
      });
      return res.data;
    },
  };
}

export default { createDriveClient };
