# Realtime Whiteboard

A collaborative drawing board built by Ago-Laur Luik (frontend) and Rando Viimne (backend) as a portfolio project. Users can create or join a board, draw shapes and strokes, edit objects together, and see remote cursors, selections, previews and laser pointers.

For the codebase map and data flow, see [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md). For the AI Build flow, see [AI_OVERVIEW.md](./AI_OVERVIEW.md).

## Features

- Shared boards with real-time object edits and presence
- Pen, laser pointer, shapes, arrows, text and sticky notes
- Selection, multi-selection, movement, resizing and rotation
- Zoom, pan, keyboard shortcuts, and local undo/redo

## Requirements

- For a fully local run: **Node.js 22.12 or newer**, npm, and MongoDB listening on port 27017.
- For a Docker run: Docker with the `docker compose` command. The frontend, backend and MongoDB run in containers; a local Node installation is not needed.

The app uses these default addresses: frontend `http://localhost:5173`, API/socket server `http://localhost:3000`, and MongoDB `localhost:27017` when run locally. The frontend connects to Socket.IO on its own origin; Vite proxies `/socket.io` to the backend. Set `BACKEND_PROXY_TARGET` for a backend at another address (Compose sets it to `http://backend:3000`).

AI Build uses the Gemini API from the backend. Set `GEMINI_API_KEY` in the backend process environment to enable it; the key must stay out of the frontend and source control. The default model is `gemini-3.1-flash-lite`, and `GEMINI_MODEL` can override it. The API key and free-tier access are managed in [Google AI Studio](https://aistudio.google.com/apikey). Without a key, board chat and drawing still work, but AI Build shows a configuration error.

Image uploads use Cloudinary. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the backend environment (or in the environment used by Docker Compose). Keep the API secret on the server. Connected users can add PNG, JPEG, GIF, or WebP images up to 5 MB with the **Image** button. Boards expire 12 hours after creation; the backend checks every 30 seconds, deletes that board's Cloudinary images, then deletes the board from MongoDB. Failed Cloudinary deletion is retried at the next check. Cloudinary CDN caches may briefly retain delivered copies after deletion, and enabled backups retain deleted assets.

When AI Build fails, chat shows an error and a reference ID. Match that ID to the structured backend log entry for the likely cause, provider status, and safe response diagnostics. With Docker, use `docker compose logs --tail=100 backend`; local development writes the same entries to the backend terminal. The logs omit API keys, instructions, and generated board content.

## Run locally

1. Start MongoDB on `localhost:27017`. If you have Docker but no local MongoDB installation, you can run just the database with `docker compose up -d mongo`.
2. From the repository root, install backend/shared dependencies and build the shared package:

   ```bash
   npm ci
   npm run build --workspace=@whiteboard/common
   ```

3. Start the backend. Set `DATABASE_URL` on this command because the checked-in [backend/.env](./backend/.env) uses the Compose hostname `mongo`, which is not available to a process running directly on your computer. Export `GEMINI_API_KEY` in this terminal first if you want AI Build:

   ```bash
   DATABASE_URL=mongodb://127.0.0.1:27017/realtime-whiteboard npm run start-dev --workspace=backend
   ```

4. In another terminal, install and start the frontend:

   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

5. Open `http://localhost:5173`. Enter a username and create a board. To try collaboration, copy the board ID and join from a second browser tab or window.

The root [package.json](./package.json) includes the backend and shared package as npm workspaces. The frontend is a separate npm project, so it needs its own `npm ci`.

If a local backend build reports `EACCES` while writing under `backend/dist`, an older Docker run may have left generated files owned by another user. Restore ownership once with `sudo chown -R "$(id -u):$(id -g)" backend/dist`, then retry. The current Compose setup keeps generated backend and shared build output in container volumes to prevent new ownership conflicts.

## Run with Docker

From the repository root:

```bash
docker compose up --build
```

Open `http://localhost:5173`. [docker-compose.yml](./docker-compose.yml) starts MongoDB, the NestJS backend on port 3000, and the Vite frontend on port 5173. It sets the backend's `DATABASE_URL` to the Compose service hostname `mongo`. Source folders are mounted into the containers for development; changes to the frontend and backend are watched. Generated backend/shared build output stays in container volumes. The first frontend start installs its npm dependencies and may take a little longer.

For AI Build in Docker, put `GEMINI_API_KEY=your-key` in a root `.env` file or export it in the shell before `docker compose up --build`. Compose passes it to the backend container. The root `.env` is ignored by Git.

To stop the containers, press Ctrl+C or run `docker compose down` from another terminal. MongoDB data is kept in the `mongo-data` volume between starts. Run `docker compose down --volumes` only when you want to delete that stored board data.

## Test through ngrok

Start the app with Docker as above, or follow the local run steps. Then install ngrok, add your account authtoken once, and start a tunnel to the frontend in another terminal:

```bash
ngrok config add-authtoken YOUR_NGROK_AUTHTOKEN
ngrok http 5173
```

Open the HTTPS forwarding URL shown by ngrok on another device or send it to a tester. They can create a board and share its board ID to test collaboration. Keep both the app and ngrok running while testing. The frontend and Socket.IO use the same public URL; only port 5173 needs a tunnel. On ngrok's free plan, a browser may first show a Visit confirmation page.

## Checks

From the repository root:

```bash
npm run build --workspace=@whiteboard/common
npm run build --workspace=backend
npm run lint --workspace=backend
```

From `frontend/`:

```bash
npm run build
npm run lint
```

There is no configured root test script. See [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) for the main modules and where to start when changing a feature.
