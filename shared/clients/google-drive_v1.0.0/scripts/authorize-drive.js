#!/usr/bin/env node
/**
 * Google Drive OAuth Authorization Script
 *
 * Runs the OAuth consent flow and saves tokens to the path configured in config.json.
 * All configuration is in this client folder — no external dependencies at runtime.
 *
 * Prerequisites:
 *   - GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET set (from GCP Console)
 *   - config.json with tokens.test and tokens.production
 *
 * Usage:
 *   npm run authorize:test       # Authorize and save to test token path
 *   npm run authorize:production # Authorize and save to production token path
 */

import http from "node:http";
import url from "node:url";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import open from "open";
import { google } from "googleapis";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.file",
];

const REDIRECT_URI = "http://localhost:3000/oauth2callback";

function getEnvOrExit(name) {
  const val = process.env[name];
  if (!val) {
    console.error(`\nError: ${name} is not set.`);
    console.error(
      "Set it before running, e.g.:\n  export GOOGLE_OAUTH_CLIENT_ID=\"your-client-id\""
    );
    process.exit(1);
  }
  return val;
}

function expandPath(p) {
  if (p.startsWith("~")) {
    const home = process.env.HOME || process.env.USERPROFILE || "";
    return path.join(home, p.slice(2)); // "~/.project_name/..." -> ".project_name/..."
  }
  return p;
}

function loadConfig() {
  const configPath = path.join(__dirname, "..", "config.json");
  if (!fs.existsSync(configPath)) {
    console.error(`\nError: config.json not found at ${configPath}`);
    console.error("Create it with tokens and folder_ids. See config.example.json.");
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(configPath, "utf8"));
}

function getTokenPath(env) {
  const config = loadConfig();
  const tokenPath = config.tokens?.[env];
  if (!tokenPath) {
    console.error(`\nError: config.json must have tokens.${env}`);
    console.error('Example: { "tokens": { "test": "~/.project_name/tokens/test_token.json", "production": "~/.project_name/tokens/production_token.json" } }');
    process.exit(1);
  }
  return expandPath(tokenPath);
}

async function authenticate(env) {
  const clientId = getEnvOrExit("GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = getEnvOrExit("GOOGLE_OAUTH_CLIENT_SECRET");
  const tokenPath = getTokenPath(env);

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    REDIRECT_URI
  );

  return new Promise((resolve, reject) => {
    const authorizeUrl = oauth2Client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: SCOPES.join(" "),
    });

    const server = http
      .createServer(async (req, res) => {
        if (req.url.indexOf("/oauth2callback") === -1) {
          res.writeHead(404).end("Not found");
          return;
        }
        const qs = new url.URL(req.url, `http://localhost:3000`).searchParams;
        const code = qs.get("code");

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          "<h1>Authorization successful</h1><p>You can close this tab and return to the terminal.</p>"
        );
        server.close();

        try {
          const { tokens } = await oauth2Client.getToken(code);
          oauth2Client.credentials = tokens;

          const dir = path.dirname(tokenPath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.writeFileSync(tokenPath, JSON.stringify(tokens, null, 2), "utf8");

          console.log(`\nTokens saved to ${env} path:`, tokenPath);
          console.log("You can now run automations.\n");
          resolve(oauth2Client);
        } catch (e) {
          reject(e);
        }
      })
      .listen(3000, "localhost", () => {
        console.log(`Authorizing for ${env} environment...`);
        console.log("Opening browser...");
        console.log("If the browser does not open, visit:\n  " + authorizeUrl + "\n");
        open(authorizeUrl, { wait: false }).catch(() => {});
      });

    server.on("error", reject);
  });
}

const env = process.argv[2];
if (!env || !["test", "production"].includes(env)) {
  console.error("\nUsage: npm run authorize:test  or  npm run authorize:production");
  console.error("       (or: node authorize-drive.js test | production)\n");
  process.exit(1);
}

authenticate(env).catch((err) => {
  console.error("Authorization failed:", err.message);
  process.exit(1);
});
