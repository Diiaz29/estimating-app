# Click-through preview of the new look

Builds the real app against recorded, made-up jobs (`recorded.json`, and `books.json` for the Finances page), so it can be opened
anywhere without signing in and never contacts the live database. Not part of the site:
`npm run build` doesn't touch this folder.

`npx vite build -c preview/vite.config.ts` writes `preview/dist`.
