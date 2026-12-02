# Wave 0 · Owner checklist

About 45 minutes. No code, no terminal. Do these in any order; Wave 1 does not wait on them. Reply with the bracketed answers when done.

## GitHub

**1. Unstick the nightly job (K1).** github.com/JWest1212/sb-daymaker, Actions tab, "nightly-ingest" in the left list. Open run #131, press Cancel workflow. Same for #132. Back on "nightly-ingest", press Run workflow (top right), leave every box unticked, press the green Run workflow. Wait about 20 minutes. [Reply: green or red]

## Vercel (vercel.com, the sb-daymaker project)

**2. Analytics on (K2).** Analytics tab. If it shows an Enable button, press it. [Reply: on]

**3. Add two environment variables.** Settings, Environment Variables. Add each for Production, Preview and Development:
- `ALERT_TO` = the inbox where alarms should land.
- `ADMIN_EMAILS` = the email you sign in to the cockpit with. Only that one.

## Supabase (supabase.com, the SB Daymaker project)

**4. Public sign-ups off (K5).** Authentication, Sign In / Providers. Turn off "Allow new users to sign up". Save.

**5. Leaked-password protection.** Authentication, then Attack Protection (on some layouts it sits under Providers, Email). Turn on "Prevent use of leaked passwords". Save.

**6. Two-factor on your Supabase account.** Your avatar (top right), Account preferences, Security. Add an authenticator app. This protects the Supabase dashboard itself.

## Google and Bing

**7. Search Console (K3).** search.google.com/search-console, Add property, choose **URL prefix**, enter `https://sbdaymaker.com`. Under "Other verification methods" pick **HTML tag** and copy the long code inside `content="..."`. [Reply: that code. I add it to the site in Wave 1, then you press Verify.]

**8. Bing.** bing.com/webmasters, sign in, choose **Import from Google Search Console** once step 7 is verified. Nothing else needed.

## Resend

**9. Sending domain (K4).** resend.com, Domains. [Reply: does sbdaymaker.com say Verified?]

## New free accounts

**10. Error tracker.** Sign up at sentry.io (free Developer plan), create a Next.js project. [Reply: the DSN it shows, a long address starting `https://`. It is not a secret, but send it here rather than adding it yourself.]

**11. Uptime checker.** Sign up at uptimerobot.com (free). Nothing to configure yet; Wave 1 tells you the exact monitor to add.

## One decision

**12. Who generates the art for Gate B.** [Reply: A or B]
- **A (default):** I run the batch on Google's Gemini image model. You create a key at aistudio.google.com, Get API key, and add it in Vercel as `GEMINI_API_KEY`. One-time cost estimated $20 to $60.
- **B:** You generate in ChatGPT from the prompt sheet I give you and upload the files.

---

**Moved out of Wave 0 · cockpit two-factor.** The spec lists "enroll two-factor on Jim's account" here, but the app has no screen to enroll a second factor for cockpit sign-in, and Supabase's dashboard cannot do it for you. Wave 1 builds a one-time enrollment step on the cockpit login; you scan the code then, as part of Gate A.
