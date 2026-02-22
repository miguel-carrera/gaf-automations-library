#!/usr/bin/env node
/**
 * Test script for Google Drive client.
 * Run: node shared/clients/google-drive/scripts/test.js
 * Or: npm run test:drive
 *
 * Prerequisites:
 *   - npm run authorize:test
 *   - GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET set
 */

import { createDriveClient } from "./drive-client.js";

async function main() {
  console.log("\n--- Testing Google Drive Client ---\n");

  if (!process.env.GOOGLE_OAUTH_CLIENT_ID || !process.env.GOOGLE_OAUTH_CLIENT_SECRET) {
    console.log("⊘ Skipping Drive test: GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET not set");
    console.log("  Set them and run 'npm run authorize:test' first.\n");
    process.exit(0);
  }

  const client = await createDriveClient("test");
  console.log("✓ createDriveClient('test')");

  const rootId = client.getRootFolderId();
  console.log("✓ getRootFolderId():", rootId);

  const folders = await client.listFolders(rootId);
  console.log(`✓ listFolders(): ${folders.length} folder(s)`);
  folders.slice(0, 5).forEach((f) => console.log("  -", f.name, `(${f.id})`));

  const files = await client.listFilesInFolder(rootId, 5);
  console.log(`✓ listFilesInFolder(): ${files.length} file(s) shown`);
  files.forEach((f) => console.log("  -", f.name, `(${f.mimeType})`));

  console.log("\nGoogle Drive Client: OK\n");
}

main().catch((err) => {
  console.error("Google Drive Client FAILED:", err.message);
  process.exit(1);
});
