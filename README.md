# M.O.O.N — Project Universe

A compact, responsive project showcase with a no-login content studio.

## Files
- `index.html` — public website
- `admin.html` — content editor (no login)
- `styles.css`, `admin.css` — styling
- `app.js`, `admin.js` — website and editor logic
- `projects.js` — published project data
- `assets/moon-logo.webp` — M.O.O.N logo and browser favicon

## Run locally
1. Extract the ZIP.
2. Keep the folder structure unchanged.
3. Double-click `index.html` to view the public website.
4. Open `admin.html` in the same browser to manage projects.

No Python, Node.js, database or server is required for this static version. It also works by opening the HTML files directly.

## Add and publish a project
1. Open `admin.html`.
2. Click **New** and fill in the project title, category, year, tags, summary and full description.
3. Add as many images as needed. Each image can have its own caption.
4. Add multiple resource links. Give each link a button label, URL and short explanation. For Google Drive, set the Drive sharing permission so intended viewers can access the file.
5. Click **Save project**.
6. Click **Export projects.js**.
7. In your GitHub repository, replace the existing `projects.js` with the downloaded file and commit/push the change.
8. The public `index.html` now shows the updated project to everyone. If GitHub Pages is enabled, the update will appear on your live website after deployment.

## Important publishing notes
- The editor draft is stored in the current browser's local storage. It is not a secure admin system and does not sync to other devices.
- Exporting `projects.js` is the publishing step. The public site reads this file and does not need admin access.
- Anyone who knows the `admin.html` address can open the editor. Do not put private information in project descriptions or links.
- Uploaded images are compressed and stored inside `projects.js` as data. Use reasonably sized images; very large galleries can make the data file large. For large galleries, use image hosting or a backend later.
- This is a static, no-backend solution. To edit directly on the live site from multiple devices without manually replacing a file, a secure backend or GitHub-based publishing integration would be needed.
- Google Drive links must be shared with the correct viewer permissions. The site cannot override Drive access restrictions.

## Deploy with GitHub Pages
1. Create a GitHub repository and upload all files/folders from this project.
2. Open repository **Settings → Pages**.
3. Under Build and deployment, choose **Deploy from a branch**.
4. Select your main branch and `/ (root)`, then Save.
5. Wait for GitHub Pages to publish the site. Share the generated website URL.
6. The admin page will be at the same URL followed by `/admin.html`.

Keep `assets/moon-logo.webp` in the assets folder so the logo and favicon load correctly.
