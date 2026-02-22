# Google Drive Client

Authenticated client for reading and writing files in Google Drive. Uses `config.json` in this folder.

## Prerequisites

1. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`
2. Ensure `config.json` has `tokens.test` / `tokens.production` paths and `folder_ids`

## Auto-authorization

If the token is missing or invalid, the client automatically runs `npm run authorize:test` (or `authorize:production`). A browser window opens for the OAuth consent flow. Complete it, then retry your operation.

## Usage

```javascript
import { createDriveClient } from '../shared/clients/google-drive/scripts/drive-client.js';

const client = await createDriveClient('test');  // or 'production'

// Root folder ID from config
const rootId = client.getRootFolderId();

// List files in root
const files = await client.listFilesInFolder(rootId);

// List client folders (subfolders of root)
const folders = await client.listFolders(rootId);

// Get or create a client folder
const clientFolder = await client.getOrCreateFolder(rootId, 'acme-corp');

// Upload a file
await client.uploadFile(clientFolder.id, 'report.csv', 'col1,col2\n1,2', 'text/csv');

// Download a file
const content = await client.downloadFile(fileId, 'utf8');
```
