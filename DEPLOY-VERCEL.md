# Put SignBridge on Vercel

You need Node.js (https://nodejs.org) on your computer and your Vercel account.
Open a terminal inside the `signbridge-main` folder (the one with `app.py`) and run:

    npx vercel login
    npx vercel
    npx vercel env add SECRET_KEY production
    npx vercel --prod

- Accept the suggested answers for the project questions.
- For `SECRET_KEY`, type any long random text of your own. Keep it private.
- The last command prints the address of your site.

## What is different on Vercel

- There are no accounts: every visitor is a guest.
- History and analytics are temporary and can reset at any time.
- Signs you teach are kept in your browser, for that site address only.

## Share your training with everyone

1. Open **Sign Words** on your site, teach the signs, then press **Export my signs**.
2. Replace `static/data/my-signs.json` with the exported `my-signs.json`.
3. Run `npx vercel --prod` again.

The file then becomes public: anyone can download it.
If you trained on your own computer first, export there and import on the Vercel site.
