# MGN Harsha payroll

Duty logging, advances, salaries, payslips and staff ledgers for a factory. Runs free on **Vercel** with a free **Neon Postgres** database.

## Put it online (about 10 minutes, no coding)

1. **Import to Vercel.** Sign in at [vercel.com](https://vercel.com) with GitHub → **Add New… → Project** → pick this repository → **Deploy**. Leave all build settings as they are.
2. **Add the database.** In the new project open **Storage → Create Database → Neon (Serverless Postgres)** → accept the free plan → **Connect** to this project. Vercel adds `DATABASE_URL` for you.
3. **Redeploy** so the app sees the database: **Deployments → ⋯ on the latest → Redeploy**.
4. **Open your site and create the owner account straight away.** Until an owner exists, whoever opens the page first becomes the owner.
5. Share the link with staff. They choose **Create an account**; you approve them under **Settings → Accounts** as Manager (log and pay) or Viewer (read only).

The tables are created automatically on the first visit. Every push to the `main` branch redeploys the site.

## What it does

- **Today**: mark each person's duty in one tap: 8 h, 10 h, 12 h, other hours, Absent, Leave. "Mark everyone not yet marked" for the usual case. Keyboard: ↑ ↓ move, `8` `0` `2` for 8/10/12 h, `A`, `L`, `O` (other), `Del`.
- **Register**: the whole month as a colour grid, with a tab for each month.
- **Pay**: hours × hourly rate + bonus − deductions − advances = net salary. Type a month's total hours instead of marking days if you prefer. Record salary when paid. Print the wage register and payslips, export CSV.
- **Pending**: every unpaid salary (due the 10th of the next month), plus a record of who took an advance this month. Advances are optional, so they are never shown as due.
- **People**: colour tiles with search. Tap a person for their ledger: rate history with increments, month-by-month pay, and every advance, bonus, deduction and salary with dates.
- **Increments** have their own start date. Days before it keep the old rate, so past months never change.
- **Accounts**: first account = owner. Others sign up and wait for approval. The owner can reset passwords, switch accounts off and close sign-up.
- **Safety**: a recorded salary locks that month's hours, advances and rate. Every change is logged with who made it. Daily backup copies are kept in the database for 90 days, and you can download or restore a backup file.

## How pay is calculated

1. Hourly rate: per hour = amount; per day = amount ÷ hours per day; per month = amount ÷ (working days × hours per day).
2. Every hour pays the same hourly rate, so a 12 h duty pays 12 hours.
3. Absent and leave days pay nothing.
4. Net salary = gross + bonus − deductions − advances.
5. If an increment starts mid-month, each marked day uses the rate of its own date. With a typed monthly total, the hours are shared out by calendar days.

All rules live in `public/calc.js`, with tests in `test/calc.test.js`.

## Project layout

| Path | What it is |
|---|---|
| `public/` | The app people use (HTML, CSS, JS). `calc.js` holds every pay rule. |
| `api/index.js` | The Vercel function. Every `/api/*` request goes here (see `vercel.json`). |
| `lib/core.js` | Sign-in, accounts, permissions and saving changes. |
| `lib/store-pg.js` | Postgres storage (used on Vercel). |
| `lib/store-file.js` | JSON-file storage for running on your own computer. |
| `server.js` | Local server for testing: `npm install && npm start`, then open http://127.0.0.1:3000 |

## Tests

```sh
npm install
npm test                                                   # pay rules + server with file storage
TEST_DATABASE_URL=postgres://user:pass@host/db npm test    # also against Postgres (it drops the pr_* tables in that database)
```

A browser run of 20 real-use steps (sign-up, logging, paying, increments, approvals, phone layout, dark mode) is in `scripts/e2e-browser.js`; it needs `puppeteer-core` and Chrome.

## Forgotten owner password

In the Neon console, run `DELETE FROM pr_sessions; DELETE FROM pr_users;` then immediately open the site and create a new owner account. Payroll data is not touched, but all accounts must be created again.
