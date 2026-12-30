# M.O.O.N — Project Universe (GitHub + Live Admin)

This version keeps the public website static on GitHub Pages and uses **Supabase** for shared project storage, secure admin authentication, Google Authenticator TOTP, and live updates.

## What changed

- Every approved administrator signs in with their own email/password plus their own 6-digit Google Authenticator code.
- The first successful sign-in for each approved administrator guides that person through scanning their own TOTP QR code.
- A verified administrator can invite/approve another email address and remove other administrators from the dashboard.
- New invitees receive an email link to create their own password, then enroll their own authenticator.
- Every new admin page visit/reload requires a fresh sign-in and authenticator verification.
- Admin project additions, edits, and deletions are saved directly to the shared Supabase database.
- No sample/demo project is preloaded; the public website starts empty until you add your own projects.
- The public website subscribes to database changes and updates its project cards without a manual page refresh.
- Project data is shared across devices and browsers.
- Admin can download a JSON backup or import a previous JSON / `projects.js` backup.
- Database Row Level Security allows public reads but restricts project changes to an admin with AAL2 (password + TOTP).

## Important: one-time Supabase setup is required

GitHub Pages only hosts static files. It cannot securely store passwords, verify authenticator codes, or accept database writes by itself. Supabase supplies those backend services. The Supabase project is a one-time setup; after that, project management happens from `/admin.html`.

### 1. Create a Supabase project

1. Open [Supabase](https://supabase.com/) and create a project.
2. Wait for the database to finish provisioning.
3. Open **SQL Editor** in your Supabase dashboard.
4. Open `supabase/setup.sql` from this project, copy the full SQL, paste it into the SQL Editor, and run it.

The setup SQL also adds the `downloads` JSON column used by the new per-project Download Now buttons. If your Supabase database was already configured, run the updated `supabase/setup.sql` again; it safely adds the missing column without deleting existing projects.
5. The SQL creates the `projects` table, public read policy, and admin-only AAL2 write policies. It does not insert any sample/demo projects.
6. It safely adds the projects table to the `supabase_realtime` publication only if it is not already included.
7. If you previously ran an older setup script that inserted the sample M.O.O.N CORE project, run this one-time cleanup query:

```sql
delete from public.projects where id = 'moon-core';
```

### 2. Create the administrator account

1. In Supabase, open **Authentication → Users**.
2. Choose **Add user** and create your administrator email/password.
3. In **SQL Editor**, run this statement after replacing the email with the exact admin email:

```sql
update auth.users
set raw_app_meta_data =
  coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where email = 'YOUR_ADMIN_EMAIL@example.com';
```

4. Sign out of any existing session and sign in again after changing the role. The role is stored in protected `app_metadata`, not user-editable metadata.
5. Do not create public sign-up links. You can disable email sign-ups in **Authentication → Sign In / Providers → Email** after creating your admin user.

Only users whose protected `app_metadata.role` is `admin` can pass the database write policies. Each approved administrator has the same dashboard and project permissions.

### 3. Deploy the secure multi-administrator service

The browser must never receive the Supabase `service_role` key. Administrator invitations and removals are handled by a Supabase Edge Function instead.

1. Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and sign in with `supabase login`.
2. Open a terminal in the website project folder (the folder containing `index.html` and `supabase/`) and link your Supabase project:
   `supabase link --project-ref YOUR_PROJECT_REF`
3. Set the website's public URL (include the repository path for GitHub Pages):
   `supabase secrets set SITE_URL="https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY"`
4. Deploy the function:
   `supabase functions deploy admin-users`
5. Supabase supplies the project URL, anon key and service-role key to Edge Functions automatically. Do not paste the service-role key into any website file.
6. In **Authentication → URL Configuration**, add the exact `admin.html` URL to the allowed Redirect URLs, for example:
   `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html` and `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html?moon_invite=1`

The Edge Function verifies the caller's signed-in account, protected admin role and `aal2` MFA assurance before it can list, grant or revoke administrator access. Its service-role key stays server-side.

### 4. Add the public Supabase connection to the website

1. In Supabase, open **Project Settings → API** (or the API Keys section).
2. Copy the **Project URL**.
3. Copy the **publishable key**. If your project only shows the legacy `anon` key, that can also be used.
4. Open `supabase-config.js` in this project.
5. Replace the two placeholder values:

```js
window.MOON_SUPABASE_CONFIG = {
  url: "https://YOUR-PROJECT-REF.supabase.co",
  anonKey: "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY"
};
```

The URL and publishable/anon key are intended for browser use. **Never put the `service_role` key or any secret key in this file, JavaScript, or GitHub.** The database policies protect writes even though the public website uses the public key.

### 5. Configure allowed website URLs

In Supabase, open **Authentication → URL Configuration**.

Set the Site URL to your deployed GitHub Pages address, for example:

`https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/`

Add these Redirect URLs (replace the example username/repository):

- `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/`
- `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html`
- `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html?moon_invite=1`
- `http://localhost:8000/`
- `http://localhost:8000/admin.html`

Password + TOTP sign-in does not use an OAuth redirect, but setting the site URLs is useful for the project’s Auth configuration.

### 6. Upload to GitHub Pages

1. Extract this ZIP.
2. Open the `MOON-Website-Updated` folder.
3. Upload the **contents of this folder** to the root of your GitHub repository. `index.html` should be at the repository root, not inside an extra nested folder.
4. Commit and push the files.
5. In GitHub, open **Settings → Pages**.
6. Choose **Deploy from a branch**, select your main branch and `/ (root)`, then save.
7. Wait for GitHub Pages to publish the site.

Your pages will be:

- Main website: `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/`
- Admin: `https://YOUR-GITHUB-USERNAME.github.io/YOUR-REPOSITORY/admin.html`

### 7. First admin login and Google Authenticator

1. Open the admin URL.
2. Enter the administrator email and password created in Supabase.
3. On the first successful login, the admin page displays a QR code and manual setup key.
4. Open **Google Authenticator** on your phone and scan the QR code.
5. Enter the current 6-digit code shown in Google Authenticator.
6. Once verified, the admin dashboard opens.
7. On later visits, enter the email/password and then the current 6-digit authenticator code.

The admin page does not save its login session in browser storage. Reloading or reopening the admin page requires signing in and verifying again.

### 8. Approve additional administrators

1. Sign in to `/admin.html` with your own email/password and complete your own Google Authenticator verification.
2. In **Administrator access**, enter the other person's email address and choose **Grant admin access**. This action is available only after your own session reaches MFA level `aal2`.
3. If the email is new to Supabase, the person receives an invitation email. They open the link, create their own password, scan the QR code with their own Google Authenticator app and verify the six-digit code.
4. If the email already has a Supabase account, its administrator role is enabled immediately. Tell that person to sign in with their existing password; if they have not enrolled TOTP yet, the site will guide them through their own setup.
5. After setup, every administrator signs in independently using their own email, password and authenticator code.
6. Any administrator can remove another administrator from the list. An administrator cannot remove their own account from this screen, and at least one administrator must remain.

All administrators have equal permissions, including editing/deleting projects and managing administrator access. Only grant access to people you trust. Removing a role does not delete the person's Supabase account; it removes their M.O.O.N administrator permissions.

### 9. Add a project and see it live

1. Open `/admin.html`.
2. Sign in and complete Google Authenticator verification.
3. To edit a project, click its name in the **YOUR PROJECTS** list on the left. Its saved details load into the editor; change the fields and click **Save project**. To create a different project, click **＋ New**.
4. Fill in the project title, category, date, tags, summary and description.
5. Add images and resource links if required.
6. Click **Save project**.
7. The project is saved in Supabase and the main website receives the database change through Realtime. Visitors do not need to refresh the page to see the new project.

Edits and deletions are also synchronized. The admin dashboard's **Download backup** button saves a JSON copy of the projects.

## Run locally for testing

Do not double-click the HTML files when testing cloud features. Serve the folder over localhost instead:

```bash
python -m http.server 8000
```

Then open:

- `http://localhost:8000/`
- `http://localhost:8000/admin.html`

The Supabase configuration and allowed local URLs must be set before cloud features work.

## Security notes

- The public website can read project records. This is intentional.
- Only a signed-in account with protected `app_metadata.role = admin` **and** a verified TOTP session (`aal2`) can insert, update or delete projects.
- The browser only receives the public publishable/anon key. Never expose the Supabase `service_role` key.
- Hiding the admin page is not the security boundary. Supabase Row Level Security is the security boundary.
- After an administrator is removed, already-issued access tokens may remain valid until they expire or refresh. Keep the Supabase JWT expiry reasonably short for an admin site and ask removed users to sign out; new sign-ins are denied immediately.
- Keep project images reasonably sized. Admin compresses uploaded images before storing them in the project record.
- If live updates do not arrive, check that `public.projects` is enabled under the `supabase_realtime` publication and that the public SELECT policy is present.

## Useful official documentation

- [Supabase TOTP multi-factor authentication](https://supabase.com/docs/guides/auth/auth-mfa/totp)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Realtime database changes](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes)
- [GitHub Pages documentation](https://docs.github.com/en/pages)
