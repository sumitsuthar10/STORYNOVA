# Storynova browser studio with accounts

Unzip STORYNOVA-public.zip. Keep server.mjs and site/ together. This release runs as one Node 24 service. No npm installation is required for the prebuilt package. For local testing run `node server.mjs` and open http://127.0.0.1:4180. Accounts are created in .accounts/ by default. Keep this directory private and outside site/.

## Set up Clerk

1. Create an application in [Clerk Dashboard](https://dashboard.clerk.com/). Enable email as a fallback. Under **SSO connections** add Google and Facebook for sign-up and sign-in. Development can use Clerk’s shared credentials.
2. Under **User & authentication** enable Phone number and SMS codes. Check **SMS allowlist** for your target countries, including India for +91. Check availability and pricing before enabling real SMS. In development test mode use +12015550100 and code 424242.
3. Copy the development publishable key from **API keys**. In the source checkout put the following in frontend/.env. In the ZIP put .env beside server.mjs. Replace the placeholder with the entire key.

```ini
CLERK_PUBLISHABLE_KEY=pk_test_replace_me
```

4. Restart with `npm --prefix frontend run start:public` from the source root or `node --env-file=.env server.mjs` from the extracted ZIP. Open http://127.0.0.1:4180/login. No secret key is needed. The server retrieves public signing keys from the Clerk instance. Allow outbound HTTPS to that domain.
5. Verify sign-up, sign-out and returning users. Keep the same instance and domain. Local username accounts only work on loopback without the key. Their libraries are preserved separately. There is no automatic account or project migration. Back up exports before switching. Test and production accounts are separate.

## Deploy behind HTTPS

Create a production Clerk instance, configure its domain and DNS, and supply your own Google and Facebook app credentials in Clerk. Use the exact callback addresses shown by Clerk. Set CLERK_PUBLISHABLE_KEY to your production pk_live_ value on your host. The production server requires this key. To use the Docker command below, first export CLERK_PUBLISHABLE_KEY in your shell.


1. Use a Node 24 host or container service with persistent storage, one replica and at least 1 GB RAM. Choose a stable HTTPS domain. Configure the host to terminate HTTPS, redirect HTTP to HTTPS and limit registration and login traffic per client IP. The server also limits requests by username and socket address. Clients behind a proxy can share the socket limit.
2. Mount a persistent writable directory at /data. The container runs as the node user (UID 1000). Back up accounts.sqlite with SQLite backup tools. Losing this database loses the IDs that reconnect people to their libraries.
3. Set PUBLIC_ORIGIN to your exact browser origin such as https://studio.example.com without a trailing slash. Set NODE_ENV=production, DATA_DIR=/data and PORT=8080 if your host does not supply PORT. Run `node server.mjs` or build the bundled Dockerfile. Route all requests to that service. Static-only hosting cannot run accounts.
4. For a Docker host with a local HTTPS reverse proxy, replace the example domain and forward the domain to 127.0.0.1:8080.

```sh
docker build -t storynova .
docker volume create storynova-accounts
docker run -d -e CLERK_PUBLISHABLE_KEY --name storynova --restart unless-stopped -p 127.0.0.1:8080:8080 -v storynova-accounts:/data -e PUBLIC_ORIGIN=https://studio.example.com storynova
```

5. Test registration, sign-out, sign-in, a small render and a service restart before accepting users. Use Settings to check browser codec support. Try current desktop Chrome and WebM if MP4 is unavailable. Keep the tab open during export.


## Data and access

Clerk manages sign-in. The Node server checks Clerk sessions and maps each identity to a workspace in SQLite. The editor keeps projects in browser storage. Signing out leaves local files on disk. Use separate browser profiles on shared devices. Clearing site data or changing browsers, domains or Clerk instances can make a library inaccessible. Keep source backups.

Document account deletion, privacy and retention before launch. Keep the database private and exclude it and .env from release packages. Do not expose the desktop worker.

## Browser synchronization

Quick Create builds an editable timeline. Choose Preview to play the rendered cut or Export to create a file. Existing timelines stay unchanged until a user rebuilds them. Duplicate a project before rebuilding if it contains manual cuts.

Fast Sync estimates timing from audio pauses and word counts. Manual Sync starts with independent tracks. Smart Sync asks before running Whisper Tiny locally and uses word timestamps in preference to pasted times. The app serves the Transformers.js 3.8.1 runtime and ONNX WebAssembly files from /assets/. Keep these files together with the worker and serve over HTTPS or localhost. The first use needs access to Hugging Face model files and roughly 150 MB of available storage. Model cache availability depends on browser settings. A model download sends a request to the model host. The worker processes the audio on the device.

For reliable panel mapping, use a numbered heading such as `[Panel 2]`, a `Narration:` line and optional `Editing:` and `Subtitle:` lines. For a timed sound, try `Editing: Bass impact on "thunder"`. Unmatched keywords trigger at the cut and are flagged. Match percentages describe script word overlap, not the probability of a correct transcription. Check weak matches, especially for Hindi and mixed speech. Very long recordings can exceed browser memory during decoding or export.
