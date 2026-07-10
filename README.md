# RideFlow AI

An AI-powered vehicle rental booking agent. MERN stack project with an Express/MongoDB backend and a React (Vite + Tailwind CSS) frontend.

## Structure

```
/backend   Express API server
/frontend  React app (Vite + Tailwind CSS)
```

## Prerequisites

- Node.js 18+
- A MongoDB Atlas cluster (or any MongoDB connection string)

## Backend setup

```bash
cd backend
npm install
cp .env.example .env
```

Edit `.env` and set:

- `MONGODB_URI` — your MongoDB Atlas connection string
- `GEMINI_API_KEY` — your Google Gemini API key (for the AI booking agent)
- `PORT` — port for the server (defaults to 5000)

Seed the database with 5 sample vehicles:

```bash
npm run seed
```

Start the server:

```bash
npm run dev
```

The API will be available at `http://localhost:5000`.

### API Routes

- `GET/POST /api/vehicles`
- `GET/PUT/DELETE /api/vehicles/:id`
- `GET/POST /api/bookings`
- `GET/PUT/DELETE /api/bookings/:id`

## Frontend setup

```bash
cd frontend
npm install
npm run dev
```

The app will be available at `http://localhost:5173`.

## Environment variables

See `backend/.env.example` for the required variables.
