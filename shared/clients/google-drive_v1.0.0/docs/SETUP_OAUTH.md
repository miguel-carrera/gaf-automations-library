# Google Drive OAuth Setup

This guide walks through setting up OAuth 2.0 for Google Drive access. You only need to do this once per environment (test/production) per user.

---

## 1. Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click **Select a project** → **New Project**
3. Enter a name (e.g. "project_name") and click **Create**

---

## 2. Enable the Google Drive API

1. In the project, go to **APIs & Services** → **Library**
2. Search for **Google Drive API**
3. Click it and click **Enable**

---

## 3. Configure the OAuth Consent Screen

1. Go to **APIs & Services** → **OAuth consent screen**
2. Choose **External** (or **Internal** if only for your org) → **Create**
3. Fill in:
   - **App name:** project_name
   - **User support email:** your email
   - **Developer contact:** your email
4. Click **Save and Continue**
5. On **Scopes**, click **Add or Remove Scopes** and add:
   - `https://www.googleapis.com/auth/drive.readonly`
   - `https://www.googleapis.com/auth/drive.file`
6. Click **Save and Continue**
7. On **Test users** (if External): add your Google account email
8. Click **Save and Continue**

---

## 4. Create OAuth 2.0 Credentials

1. Go to **APIs & Services** → **Credentials**
2. Click **Create Credentials** → **OAuth client ID**
3. **Application type:** Desktop app
4. **Name:** project_name Desktop (or similar)
5. Click **Create**
6. Copy the **Client ID** and **Client Secret** (or download the JSON)

**Redirect URI for the authorize script:**
- Edit the OAuth client after creation
- Under **Authorized redirect URIs**, add: `http://localhost:3000/oauth2callback`
- (Desktop app type may allow localhost by default; add it if authorization fails)

---

## 5. Configure Token Paths and Folder IDs (config.json)

Token paths and Drive folder IDs are configured in `shared/clients/google-drive/config.json`. The client is self-contained and does not read from any file outside its folder.

Edit `shared/clients/google-drive/config.json`:

```json
{
  "tokens": {
    "test": "~/.{project_name}/tokens/test_token.json",
    "production": "~/.{project_name}/tokens/production_token.json"
  },
  "folder_ids": {
    "test": "{FOLDER_ID}",
    "production": "{FOLDER_ID}"
  }
}
```

Adjust paths and folder IDs as needed. Use `~` for the home directory in token paths.

---

## 5b. Set Environment Variables (OAuth credentials only)

Only the OAuth **client ID** and **client secret** use env vars. Token paths and folder IDs come from config.json.

### macOS / Linux

```bash
export GOOGLE_OAUTH_CLIENT_ID="your-client-id.apps.googleusercontent.com"
export GOOGLE_OAUTH_CLIENT_SECRET="your-client-secret"
```

### Windows (PowerShell)

```powershell
$env:GOOGLE_OAUTH_CLIENT_ID = "your-client-id.apps.googleusercontent.com"
$env:GOOGLE_OAUTH_CLIENT_SECRET = "your-client-secret"
```

---

## 6. Run the Authorization Script

From the library root (the folder that contains `shared/`, `Test/`, `Production/`, and `logs/`):

```bash
npm install
```

**Option A — Manual (recommended for first-time setup):**

Authorize **test** (saves to path in config.json → `tokens.test`):
```bash
npm run authorize:test
```

Authorize **production** (saves to path in config.json → `tokens.production`):
```bash
npm run authorize:production
```

**Option B — Automatic:** The Drive client runs the authorize script automatically when the token is missing or invalid. If you skip this step and run an automation, a browser window will open for you to complete the OAuth flow.

For each authorization run:
1. A browser window opens
2. Sign in with your Google account (the one that has access to the Drive folders)
3. Click **Allow** to grant access
4. The browser shows "Authorization successful"
5. Return to the terminal — tokens are saved to the path configured in config.json

---

## 7. Verify

Tokens are stored at the paths in config.json. The authorize script and Drive client use only files within the google-drive client folder at runtime. Automations will use the appropriate token (test or production) based on the environment.

If the token becomes invalid, the Drive client will automatically prompt you to re-authorize. You can also run `authorize:test` or `authorize:production` manually when:
- You revoke access
- Tokens expire and refresh fails
- You switch to a different Google account
- You use a new machine
