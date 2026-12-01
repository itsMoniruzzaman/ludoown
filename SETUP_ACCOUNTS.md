# Setting Up the Four Private Player Accounts

This application enforces a **strict 4-account allowlist** with no public registration. Passwords and administrative keys are never stored in the frontend code.

## Step 1: Disable Public Signups in Supabase

1. Open your Supabase Dashboard.
2. Go to **Authentication** → **Providers** → **Email**.
3. Ensure **Enable Email provider** is turned **ON**.
4. Turn **Confirm email** **OFF** (since you are creating private synthetic emails manually).
5. Go to **Authentication** → **Sign In / Providers** (or **Auth Settings**) and toggle **Allow new users to sign up** to **OFF** (Disable signups).
6. Click **Save**.

## Step 2: Create Exactly Four Accounts in Supabase Auth

Choose 4 usernames (lowercase letters, numbers, or underscores, 3–24 characters), e.g., `player1`, `player2`, `player3`, `player4`.

Map each username to the private domain configured in `VITE_AUTH_EMAIL_DOMAIN` (default: `ludo.private`):

| Slot | Username (User enters at Login) | Supabase Auth Email | Password |
| :--- | :--- | :--- | :--- |
| 1 | `PLAYER_1_USERNAME` | `PLAYER_1_USERNAME@ludo.private` | `SET_STRONG_PASSWORD_1` |
| 2 | `PLAYER_2_USERNAME` | `PLAYER_2_USERNAME@ludo.private` | `SET_STRONG_PASSWORD_2` |
| 3 | `PLAYER_3_USERNAME` | `PLAYER_3_USERNAME@ludo.private` | `SET_STRONG_PASSWORD_3` |
| 4 | `PLAYER_4_USERNAME` | `PLAYER_4_USERNAME@ludo.private` | `SET_STRONG_PASSWORD_4` |

To create each user:
1. Go to **Authentication** → **Users** → **Add user** → **Create new user**.
2. Enter the synthetic email (e.g., `PLAYER_1_USERNAME@ludo.private`) and a strong password (`SET_STRONG_PASSWORD_1`).
3. Check **Auto Confirm User**.
4. Click **Create user** and copy each user's **User UID** (`uuid`).

## Step 3: Register the 4 Accounts in `authorized_players`

Open **SQL Editor** in Supabase and run the following query, replacing the placeholder UUIDs, usernames, and display names with your 4 real values:

```sql
INSERT INTO public.authorized_players (user_id, username, display_name, slot_number)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'player1_username', 'Player 1 Name', 1),
  ('00000000-0000-0000-0000-000000000002', 'player2_username', 'Player 2 Name', 2),
  ('00000000-0000-0000-0000-000000000003', 'player3_username', 'Player 3 Name', 3),
  ('00000000-0000-0000-0000-000000000004', 'player4_username', 'Player 4 Name', 4)
ON CONFLICT (slot_number) DO UPDATE
SET
  user_id = EXCLUDED.user_id,
  username = EXCLUDED.username,
  display_name = EXCLUDED.display_name,
  is_active = true;
```

> **Security Guarantee**: The `authorized_players` table has `CHECK (slot_number BETWEEN 1 AND 4)` and `UNIQUE (slot_number)`, so PostgreSQL enforces a hard cap of 4 authorized accounts. Any account not in this table is immediately rejected by Row Level Security and every game RPC.

## Step 4: Verify Login

- Visit your deployed app (or `http://localhost:5173`).
- Enter `player1_username` (just the username — not the `@ludo.private` suffix) and `SET_STRONG_PASSWORD_1`.
- Confirm you land on the Dashboard with your display name.
- Try an invalid username or password to confirm unauthorized logins are rejected.
