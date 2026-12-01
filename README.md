# Private Multiplayer Ludo Club

A private, real-time online multiplayer Ludo web application built exclusively for four authorized players (friends & family). No public registration, no bots, no ads, and no paid APIs.

## Features

- **Strict 4-Account Private Access**: Powered by Supabase Auth + a PostgreSQL `authorized_players` allowlist (`slot_number BETWEEN 1 AND 4`). No signup page, guest login, or social login.
- **Two Classic Game Modes**:
  - **2-Player Mode**: Opposite-corner seats (Red vs. Yellow) with alternating turns.
  - **4-Player Mode**: Classic four-player clockwise turns (Red → Green → Yellow → Blue).
- **Authoritative Server-Side Game Logic**: All dice rolls (`pgcrypto` unbiased d6), move validations, captures, safe squares, bonus turns, triple-six forfeits, and win detections run inside row-locked PostgreSQL `SECURITY DEFINER` RPC functions. The client never decides dice values or token positions.
- **Real-Time Synchronization & Reconnection**: Uses Supabase Realtime (Postgres Changes + Presence) to keep boards, dice, turn indicators, and player online/offline status synchronized across desktop and Android mobile browsers.
- **Duplicate-Session Protection**: Each browser tab registers a session token (`active_session_id`) so two tabs logged into the same account cannot double-roll or corrupt state; players can cleanly take over or reconnect if they switch devices or refresh.
- **Interactive SVG Ludo Board**: High-contrast, mobile-first 15×15 classic board with smooth token transitions, legal-move highlighting, stacked-token offsets, animated dice, and winner celebration.

## Classic Ludo Rules Implemented

1. Each player has **4 tokens** starting in their corner yard (`progress = -1`).
2. Rolling a **6** is required to move a token onto your colored start square (`progress = 0`).
3. Rolling a **6**, **capturing** an opponent's token, or reaching **Home** grants an extra turn.
4. **Triple-Six Rule**: Rolling three consecutive 6s forfeits the third roll and passes the turn to the next player.
5. **Safe Squares**: The 4 colored start squares (`0, 13, 26, 39`) and 4 star squares (`8, 21, 34, 47`) protect all tokens from capture.
6. **Captures**: Landing on an opponent's token on any unprotected outer-track square sends that opponent token back to its yard.
7. **Home Stretch & Exact Roll**: After completing the 51-step outer circuit, tokens enter their private 5-square colored home lane (`51..55`). An **exact roll** is required to land in the center Home triangle (`56`).
8. **Auto-Skip**: If a roll yields zero valid moves, the server automatically advances the turn.
9. **Winning**: First player to get all 4 tokens to Home (`56`) wins immediately.

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Backend / Realtime / Auth**: Supabase (PostgreSQL, Auth, Row Level Security, Realtime)
- **Hosting**: Vercel (free Hobby tier compatible)

## Project Structure

```text
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
├── vercel.json
├── vite.config.ts
├── .env.example
├── README.md
├── SETUP_ACCOUNTS.md
├── VERCEL_DEPLOYMENT.md
├── supabase/
│   └── schema.sql              # Complete DB schema, RLS policies, Realtime & RPCs
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── index.css
    ├── types/game.ts
    ├── engine/
    │   ├── ludoEngine.ts       # Deterministic rules engine & 15x15 SVG geometry
    │   └── __tests__/ludoEngine.test.ts
    ├── lib/
    │   ├── supabase.ts         # Supabase client & username->email mapper
    │   ├── session.ts          # Per-tab session ID for duplicate-session guard
    │   └── errorMessages.ts    # Friendly UI error messages for server codes
    ├── context/
    │   └── AuthContext.tsx     # Private 4-account auth session & allowlist check
    ├── hooks/
    │   └── useGameRoom.ts      # Realtime Postgres Changes + Presence + RPC actions
    └── components/
        ├── LoginPage.tsx       # Username + password login (no signup)
        ├── Dashboard.tsx       # 2P/4P mode, create/join room, active games
        ├── GameRoomView.tsx    # Waiting lobby, active board, controls, winner modal
        ├── LudoBoard.tsx       # Interactive 15x15 SVG classic Ludo board
        └── Dice.tsx            # Animated 6-sided SVG dice component
```

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Create a free Supabase project** at [supabase.com](https://supabase.com).
3. **Run the database schema**:
   - Open Supabase Dashboard → **SQL Editor** → **New Query**.
   - Paste the full contents of `supabase/schema.sql` and click **Run**.
4. **Configure the 4 private accounts**:
   - Follow [`SETUP_ACCOUNTS.md`](./SETUP_ACCOUNTS.md) carefully.
5. **Create `.env.local`** from `.env.example`:
   ```bash
   cp .env.example .env.local
   ```
   Fill in your `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_AUTH_EMAIL_DOMAIN`.
6. **Start the development server**:
   ```bash
   npm run dev
   ```
7. **Run tests & production build**:
   ```bash
   npm test
   npm run build
   ```

## Deploying to Vercel

See [`VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md) for step-by-step GitHub upload and Vercel deployment instructions.
