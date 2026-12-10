# Family Expense & Contribution Tracker

A responsive family ledger for four brothers. It records **actual payments only**. It does not split costs equally, calculate debts, create settlements, or infer who owes whom.

## Architecture

- **Frontend:** HTML, Tailwind CSS, custom CSS, vanilla JavaScript, Chart.js.
- **Hosting:** Vercel (static frontend + one serverless API proxy).
- **Backend/database:** Google Apps Script + Google Sheets.
- **Storage:** Google Sheets stores transaction and user records. Google Drive stores the spreadsheet automatically.
- **Authentication:** Apps Script validates credentials and issues a server-side session token. Passwords are salted SHA-256 hashes, not plain text. The authenticated user is the only source of the `PaidBy` value.

The Vercel API proxy is included because a browser calling Apps Script directly can run into cross-origin/preflight/redirect problems. The browser calls `/api/proxy`; Vercel forwards the request to Apps Script.

## Project files

- `Code.gs` — Apps Script backend, sheet creation, authentication, authorization, CRUD.
- `Index.html`, `Styles.html`, `JavaScript.html` — source templates requested for the app.
- `index.html`, `styles.css`, `app.js` — Vercel-ready static copies (the Vercel site serves these at the domain root).
- `appsscript.json` — Apps Script runtime manifest.
- `api/proxy.js` — Vercel serverless proxy.
- `vercel.json`, `package.json` — Vercel project configuration.

## Part A — Prepare Google Sheets / Apps Script

1. Open [Google Apps Script](https://script.google.com/) and create a **New project**.
2. Rename it `Family Expense Tracker Backend`.
3. Replace the default `Code.gs` with this project's `Code.gs`.
4. The Apps Script project is the JSON API backend; the frontend files are deployed to Vercel. You do not need to add the HTML templates to Apps Script to run this Vercel architecture. Keep `Code.gs` in the Apps Script project.
5. In `Code.gs`, edit the `BROTHERS` array:
   - Replace Brother 1–4 with the four real names.
   - Set four unique temporary passwords of at least 10 characters.
   - Keep usernames or change them to unique lowercase usernames.
   - The first account is the administrator; the other three are regular brother accounts.
6. In Apps Script project settings, set the time zone to `Asia/Karachi`.
7. Save. In the function selector, choose `setupFamilyTracker` and click **Run**.
8. Approve the Google permissions. This creates a Google spreadsheet in the Google account's Drive with `Expenses` and `Users` tabs. The spreadsheet ID is stored in Script Properties.
9. Check the execution log for the spreadsheet URL. Keep the spreadsheet private; do not share it publicly.
10. Select **Deploy > New deployment**. Choose type **Web app**:
    - Execute as: **Me**
    - Who has access: **Anyone**
11. Deploy, authorize if prompted, and copy the Web App URL ending in `/exec`.

### Apps Script manifest

If you want to set the manifest explicitly, open Project Settings, enable **Show "appsscript.json" manifest file in editor**, and replace it with the included manifest. The script needs Sheets and Drive scopes.

## Part B — Deploy the frontend to Vercel

1. Create a folder on your computer and copy all project files into it, preserving the `api` folder.
2. Upload the folder to a new GitHub repository, or install the Vercel CLI and deploy from the folder.
3. In [Vercel](https://vercel.com/), choose **Add New > Project**, import the repository.
4. Framework preset: **Other**. Build command: leave blank. Output directory: `.` (the project root). Install command can remain blank.
5. Before deploying, open **Environment Variables** and add:
   - Name: `GAS_WEB_APP_URL`
   - Value: the complete Apps Script Web App URL ending in `/exec`
   - Environments: Production, Preview, Development (at least Production)
6. Deploy. Vercel gives you a demo URL similar to `https://your-project-name.vercel.app`.
7. Open the Vercel URL and sign in with one of the four accounts.
8. For a custom demo domain, open your Vercel project **Settings > Domains**, add a domain/subdomain you own (for example `family-ledger.example.com`), then follow the DNS records Vercel displays. You do not need to buy a domain to use the provided `vercel.app` demo domain.

### Local preview

Install Node.js 20+ and Vercel CLI:

```bash
npm install -g vercel
vercel dev
```

Set `GAS_WEB_APP_URL` in Vercel project environment variables or in a local `.env` file (do not commit `.env`). Then open the local URL printed by Vercel.

## First login and account administration

- Usernames are configured in `BROTHERS` in `Code.gs`.
- Temporary passwords are configured there only before the first `setupFamilyTracker()` run.
- The first account (`brother1` by default) is the administrator.
- Each member should immediately use **Change password** after first login.
- The administrator can change a member's display name, active status, role, and password by editing the `Users` sheet directly. Never edit `PasswordHash` or `Salt` manually. The included `updateUser` API is admin-authorized but this UI intentionally does not expose a user-management screen yet.
- If you change the `BROTHERS` array after initial setup, `setupFamilyTracker()` adds missing usernames; it does not overwrite existing accounts or reset passwords.

## Data and authorization rules

- `Expenses.PaidBy` is set from the authenticated server-side session. The browser cannot choose another brother as payer.
- A brother can edit/delete only their own entries. The administrator can edit/delete any entry.
- Editing a transaction never changes its original payer.
- Total contributions are the sum of expense amounts in the `Expenses` sheet.
- There is no equal split, debt, settlement, or balance-owing calculation.
- Deleting a row is permanent. Consider making periodic spreadsheet backups.

## Security notes before real family use

- Use unique strong passwords (at least 10 characters) and do not share accounts.
- Keep the Google Sheet private. The Apps Script runs as its owner, so users do not need direct access to the spreadsheet.
- The Apps Script deployment is publicly reachable, but all data actions other than login require a valid session token. The Vercel proxy does not store credentials or sessions.
- Apps Script CacheService sessions are temporary and may expire earlier than the six-hour maximum; simply sign in again.
- This is a lightweight private-family tracker, not a regulated accounting system. SHA-256 salted password hashing is provided for this small deployment, but it is not a password KDF such as Argon2/bcrypt. For sensitive/high-value records, use a dedicated backend with a modern password-hashing library, rate limiting, audit logs and stronger session management.
- Do not paste the Apps Script URL into public posts. Treat it as a backend endpoint.
- If you change the Apps Script code after deployment, use **Deploy > Manage deployments > Edit > New version > Deploy** so the live Web App runs the updated version.

## Troubleshooting

**Vercel says `GAS_WEB_APP_URL is missing or invalid`**
- Add the environment variable in Vercel project settings, verify it ends with `/exec`, then redeploy.

**Google Apps Script returns HTML instead of JSON**
- Confirm deployment type is Web app, access is Anyone, and use the deployed `/exec` URL (not `/dev`).
- Redeploy a new version after backend changes.

**`Run setupFamilyTracker()` first**
- Run the setup function in the Apps Script editor and authorize it.

**Login says invalid username/password**
- Check the exact username and temporary password in `BROTHERS`. If the user already existed in the Users sheet, setup will not reset their password. Reset it through a secure admin workflow or recreate the test spreadsheet/users.

**Changes in Apps Script do not appear**
- Deploy a new version of the Web App. Saving code alone does not update the deployed version.

**Charts do not appear**
- Check that the browser can load Chart.js from jsDelivr. The rest of the application works without chart rendering only if that CDN is reachable.

## Important limitation

The current UI provides the requested dashboard, charts, filters, expense CRUD, brother summaries, monthly/yearly/individual/category reports, CSV export, and password change. Admin user management is available in the backend API and Google Sheet but is not exposed as a dedicated screen. Google Drive storage is provided through the Google Sheet file itself; transaction attachments are not part of this version.
