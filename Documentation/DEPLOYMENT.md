# AntarAalay.ai - Deployment Guide

## Prerequisites

- Docker installed
- Firebase project with Authentication & Storage enabled
- Supabase account with PostgreSQL database
- Stability AI API key (for Stable Diffusion)

## Architecture

**Backend Stack:**
- Python 3.11 + FastAPI
- PostgreSQL (Supabase)
- Firebase Storage (image uploads)
- Firebase Auth (authentication)

**Frontend Stack:**
- Next.js + React + TypeScript
- Tailwind CSS
- Zustand + React Query

## Deploy the Full Project

This repository contains separate frontend and backend services. Connect the full
repository to your hosting provider, but deploy the frontend and API as separate
services: Vercel hosts the Next.js frontend, while a Python-capable host such as
Render runs the FastAPI backend. Do not deploy from the repository root: its
`index.html` is an AR test page, not the main application homepage.

### Frontend on Vercel

1. Import the repository into Vercel.
2. Set **Root Directory** to `Frontend` and leave the framework preset as
   **Next.js**.
3. Use `npm ci` for installation and `npm run build` for the build command.
   Leave the output directory at the Next.js default.
4. Add these environment variables in the Vercel project settings:

   - `NEXT_PUBLIC_API_URL`: the deployed backend URL, for example
     `https://your-api.onrender.com`
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`

   Get the Firebase values from the Firebase console's web app configuration.
   These `NEXT_PUBLIC_` values are included in the browser bundle and must not
   contain private service-account credentials.
5. Add the deployed Vercel domain to Firebase Authentication's authorized
   domains, then redeploy after setting the environment variables.

The room compass requests device-orientation permission in the browser. Test it
on an HTTPS deployment and allow the prompt on supported mobile browsers. If a
device does not expose an absolute compass heading, the compass dial remains
available as a manual fallback.

### Backend on Render

1. Create a Render Web Service from the same repository and set **Root
   Directory** to `Backend`.
2. Set the build command to `pip install -r requirements.txt`.
3. Set the start command to
   `uvicorn main:app --host 0.0.0.0 --port $PORT`.
4. Configure a persistent PostgreSQL `DATABASE_URL`, Firebase Admin
   credentials, and the AI provider credentials required by your chosen engine.
For Stability image generation, set `STABLE_DIFFUSION_API_KEY`. For
image-based Vastu assessment after generation, set `GEMINI_API_KEY`.
The room-photo generation endpoint uses Stability's image-to-image API; it
returns an error when the key is missing or the provider fails, rather than
returning unrelated sample or text-only images.
Do not use local SQLite or local model weights for a production service.
The default Gemini vision model is `gemini-2.5-flash`;
   override it with `VASTU_VISION_MODEL` only when needed. Keep this key on the
   backend; never add it to Vercel or a `NEXT_PUBLIC_` variable. Without the
   key, generated designs still complete, but their assessments report that
   Gemini is not configured and no Vastu image score is produced. Gemini
   evaluates each generated variation before the design response is returned.
5. Set `CORS_ORIGINS` to the deployed frontend origin (for example,
   `https://your-project.vercel.app`). Multiple allowed origins can be
   comma-separated. For local development, include `http://localhost:3000`.
6. Set Vercel's `NEXT_PUBLIC_API_URL` to the deployed backend URL and redeploy
   the frontend.

The backend health endpoint is `/health`. AI model inference may need an
external provider or a separate GPU host; Vercel is not a GPU model host.

## Quick Start - Docker Compose

```bash
# Clone repo
git clone https://github.com/yourusername/AntarAalay.ai.git
cd AntarAalay.ai

# Create .env file
cp Backend/.env.example .env
# Edit .env with your credentials

# Start all services
docker-compose up -d

# Check logs
docker-compose logs -f backend
```

## Backend Deployment (Render)

### 1. Environment Variables

Create `.env` file:
```
DATABASE_URL=postgresql://postgres:[password]@db.[project].supabase.co:5432/postgres
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_API_KEY=your-firebase-api-key
STABLE_DIFFUSION_API_KEY=your-stability-api-key
```

### 2. Deploy to Render

1. Create a new **Web Service** on Render and connect your GitHub repo.
2. Set **Root Directory** to `Backend`.
3. Set environment variables (copy from .env)
4. Build command: `pip install -r requirements.txt`
5. Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`

## Frontend Deployment (Vercel)

### 1. Environment Setup

Set these in Vercel's project environment settings (or in
`Frontend/.env.local` for local development):
```
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=...
NEXT_PUBLIC_API_URL=https://your-backend-url.onrender.com
```

### Deploy

```bash
cd Frontend
npm ci
vercel --prod
```

Or import the repository in Vercel and set its Root Directory to `Frontend`.

## Database Setup (Supabase)

1. Create new project at supabase.com
2. Go to **Database** → **New table**
3. Run migrations (or use SQL):
```sql
-- Users table
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT,
    photo_url TEXT,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP
);

-- Rooms table
CREATE TABLE rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    room_type TEXT NOT NULL,
    direction TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP
);

-- Designs table
CREATE TABLE designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES rooms(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    style TEXT NOT NULL,
    budget INTEGER,
    image_1_url TEXT,
    image_2_url TEXT,
    image_3_url TEXT,
    estimated_cost FLOAT,
    budget_match_percentage FLOAT,
    furniture_breakdown JSONB,
    vastu_score INTEGER,
    vastu_suggestions JSONB,
    vastu_warnings JSONB,
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP
);
```

## Firebase Setup

### 1. Authentication
1. Go to Firebase Console → Authentication
2. Enable **Google** sign-in
3. Add authorized domains (localhost, your-vercel-domain)

### 2. Storage
1. Go to Storage
2. Create bucket (default: `{project-id}.appspot.com`)
3. Set rules:
```rules
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read: if true;
      allow write: if request.auth != null;
    }
  }
}
```

### 3. Get Credentials
1. Project Settings → General → Project ID
2. Project Settings → Service Accounts → Generate new private key (for backend)

## Post-Deployment Checklist

- [ ] Backend health check: `GET /health` returns 200
- [ ] Database connected (no errors in logs)
- [ ] Firebase auth works (test login)
- [ ] Image upload works (test room upload)
- [ ] CORS configured for frontend domain
- [ ] Vastu API responding

## Local Development

```bash
# Backend
cd Backend
pip install -r requirements.txt
uvicorn main:app --reload

# Frontend (new terminal)
cd Frontend
npm install
npm run dev
```

## Troubleshooting

### Database Connection Issues
- Verify DATABASE_URL format
- Check Supabase connection string includes password

### Firebase Storage Issues
- Verify FIREBASE_PROJECT_ID matches bucket name
- Check Firebase Storage rules allow writes

### CORS Errors
- Add frontend domain to CORS origins in `app/main.py`
