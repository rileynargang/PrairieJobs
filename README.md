![An illustrated Saskatchewan prairie landscape](public/prairie.svg)

# PrairieJobs

A mobile-first job search app for Saskatchewan, created by [@rileynargang](https://github.com/rileynargang).

[**Open PrairieJobs**](https://prairiejobs.foggyonyx1024.chatgpt.site) · [SaskJobs.ca](https://www.saskjobs.ca/index.jsp)

PrairieJobs brings job searches, application instructions and follow-up dates together on your phone. The app runs in a browser and can be installed on your home screen. No account is required.

## What you can do

- **Find jobs** by keyword, employer, occupation code or location. Filter by posting date, job category and multiple openings.
- **Read the full posting** with headings and numbered duties. Tap **How to apply** for the deadline, instructions and available employer contacts.
- **Create an alert** from a search. The app compares listing IDs so it can flag new matches even when they appear on the same day.
- **Explore recommendations** in **For you**. Ranked results explain how they relate to an alert, a saved job or a previous application.
- **Track an application** from the first submission to an interview or offer. Add a private note and a follow-up date, then check **Due now** to see what needs attention.

On iPhone, open the app in Safari and choose **Share → Add to Home Screen**. On Android, use **Add to Home screen** or **Install app** in Chrome.

## Run locally

Use Node.js 24.6 or later and npm. There are no third-party npm dependencies. From the project directory, run

```sh
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). To use another port, run `npm start -- --port 4200`.

The first build downloads the public listing index from PrairieJobs and saves it in `data/jobs.json`. Allow internet access for this step. Later builds reuse that file. Neither the downloaded listings nor any personal records are checked into Git.

| Command | Purpose |
| --- | --- |
| `npm test` | Build the app and run the Node test suite |
| `npm run refresh` | Download a fresh starting index for the next build |
| `npm run build` | Package the app as a single Worker module at `dist/server/index.js` |

## How it works

The frontend uses JavaScript, HTML, CSS and a service worker. Opening or returning to the app checks for new SaskJobs listings. The server fetches small batches while the app is open. A shared lock prevents duplicate imports, and a completed import replaces the last good index. Detailed postings load on demand.

| Source | Responsibility |
| --- | --- |
| `public/app.js` | Search interface, application details and local storage |
| `public/discovery.js` | Recommendations, new matches and follow-up dates |
| `public/format.js` | Paragraphs, headings and lists in employer descriptions |
| `public/sw.js` | Offline app shell and last downloaded search results |
| `worker/parser.js` | Extraction of public listing and application fields |
| `worker/routes.js` | HTTP endpoints, incremental refresh and caching |
| `scripts/` | Snapshot download, build, validation and local server |

The local server keeps the shared listing cache in memory. Production uses a Cloudflare Worker with an R2 bucket bound as `BUCKET`. This repository is a standalone source copy. Pushing a commit does not redeploy the live app.

## Privacy and data

Saved jobs, alerts, statuses and notes stay in this browser on this device. Clearing site data removes them. Reminders appear inside the app. PrairieJobs does not send applications, email or push notifications.

PrairieJobs is independent of SaskJobs. Job postings belong to their respective sources. Verify availability, contact details and application instructions on the original posting. Some email addresses are visible only on SaskJobs. Full descriptions and new listings require a network connection.

The bundled DM Sans typeface includes its [font license](public/font-license.txt).
