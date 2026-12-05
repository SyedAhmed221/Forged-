# First-month Premium offer email

Apply the marketing preferences migration before deploying the web app. Set a random `MARKETING_UNSUBSCRIBE_SECRET` of at least 32 characters on the web deployment and use the same value on the campaign runner. Keep it private.

Users can opt in under **Settings → Your account → Offer emails**. The campaign selects opted-in, verified Free accounts that are eligible for their first monthly subscription. It excludes active complimentary Premium and any account that has previously subscribed. Emails carry an unsubscribe link and support inbox providers’ one-click unsubscribe.

Run a preview from the repository root using the authorized campaign database connection:

```sh
node --import tsx scripts/first-month-offer-email.ts
```

This prints the recipient count and the draft. It does not print addresses or call Resend. Use the private runner environment variables documented in `.env.example`. Only with send authorization, configure a verified Resend sender, the unsubscribe secret shared with the web app, and the live offer variables, and pass `--send` to the same command. The script checks that the offer is live before sending.

Each claimed recipient is recorded before requesting delivery. If delivery stops with an unconfirmed claim, match the request in Resend before retrying or clearing the claim. A rerun skips all claimed recipients to avoid duplicate emails.
