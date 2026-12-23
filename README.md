# sivaprakash.space

Static portfolio site for Sivaprakash, hosted on Cloudflare Pages.

## Structure

```
index.html      main portfolio page
styles.css      all styling (no framework)
favicon.svg     site icon
bearhold/       bundled copy of the playable Bearhold game (served at /bearhold/)
sync-bearhold.sh  re-copy the game from ../bear-territory after changes
_headers        security + caching headers for Cloudflare Pages
```

## Preview locally

```bash
cd ~/projects/portfolio
python3 -m http.server 8000
```

Open <http://localhost:8000>.

## Update the bundled Bearhold game

```bash
./sync-bearhold.sh
```

This copies `index.html`, `styles.css`, `src/`, and `vendor/` from
`~/projects/bear-territory` into `bearhold/`. Commit and push to redeploy.

## Deploy to Cloudflare Pages

### 1. Push this repo to GitHub

Create an empty repo `portfolio` under the `December-Diaries` GitHub account
(or use `gh repo create December-Diaries/portfolio --public --source=. --push`),
then:

```bash
git push -u origin main
```

### 2. Connect Cloudflare Pages

1. Sign up / log in at <https://dash.cloudflare.com>.
2. Go to **Workers & Pages → Create → Pages → Connect to Git**.
3. Authorise GitHub and select the `portfolio` repo.
4. Project name: `portfolio` (this becomes `portfolio.pages.dev`).
5. Framework preset: **None**. Build command: leave empty. Output directory: `/`.
6. Click **Save and Deploy**. The site is live on `portfolio.pages.dev`.

### 3. Add the custom domain and move DNS to Cloudflare

1. In the Pages project, open **Custom domains → Set up a custom domain**.
2. Add `sivaprakash.space`, then add `www.sivaprakash.space`.
3. Cloudflare will ask you to add the domain to your account. When it shows
   two nameservers (for example `xxxx.ns.cloudflare.com`), copy them.
4. In GoDaddy: **My Products → Domains → sivaprakash.space → DNS →
   Nameservers → Change → I'll use my own nameservers**, paste both Cloudflare
   nameservers, and save.
5. Wait for propagation (usually minutes, up to a few hours). Cloudflare issues
   HTTPS automatically once the nameservers are active.

### 4. After launch

- Every `git push` to `main` redeploys the site automatically.
- Add `www` → apex redirect via Cloudflare **Redirect Rules** if desired.
- Turn on **auto-renew** for the domain in GoDaddy; nothing else needs to be
  purchased there.
