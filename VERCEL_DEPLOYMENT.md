# Manual GitHub Upload & Vercel Deployment Guide

## 1. Upload the Project to GitHub

1. Unzip the downloaded project archive on your computer.
2. Create a **Private** repository on GitHub (e.g., `private-ludo-club`).
3. Push the unzipped folder to GitHub:
   ```bash
   cd private-ludo-club
   git init
   git add .
   git commit -m "Initial commit: Private Multiplayer Ludo"
   git branch -M main
   git remote add origin https://github.com/YOUR_GITHUB_USERNAME/private-ludo-club.git
   git push -u origin main
   ```
   > **Double-check**: Never commit `.env` or `.env.local`. They are already listed in `.gitignore`.

## 2. Configure Supabase

1. Run `supabase/schema.sql` in your Supabase SQL Editor.
2. Disable public signups and add your 4 accounts using `SETUP_ACCOUNTS.md`.
3. In Supabase Dashboard → **Project Settings** → **API**, copy:
   - **Project URL** (`https://YOUR_PROJECT_REF.supabase.co`)
   - **anon public** key (never use the `service_role` key in Vercel frontend env vars).

## 3. Deploy to Vercel

1. Sign in to [vercel.com](https://vercel.com) and click **Add New…** → **Project**.
2. Import your `private-ludo-club` GitHub repository.
3. Verify the build settings (auto-detected from `vercel.json`):
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Add the following **Environment Variables** in Vercel before clicking Deploy:
   - `VITE_SUPABASE_URL` = `https://YOUR_PROJECT_REF.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = `YOUR_SUPABASE_ANON_KEY`
   - `VITE_AUTH_EMAIL_DOMAIN` = `ludo.private` (or your custom synthetic domain)
5. Click **Deploy**.

## 4. Post-Deployment Verification Checklist

- [ ] Open your Vercel URL on both desktop and an Android mobile browser.
- [ ] Log in with Account 1 and confirm the Dashboard loads.
- [ ] Create a 2-player room, share the 6-character Room ID, and join with Account 2.
- [ ] Confirm the game cannot start until both players are in the room and ready.
- [ ] Roll dice and move tokens — verify both screens update in real time.
- [ ] Refresh one browser tab mid-game and confirm you can reconnect seamlessly to the exact board state.
- [ ] Open a 3rd account and attempt to join the full 2-player room — confirm it is rejected (`Room is already full`).
