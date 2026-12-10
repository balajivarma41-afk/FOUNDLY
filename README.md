# FOUNDLY: The Lost & Found Detective

An AI-powered Lost & Found platform where an autonomous Gemini detective agent (**Detective Foundly**) investigates every case file through a transparent, privacy-first recovery loop:

`INTAKE -> INVESTIGATE -> MATCH -> INTERROGATE -> NOTIFY -> HANDOFF -> CLOSE`

---

## 1. Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["React + Vite PWA (Mobile-First)"]
    UI["Landing · 60s Report Wizard · Kanban · Case Detail · Interrogation · Handoff · Impact Heatmap · Judge Mode"]
    Auth["Firebase Auth (Google Sign-In)"]
    Map["Leaflet + OpenStreetMap + leaflet.heat"]
  end

  subgraph Server["Node/Express API"]
    Intake["Intake & Privacy Guard\n(gemini-4-hydrogen)"]
    Preview["Fast Preview & EN/HI/TE Translate\n(gemini-3.5-flash-lite)"]
    Embed["Semantic Vectors\n(gemini-embedding-2)"]
    Plaus["High-Thinking Plausibility\n(gemini-4-carbon · ThinkingLevel.HIGH)"]
    Verify["Dynamic Interrogation & Grader\n(gemini-4-neon)"]
    Ground["Local Web Intel\n(gemini-4-hydrogen + Google Search)"]
    Vault[("Server-Only Secret-Detail Vault\n(Never Client-Readable)")]
  end

  subgraph Data["Firebase Cloud Platform"]
    FS[("Cloud Firestore\n(Eight-Pillar Security Rules)")]
    ST[("Cloud Storage\n(Validated Uploads)")]
  end

  UI --> Auth
  UI --> Map
  UI <--> FS
  UI --> Intake & Preview & Plaus & Verify & Ground
  Intake --> Embed --> Vault
  Verify <--> Vault
  Intake --> ST
```

## 2. Folder Tree

```text
/
├── server.ts                       # Full-stack Express + Vite server (all Gemini AI endpoints + Secret Vault)
├── functions/
│   ├── prompts.ts                  # All Detective Foundly system prompts & structured JSON schemas
│   └── index.ts                    # Separate Gemini pipeline helpers
├── firestore.rules                 # Hardened Eight-Pillar Firestore Security Rules (ESLint-verified)
├── storage.rules                   # Image type & size validated Storage rules
├── firebase.json                   # Hosting, Functions, Firestore, Storage configuration
├── firebase-blueprint.json         # Strict entity/collection schema blueprint
├── security_spec.md                # Phase 0 Dirty Dozen adversarial test specification
├── firestore.rules.test.ts         # Inventory of planned Firestore emulator cases
├── public/                         # PWA manifest icons (SVG + 180/192/512/maskable PNGs)
└── src/
    ├── App.tsx                     # Root shell, routing, Firebase Auth + Firestore sync, Judge Mode
    ├── lib/firebase.ts             # Firebase SDK init (explicit firestoreDatabaseId) + error handler
    ├── services/
    │   ├── agentApi.ts             # Typed client API for /api/agent/*
    │   └── firestoreSync.ts        # Firestore CRUD with payload bounds
    ├── data/seedData.ts            # 25 realistic cases, 5 Collection Points, 3 true matches, 60s Judge script
    ├── utils/
    │   ├── scoring.ts              # Haversine, cosine similarity, time/location decay, weighted overall score
    │   ├── scoring.test.ts         # Unit tests + E2E happy-path verification
    │   └── sound.ts                # Match ping chime & client-side image compression
    ├── i18n/translations.ts        # English, Hindi, and Telugu UI localization
    ├── hooks/usePWAInstall.ts      # Install prompt & offline status hooks
    └── components/                 # Landing, ReportWizard, Kanban, CaseDetail, Verification, Handoff, Browse, Impact, Points, Admin, JudgeMode, LeafletMap
```

---

## 3. Local Development and Deployment

### Run locally

Use Node.js 24 and Bun. Install the locked dependencies, copy `.env.example` to `.env`, and set `GEMINI_API_KEY` in that file for the live AI routes.

```bash
bun install --frozen-lockfile
bun run dev
```

Open `http://localhost:3000`. The Express development server provides both Vite and `/api/agent/*`.

### Verify and build

```bash
bun run lint
bun run lint:rules
bun run test
bun run build
```

`lint` checks the app and Express server. `lint:rules` checks Firestore rule syntax and lint rules. `test` exercises scoring, a simulated recovery flow, API response handling, verification attempts, handoff confirmation, and sensitive photo rendering. The Firestore scenario inventory lists cases for future emulator tests.

The Gemini pipeline helpers have a separate TypeScript project. Run `npm --prefix functions install`, then `npm --prefix functions run build` to compile them.

### Run the production app

Set `GEMINI_API_KEY` in the server environment. On PowerShell, build the frontend and start Express with:

```powershell
bun run build
$env:NODE_ENV = 'production'
bun run start
```

On macOS or Linux, start the server with `NODE_ENV=production bun run start` after the build. Express serves the production assets and API from the same origin. Verifying the live flow requires a valid Gemini key and a Firebase project with Google sign-in, the app's named Firestore database, and Cloud Storage configured.

### Deploy Firebase resources

Sign in with the Firebase CLI and select the project that matches `firebase-applet-config.json`. Deploy the rules and indexes to the database configured in `firebase.json`.

```bash
firebase login
firebase use --add
firebase deploy --only firestore,storage
```

Firebase Hosting serves the built frontend. To use it for the full app, route `/api/agent/*` to the Express host before deploying Hosting. The pipeline helpers under `functions/` currently have no Firebase trigger or HTTP wrapper.

---

## 4. Hackathon Screenshot Checklist

1. **Landing Hero**: Animated magnifying lens scanning the dark-navy noir desk + live recovery counters + `Run 60s Judge Mode`.
2. **60-Second Report Wizard**: Camera/photo upload, Voice dictation (EN/HI/TE), instant low-latency AI preview, Leaflet radius pin, and Secret-Detail Vault field.
3. **Case Detail (Hero Screen)**: 3-column view showing Item + Map + Search Grounding (left), animated **Detective's Notebook** timeline (center), and **Evidence Board** with Radial Score Gauge + 5-signal bars (right).
4. **Dynamic Interrogation**: Calm chat-style verification with plausible trap decoys and semantic grading.
5. **Safe Handoff Protocol**: Scannable QR code, 6-digit handover PIN, Collection Point map, AI Mediator chat, and dual confirmation confetti.
6. **Impact Dashboard**: Recharts funnel/category/recovery-time graphs, Leaflet hotspot heatmap, Gemini Prevention Tips, and Karma Leaderboard.
7. **Judge Mode Overlay**: Live 60-second narrated loop animating every step in real time.

---

## 5. Two-Minute Hackathon Pitch & Demo Script

- **0:00–0:20 (The Hook)**: Traditional Lost & Found boards fail in two opposite ways—either items sit unmatched in text lists, or posting photos publicly lets impostors claim someone else's laptop or wallet. **Foundly** replaces passive boards with an autonomous Gemini investigator: *Detective Foundly*.
- **0:20–0:50 (Judge Mode Live Walkthrough)**: Click **Run 60s Judge Mode** right on the hero screen. Watch a student lose a navy waxed-canvas backpack on Campus Shuttle 51B and a finder post one 95 minutes later at the terminus.
- **0:50–1:25 (Four Core Innovations)**:
  1. **Secret-Detail Vault**: Gemini splits every upload into public traits and private hidden proofs (interior green dinosaur keychain, lab notebook, scratches) locked strictly server-side.
  2. **Explainable Detective's Notebook & High-Thinking Plausibility**: Judges see *how* Foundly scores Visual, Semantic, Time, Location, and physical travel plausibility (`gemini-4-carbon`, `ThinkingLevel.HIGH`) while rejecting decoys.
  3. **Dynamic Trap Interrogation & Fraud Shield**: Claimants answer bespoke questions including plausible decoy traps, graded semantically by `gemini-4-neon` with automatic 24-hour lockout on fraud patterns.
  4. **Standing Stakeout & Safe Handoff**: Every lost report stays on watch, auto-rescanning new finds across English, Hindi, and Telugu, then closes via a one-time QR code, 6-digit PIN, Collection Point map, and Good Samaritan Karma.
- **1:25–2:00 (Live Interactive Proof)**: Open `CASE-1041`, click **This looks like mine** to run a live Gemini interrogation, toggle **Impact Dashboard** to show the Leaflet hotspot heatmap and AI Prevention Tips, and highlight Privacy Guard auto-masking on `CASE-1049`.
