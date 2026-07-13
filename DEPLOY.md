# Deploying Megalomania — Step-by-Step (No Coding Required)

This guide gets your game live on the internet. Two pieces:

- **The backend** (the game engine + database) goes on **Railway**.
- **The frontend** (what players see in their browser) goes on **Netlify**.

You'll do the backend first, because the frontend needs to know its web address.

Set aside about 45 minutes. You don't need to write any code — just click,
paste, and copy a few values between the two sites.

Everything you paste is marked in `code font`. Anywhere you see `<something>`,
replace the whole thing including the arrows with your real value.

---

## Before you start

1. Create free accounts at **railway.app** and **netlify.com** (sign in with
   GitHub for the smoothest experience).
2. Put this whole project folder into a **GitHub repository**. If you've never
   done this: on github.com click **New repository**, name it `megalomania`,
   then use GitHub's **"uploading an existing file"** link to drag the whole
   unzipped project in. Both Railway and Netlify read your code from GitHub.

That's the only prep. Now the two deployments.

---

## PART 1 — Backend on Railway

### 1.1 Create the project
1. Go to **railway.app** → **New Project** → **Deploy from GitHub repo**.
2. Pick your `megalomania` repo.
3. Railway will try to build the whole repo and may fail the first time —
   that's expected, because your repo has two apps in it. We'll point it at
   the backend in the next step.

### 1.2 Point Railway at the backend folder
1. Open the service Railway just created → **Settings**.
2. Find **Root Directory** and set it to:  `backend`
3. Find **Start Command** and set it to:  `npm start`
4. Find **Build Command** and set it to:  `npm install`

### 1.3 Give it a permanent home for its data (important)
Your game currently stores everything in a single file. Without this step,
**every player's progress is wiped whenever Railway restarts the app** (which
happens on every update). To prevent that:

1. In your service, click **Variables** → **New Variable**. Add:
   - Name: `DATABASE_PATH`
   - Value: `/data/megalomania.db`
2. Go to **Settings** → **Volumes** → **New Volume**. Set the **Mount Path**
   to:  `/data`
   
   This gives the game a permanent disk that survives restarts.

> Note: this is the "soft-launch" setup — solid for testing with friends and
> early players. For a large public launch you'd move to a Postgres database
> (see the note at the end). Ask me for the Postgres migration when you're
> ready; it's a separate piece of work.

### 1.4 Set the security secret
The game signs players' login tokens with a secret password. Set your own:

1. **Variables** → **New Variable**:
   - Name: `JWT_SECRET`
   - Value: `<a long random string you make up — 30+ characters, letters and numbers>`

Keep this private. If you ever change it, everyone gets logged out (harmless,
just annoying).

### 1.5 Deploy and get the address
1. Click **Deploy** (or it may redeploy automatically after the changes).
2. When it goes green, open **Settings** → **Networking** → **Generate Domain**.
3. Railway gives you a URL like `https://megalomania-production-abc123.up.railway.app`.
4. **Copy this URL — you need it for the frontend.** This is your "backend address."

### 1.6 Quick test
Open `<your railway URL>/api/world/countries` in your browser. If you see
`[]` (an empty list) or some data, the backend is live. If you see an error
page, check that Root Directory is `backend` and the volume is mounted at
`/data`.

---

## PART 2 — Frontend on Netlify

### 2.1 Tell the frontend where the backend lives
The frontend needs to send players' actions to your Railway backend. Right
now it's set up to talk to a backend on the same machine (fine for local
testing, wrong for the internet). One small file fixes this.

In your project, open `frontend/src/api.ts`. The very top has a line that
sets the base address. You want it to use an environment variable. Make sure
the top of that file reads:

```
const BASE = (import.meta.env.VITE_API_BASE ?? "") + "/api";
```

If it already looks like that, great — leave it. You'll set `VITE_API_BASE`
in Netlify in step 2.3. (If you're unsure, ask me and I'll confirm the exact
edit for your file.)

### 2.2 Create the Netlify site
1. Go to **netlify.com** → **Add new site** → **Import an existing project**
   → pick your `megalomania` repo.
2. Netlify asks for build settings. Enter:
   - **Base directory:** `frontend`
   - **Build command:** `npm run build`
   - **Publish directory:** `frontend/dist`

### 2.3 Point it at your backend
1. Before finishing, click **Add environment variables** (or find it later
   under **Site settings → Environment variables**). Add:
   - Key: `VITE_API_BASE`
   - Value: `<your Railway URL from step 1.5>`  (e.g. `https://megalomania-production-abc123.up.railway.app`)
   
   No trailing slash at the end.
2. Click **Deploy**.

### 2.4 You're live
Netlify gives you a public address like `https://your-game-name.netlify.app`.
Open it — you should see the login screen. Sign up, found a country, and click
**Advance Tick**. If the dashboard fills with data, **you're fully live.** 🎉

You can rename the site (Netlify → Site settings → Change site name) or point
your own custom domain at it later.

---

## PART 3 — One thing to connect them (CORS)

Because the frontend (Netlify) and backend (Railway) live at different web
addresses, the backend needs to allow the frontend to talk to it. This is
called CORS. To be safe, lock it to your Netlify address:

1. Back in **Railway → Variables**, add:
   - Name: `FRONTEND_ORIGIN`
   - Value: `<your Netlify URL from step 2.4>`  (e.g. `https://your-game-name.netlify.app`)
2. Redeploy the backend (Railway → **Deploy**).

If players get "network error" messages when logging in, this variable is
almost always the fix. (If your version of the backend doesn't read this
variable yet, tell me and I'll add the few lines — it's quick.)

---

## Everyday updates

Whenever you (or I) change the game:
1. Upload the changed files to your GitHub repo.
2. Railway and Netlify **both notice automatically and redeploy** within a
   minute or two. You don't have to do anything else.

Your player data survives these updates because of the Railway volume you set
up in step 1.3.

---

## Rough cost

- **Netlify:** free tier is generous; your Pro plan is plenty.
- **Railway:** usage-based, typically ~$5/month for a small game, plus a little
  for the volume. Set a spending limit in Railway's billing settings so there
  are no surprises.

---

## When you outgrow the soft-launch (the Postgres note)

The current setup uses SQLite — a single database file on the Railway volume.
It's genuinely fine for testing and for tens of simultaneous players. Its
limit: it handles one write at a time, so at **hundreds** of concurrent
players it becomes a bottleneck, and moving hosts is more manual.

**Postgres** is a separate, more powerful database that handles many players
at once and is the standard for a real public launch. Railway offers it as a
one-click add-on. Switching the game over to it is a real (but well-understood)
piece of work on the code side — not something you do from these dashboards.

**Recommendation:** launch on this SQLite-with-volume setup to get real people
playing and find out what they love and what breaks. When it has traction and
you're pushing past ~100 concurrent players, ask me for the Postgres migration
and I'll do it as a dedicated task.

---

## If something goes wrong

- **Backend won't build on Railway:** check Root Directory is `backend`.
- **"Network error" on login:** set `FRONTEND_ORIGIN` on Railway (Part 3).
- **Login works but progress resets after an update:** the Railway volume
  (step 1.3) isn't mounted at `/data`, or `DATABASE_PATH` isn't set.
- **Blank page on Netlify:** check Publish directory is `frontend/dist` and
  `VITE_API_BASE` points at your Railway URL with no trailing slash.
- **Still stuck:** copy the error text and send it to me — I'll tell you the
  exact fix.
