# GTAVIPC download page

The Vercel build emits the standalone Arabic page at /GTAVIPC and its same-origin API at /api/gtavipc. Run npm ci, npm test and npm run build with Node 22. Stats use the private D1 Worker in database/worker.mjs and its SQL migration in database/schema.sql. Set GTAVIPC_METRICS_TOKEN and GTAVIPC_VISITOR_SECRET as server-only secrets. No production data belongs in the repository.

## Publishing a Windows download

The three original Drive objects were inspected. The torrent describes Xbox assets. The two ZIP files contain executables with no redistribution terms. Their reviewed sizes appear in the catalog. The catalog links to the three owner-supplied Google Drive file pages. Its Arabic display titles are accompanied by the original file names. No Drive binary is mirrored in this repository or sent through the site. An optional private R2 delivery takes precedence over a Drive link.

1. Check the publisher, Windows compatibility, distribution terms and the publisher's SHA-256. Review executable signatures or scan in an appropriate isolated system.
2. Upload the authorized bytes to a private Cloudflare R2 bucket at verified/<sha256>/<filename> with multipart upload for large files. Keep that content-addressed object immutable.
3. Configure GTAVIPC_R2_ACCOUNT, GTAVIPC_R2_BUCKET, GTAVIPC_R2_ACCESS_KEY and GTAVIPC_R2_SECRET_KEY on Vercel. Use read-only credentials for serving downloads.
4. Run node scripts/verify-gta-object.mjs FILENAME SHA256 PERMISSION_REFERENCE. It streams the object, verifies SHA-256 and length, and emits the delivery entry for catalog.json. Use a public or non-sensitive permission reference. Review the entry, build and deploy. Removing the entry disables new download grants. Issued grants expire after five minutes.

Counters record opens of public Drive links or successful issuance of private download links. Completed transfers are not reported by Google Drive. First-party cookies identify browsers. Visits are deduplicated for 30 minutes, per-file downloads for two minutes. The gateway excludes common automated agents, checks the request origin and sends pseudonymous identifiers to D1. Network identifiers rotate daily.

## Artwork

The logo with palms and gold outline matches the third reference: https://logos-world.net/wp-content/uploads/2024/10/Gta-6-Logo.png. The developer mark is the existing ABBEEDO logo. The page preloads the supplied YR Grand Theft AR GTA by Yusuf Refaiy / AlrefaiyArt from its own origin for the main headings and social preview. Body copy and secondary Arabic labels use the supplied Zain Mobile Swashes variable font.
