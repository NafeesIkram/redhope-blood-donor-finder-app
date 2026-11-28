# Red Hope – Blood Donators Network

A deployable React + Vite + Supabase starter application. A single account can both donate blood and request blood.

## Features
- Email/password registration and login (Supabase Auth)
- One user account for donor and receiver activities
- Profile with blood group, phone, city, availability and optional GPS coordinates
- Browse and filter open blood requests
- Create regular or emergency blood requests
- Emergency notifications to available donors with matching blood group (30 km when both sides have coordinates; otherwise same city)
- Atomic request acceptance via a Postgres RPC
- Requester sees accepted donor details; donor sees the accepted request
- Requester confirms completed donation via RPC
- Donation and receiving history
- Donation milestones / achievements

## 1. Create Supabase project
1. Create a project at https://supabase.com.
2. Open **SQL Editor** and run the complete `supabase/schema.sql` file.
3. In **Project Settings → API**, copy the Project URL and anon/publishable key.
4. In **Authentication → URL Configuration**, set your local Site URL to `http://localhost:5173`. Add your deployed domain to Redirect URLs.

## 2. Configure environment
```bash
cp .env.example .env
```
Edit `.env`:
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```
Use only the public anon/publishable key in the browser. **Never use the service_role key in frontend code or commit it to Git.**

## 3. Run locally
Requires Node.js 18 or newer.
```bash
npm install
npm run dev
```
Open the URL shown by Vite, normally `http://localhost:5173`.

## 4. Deploy to Vercel
1. Push this project to a GitHub repository.
2. Import the repository into Vercel.
3. Framework preset: **Vite**; build command `npm run build`; output directory `dist`.
4. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables.
5. Deploy, then add the Vercel domain to Supabase Auth URL Configuration.

Netlify also works: build command `npm run build`, publish directory `dist`, with the same environment variables.

## Important launch/security notes
This is a functional starter/MVP, not a medically validated blood-matching service. Blood-group compatibility, donor eligibility, donation intervals, and final suitability must be verified by qualified medical staff or a licensed blood bank. The app's availability flag and matching alerts are not medical clearance.

The included prototype RLS policy lets authenticated users read profile records so the UI can show donor/requester details. Before a public launch, review privacy requirements and separate public profile fields from private phone/contact information (for example, expose contact details only through an approved request relationship or a secure RPC). Add rate limits, abuse reporting, request verification, audit logging, CAPTCHA/email verification, and a trusted moderation/admin workflow. Emergency alerts should not replace local emergency or hospital services.

## Workflow
1. User signs up and completes their profile.
2. A user can create a blood request or browse requests as a potential donor.
3. A donor accepts a pending request; the database prevents self-acceptance and duplicate acceptance.
4. The requester sees the donor's profile/contact details and confirms only after donation has actually happened.
5. Confirmation creates a donation record, marks the request completed, notifies the donor and awards milestones.

## Notes
- The emergency alert trigger matches exact blood group and `available=true`. It uses a 30 km radius if both user and requester have GPS coordinates; otherwise it falls back to matching city.
- The UI requests browser location only when the user clicks **Locate**. Location is optional.
- This starter currently models one donor acceptance per request. Multi-donor / partial-unit fulfilment needs a separate request-acceptance table and should be implemented before using the app for multi-unit requests.
