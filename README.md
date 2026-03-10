# Traffic Management System (LAN Web App)

This project is a **LAN-hosted Traffic Management System** website for:
- Reporting accident locations on a map
- Auto-sending **SOS notifications** to the nearest **Police Station** and **National Highway team**
- Escalating to **Hospital Emergency Ward** when severity is high/critical
- Ambulance mode: show **shortest route** (via OSRM when internet available) and send **traffic clearance requests** to traffic officers

## What you get
- **A working website**: `web/index.html` (runs in any modern browser)
- **Local database in-browser** using **IndexedDB** (no installs needed)
- **Server DB scripts** for later deployment: `database/schema.sql` + `database/sample_data.sql`

## How to run on a Local Area Network

### Option A (recommended): Windows IIS
1. Enable IIS: Windows “Turn Windows features on or off” → enable **Internet Information Services**.
2. Create a new site pointing to the `web/` folder.
3. Browse from other devices in the same LAN using:
   - `http://<YOUR_PC_IP>/`

### Option B: Any simple static server
You can use any static file server. For example, if you install Python later:

```bash
cd web
python -m http.server 8080 --bind 0.0.0.0
```

Then open: `http://<YOUR_PC_IP>:8080`

> Note: Avoid opening `web/index.html` as a `file:///` directly. Running via HTTP is more reliable for **IndexedDB**, **geolocation**, and **routing requests**.

## First-time setup in the website
1. Open **Sign in** and create an account (role: Dispatcher for full access).
2. Open **Agencies** tab.
3. Add at least:
   - 1 Police Station (type: Police)
   - 1 National Highway Team (type: Highway)
   - 1 Hospital (type: Hospital)
4. Set each agency **latitude/longitude** and a **coverage radius (km)**.

## SOS logic (current behavior)
- For every accident report:
  - Notify nearest **Police** within coverage radius
  - Notify nearest **Highway** within coverage radius
- If severity is **High** or **Critical**:
  - Notify nearest **Hospital (Emergency Ward)**
- Each generated notification includes one-click actions: **Call / SMS / WhatsApp / Email** (based on saved agency contact).
- Ambulance mode:
  - Calculates a route (shortest path) using public OSRM (needs internet)
  - “Request traffic clearance” notifies nearest **Police**

## Internet requirement (maps/routing)
- The **base map** uses OpenStreetMap tiles (internet needed). If you want fully-offline LAN maps, run an internal tile server and change the tile URL in `web/app.js`.
- The **shortest route** uses OSRM public routing (internet needed). Without internet, the app falls back to **direct distance** (straight line).

## Database

### Browser database (IndexedDB)
The website stores:
- agencies
- incidents
- notifications
- route requests
- users (local login)

### Server database scripts (SQL)
See:
- `database/schema.sql`
- `database/sample_data.sql`

You can later connect a backend (Node/Python/Java) to those tables to send **real SMS/WhatsApp/email** using an SMS gateway.

