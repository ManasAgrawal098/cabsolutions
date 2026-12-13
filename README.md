# Students' Connect Cabs

Cab booking website for BITS Pilani students. It is ready to deploy on Vercel.

## What's included

| Page | Address | What it does |
|---|---|---|
| Home and booking | `/` | Fare table, booking form with live fare, how it works |
| My booking | `/status` | Students enter their booking ID and phone number to see status and driver details, message you, or cancel |
| Admin | `/admin` | Password-protected dashboard: see all bookings, confirm, assign driver, set final fare, send WhatsApp confirmation, export CSV |

How a booking works:

1. A student books and gets a booking ID (like `SC7WGMZP`). They can tap **Send on WhatsApp** to message you the details.
2. You open `/admin`, pick the booking, set the status to **Confirmed**, add the driver name, phone and car number, and save.
3. Tap **WhatsApp confirmation**. It opens WhatsApp with a ready-made message to the student, including a tracking link.
4. Share payment details with the student on WhatsApp. After the ride, set the status to **Completed**.

---

## Deploy it (about 15 minutes, all free)

You need a free GitHub account and a free Vercel account (sign up at vercel.com with GitHub).

### Step 1: Put the code on GitHub

1. Go to github.com → **New repository** → name it `students-connect-cabs` → keep it **Private** → **Create**.
2. On the new repo page, click **uploading an existing file**.
3. Unzip this folder on your computer and drag **everything inside it** into the upload box. Don't upload the outer folder itself, and skip `node_modules` if it's there.
4. Click **Commit changes**.

### Step 2: Import it into Vercel

1. Go to vercel.com → **Add New… → Project** → pick the `students-connect-cabs` repo → **Import**.
2. Leave every setting as it is. Framework Preset should say **Other**, with no build command.
3. Click **Deploy**. The site will load, but bookings won't work yet because there's no database.

### Step 3: Add the database (Neon, free)

1. In your Vercel project, open the **Storage** tab → **Create Database** → choose **Neon** (Serverless Postgres) → **Continue**.
2. Pick the **Free** plan and the region closest to India, Singapore if offered → **Create**.
3. When asked, connect it to this project, for all environments. Vercel adds `DATABASE_URL` for you automatically.

The bookings table is created automatically the first time someone books.

### Step 4: Set your admin password

1. In the project, go to **Settings → Environment Variables**.
2. Add `ADMIN_PASSWORD` with a strong password only your team knows. Apply it to all environments.

### Step 5: Redeploy

Go to **Deployments** → click the **⋯** on the latest one → **Redeploy**. Environment variables only take effect after a redeploy.

### Step 6: Test it

1. Open your site (`https://students-connect-cabs.vercel.app` or similar) and make a test booking.
2. Open `/admin`, log in, confirm it, then check it on `/status`.
3. Cancel the test booking from the status page.

### Step 7: Turn on automatic distance with Google Maps (recommended)

Without this, students booking an "Other destination" type the distance themselves. With it, they get place suggestions as they type, and the site shows the road distance, drive time and approximate fare automatically.

1. Go to console.cloud.google.com and create a project (for example `students-connect-cabs`).
2. **Billing:** link a billing account. Google asks for a card even though your usage will almost certainly stay in the free monthly allowance.
3. **APIs & Services → Library:** enable **Routes API** and **Places API (New)**.
4. **APIs & Services → Credentials → Create credentials → API key.** Open the key, and under **API restrictions** choose **Restrict key** and tick only Routes API and Places API (New). Save.
5. **Set a daily cap so you can never get a surprise bill:** in **APIs & Services**, open Routes API → **Quotas**, and set the per-day request limit to something like 500. Do the same for Places API (New).
6. In Vercel → **Settings → Environment Variables**, add `GOOGLE_MAPS_API_KEY` with the key, then **Redeploy**.

The key stays on the server. It is never sent to students' browsers. If Google can't find a place, the student sees a box to type the distance instead, so bookings never get stuck.

### Step 8 (optional): Use your own domain

Vercel → project → **Settings → Domains** → add your domain (for example `bitscarpool.com`) and follow the DNS instructions Vercel shows. Free `*.vercel.app` addresses work without this.

---

## Changing fares or contact details

Everything lives in **`lib/settings.js`**: the fares per route, the ₹/km rates, the WhatsApp number and group link, the footer contacts (`contacts`), and passenger limits.

To change it, open the file on GitHub → click the ✏️ pencil → edit → **Commit changes**. Vercel redeploys automatically in about 30 seconds.

- To add a route, copy one line in `ROUTES` and change the `id`, `from`, `to` and prices.
- Use `null` for "On request" if a car isn't offered on a route.
- Passenger limits are 4 for the Sedan and 6 for the Ertiga. Change `maxPassengers` if your cars differ.
- `perKmRates` is ₹11/km for the Sedan and ₹12/km for the Ertiga. `tollsExtra: true` shows "+ tolls" next to every per-km price; set it to `false` if tolls are included.
- Set `chargeReturnKm: true` if you want to charge the return distance too (km × 2), as many outstation cabs do.
- `roundFareTo: 10` rounds estimates to the nearest ₹10.

## Optional: email alerts for new bookings

1. Make a free account at resend.com and create an API key.
2. In Vercel, add these environment variables, then redeploy:
   - `RESEND_API_KEY`: your key
   - `NOTIFY_EMAIL`: where alerts should go. It must be the email you signed up to Resend with, unless you verify a domain there.

If you skip this, the admin page refreshes itself every minute, and students can WhatsApp you their booking straight from the confirmation screen.

## Files

```
api/          Server code (runs as Vercel Functions)
  bookings.js   create a booking
  status.js     student looks up / cancels a booking
  admin.js      admin list + update (needs ADMIN_PASSWORD)
  config.js     public fares and contact info
  places.js     place suggestions (Google Places)
  estimate.js   road distance + approx fare (Google Routes)
lib/
  settings.js   ← fares, routes, contact details (edit this)
  db.js         database connection + table setup
  maps.js       Google Maps calls (server side)
  util.js       shared helpers
public/       The website (HTML, CSS, JS, logo)
dev-server.js Local preview only (not used on Vercel)
```

## Good to know

- **Privacy:** students only ever see their own booking, and only with the matching phone number.
- **Admin password:** anyone with it can see every booking. Share it only with the team, and change it in Vercel if someone leaves.
- **Vercel plan:** Vercel's free Hobby plan is for non-commercial use. If Vercel ever flags the project, the same code runs unchanged on its Pro plan.
- **Local preview with Docker (optional):** install Docker Desktop, open a terminal in this folder and run `docker compose up --build`. Open http://localhost:3000. The admin page is http://localhost:3000/admin with password `admin123`. Press Ctrl+C to stop. Bookings stay saved between runs; `docker compose down -v` wipes them. Vercel ignores the Docker files.
