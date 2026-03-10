/* global L, TMS_DB */

(() => {
  // ---------- Utilities ----------
  function toNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function haversineKm(aLat, aLng, bLat, bLng) {
    const R = 6371;
    const dLat = ((bLat - aLat) * Math.PI) / 180;
    const dLng = ((bLng - aLng) * Math.PI) / 180;
    const lat1 = (aLat * Math.PI) / 180;
    const lat2 = (bLat * Math.PI) / 180;
    const x =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    return R * c;
  }

  function fmtCoord(n) {
    return typeof n === "number" ? n.toFixed(6) : "—";
  }

  function sevRank(sev) {
    switch (sev) {
      case "LOW":
        return 1;
      case "MEDIUM":
        return 2;
      case "HIGH":
        return 3;
      case "CRITICAL":
        return 4;
      default:
        return 0;
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function b64ToBuf(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function pbkdf2Hash(password, saltBuf, iterations) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
      "deriveBits",
    ]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBuf, iterations, hash: "SHA-256" },
      keyMaterial,
      256
    );
    return bits;
  }

  function normalizeUsername(u) {
    return String(u ?? "").trim().toLowerCase();
  }

  function normalizePhoneForWhatsApp(phone) {
    const digits = String(phone ?? "").replaceAll(/[^\d]/g, "");
    return digits || null;
  }

  function badgeForSeverity(sev) {
    return `<span class="badge badge-sev-${sev}">${sev}</span>`;
  }

  async function safeGeolocate() {
    return await new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 6000 }
      );
    });
  }

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const navLinks = Array.from(document.querySelectorAll("[data-route]"));
  const viewTitle = $("viewTitle");
  const viewSubtitle = $("viewSubtitle");
  const statusDb = $("statusDb");
  const mapHint = $("mapHint");
  const userBadge = $("userBadge");
  const btnLogout = $("btnLogout");

  // Report form
  const formReport = $("formReport");
  const reportLat = $("reportLat");
  const reportLng = $("reportLng");
  const reportSeverity = $("reportSeverity");
  const reportInjured = $("reportInjured");
  const reportDesc = $("reportDesc");
  const btnUseMyLocation = $("btnUseMyLocation");

  // Incidents
  const btnRefreshIncidents = $("btnRefreshIncidents");
  const btnCenterOnSelected = $("btnCenterOnSelected");
  const incidentList = $("incidentList");

  // Ambulance
  const formAmbulance = $("formAmbulance");
  const ambuLat = $("ambuLat");
  const ambuLng = $("ambuLng");
  const btnAmbuUseMyLocation = $("btnAmbuUseMyLocation");
  const btnAmbuCenter = $("btnAmbuCenter");
  const ambuDestination = $("ambuDestination");
  const ambuRouteInfo = $("ambuRouteInfo");
  const btnRequestClearance = $("btnRequestClearance");

  // Agencies
  const formAgency = $("formAgency");
  const agencyType = $("agencyType");
  const agencyName = $("agencyName");
  const agencyLat = $("agencyLat");
  const agencyLng = $("agencyLng");
  const agencyRadius = $("agencyRadius");
  const agencyPhone = $("agencyPhone");
  const agencyEmail = $("agencyEmail");
  const btnAgencyUseMap = $("btnAgencyUseMap");
  const btnLoadDemoAgencies = $("btnLoadDemoAgencies");
  const btnRefreshAgencies = $("btnRefreshAgencies");
  const agencyList = $("agencyList");

  // Auth
  const formSignIn = $("formSignIn");
  const signInUsername = $("signInUsername");
  const signInPassword = $("signInPassword");
  const formSignUp = $("formSignUp");
  const signUpName = $("signUpName");
  const signUpRole = $("signUpRole");
  const signUpUsername = $("signUpUsername");
  const signUpPassword = $("signUpPassword");

  // Notifications
  const btnRefreshNotifications = $("btnRefreshNotifications");
  const btnClearNotifications = $("btnClearNotifications");
  const notificationList = $("notificationList");

  // Reset
  const btnResetAll = $("btnResetAll");

  // ---------- Map ----------
  const defaultCenter = { lat: 20.5937, lng: 78.9629 }; // India (edit as needed)
  const map = L.map("map", { zoomControl: true }).setView([defaultCenter.lat, defaultCenter.lng], 5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const markers = {
    report: L.marker([defaultCenter.lat, defaultCenter.lng], { draggable: true }),
    ambulance: L.marker([defaultCenter.lat, defaultCenter.lng], { draggable: true }),
  };
  markers.report.addTo(map);
  markers.ambulance.addTo(map);
  let selectedIncidentId = null;
  let incidentLayerGroup = L.layerGroup().addTo(map);
  let agencyLayerGroup = L.layerGroup().addTo(map);
  let routeLayer = L.geoJSON(null, { style: { color: "#198754", weight: 5, opacity: 0.85 } }).addTo(map);

  function setReportLocation(lat, lng, center = false) {
    reportLat.value = String(lat);
    reportLng.value = String(lng);
    markers.report.setLatLng([lat, lng]);
    if (center) map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }

  function setAmbulanceLocation(lat, lng, center = false) {
    ambuLat.value = String(lat);
    ambuLng.value = String(lng);
    markers.ambulance.setLatLng([lat, lng]);
    if (center) map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }

  // Click map: set report location by default
  map.on("click", (e) => {
    if (currentRoute === "agencies") {
      agencyLat.value = String(e.latlng.lat);
      agencyLng.value = String(e.latlng.lng);
      mapHint.textContent = `Agency location set: ${fmtCoord(e.latlng.lat)}, ${fmtCoord(e.latlng.lng)}`;
      return;
    }
    setReportLocation(e.latlng.lat, e.latlng.lng);
    mapHint.textContent = `Accident location set: ${fmtCoord(e.latlng.lat)}, ${fmtCoord(e.latlng.lng)}`;
  });

  markers.report.on("dragend", () => {
    const ll = markers.report.getLatLng();
    reportLat.value = String(ll.lat);
    reportLng.value = String(ll.lng);
  });

  markers.ambulance.on("dragend", () => {
    const ll = markers.ambulance.getLatLng();
    ambuLat.value = String(ll.lat);
    ambuLng.value = String(ll.lng);
  });

  // ---------- Routing / Views ----------
  const viewMeta = {
    auth: { title: "Sign in", subtitle: "Create an account or sign in to use the system." },
    report: {
      title: "Report Accident",
      subtitle: "Click the map to set the accident location, then send SOS.",
    },
    incidents: { title: "Incidents", subtitle: "View accidents reported on the LAN." },
    ambulance: {
      title: "Ambulance",
      subtitle: "Shortest route guidance + request traffic clearance SOS.",
    },
    agencies: {
      title: "Agencies",
      subtitle: "Add Police / Highway / Hospital contacts with coverage radius.",
    },
    notifications: { title: "Notifications", subtitle: "All SOS messages generated by the system." },
  };

  const SESSION_KEY = "tms_session_user_v1";
  let currentUser = null; // {id, username, displayName, role}

  function setUser(u) {
    currentUser = u;
    if (u) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(u));
      userBadge.textContent = `${u.displayName} (${u.role})`;
      userBadge.classList.remove("d-none");
      btnLogout.classList.remove("d-none");
    } else {
      localStorage.removeItem(SESSION_KEY);
      userBadge.classList.add("d-none");
      btnLogout.classList.add("d-none");
    }
    updateNavAccess();
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const u = JSON.parse(raw);
      if (!u || !u.role) return null;
      return u;
    } catch {
      return null;
    }
  }

  function canAccess(route, role) {
    if (route === "auth") return true;
    if (!role) return false;
    if (role === "DISPATCHER") return true;
    if (role === "POLICE") return route === "incidents" || route === "notifications";
    if (role === "HIGHWAY") return route === "incidents" || route === "notifications";
    if (role === "HOSPITAL") return route === "incidents" || route === "notifications";
    if (role === "AMBULANCE") return route === "ambulance" || route === "incidents" || route === "notifications";
    return false;
  }

  function updateNavAccess() {
    navLinks.forEach((a) => {
      const route = a.dataset.route;
      const allowed = canAccess(route, currentUser?.role ?? null);
      a.classList.toggle("disabled", !allowed);
      a.setAttribute("aria-disabled", allowed ? "false" : "true");
      a.setAttribute("tabindex", allowed ? "0" : "-1");
    });
    const authLink = document.getElementById("navAuth");
    if (authLink) {
      authLink.textContent = currentUser ? "Account" : "Sign in";
    }
  }

  let currentRoute = "report";
  function showRoute(route) {
    currentRoute = route;
    navLinks.forEach((a) => a.classList.toggle("active", a.dataset.route === route));
    document.querySelectorAll("[data-view]").forEach((el) => {
      el.classList.toggle("d-none", el.getAttribute("data-view") !== route);
    });
    const m = viewMeta[route] ?? viewMeta.report;
    viewTitle.textContent = m.title;
    viewSubtitle.textContent = m.subtitle;

    // visibility cues
    markers.report.setOpacity(route === "report" || route === "incidents" ? 1 : 0.2);
    markers.ambulance.setOpacity(route === "ambulance" ? 1 : 0.2);
  }

  navLinks.forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const route = a.dataset.route;
      if (!canAccess(route, currentUser?.role ?? null)) {
        showRoute("auth");
        return;
      }
      showRoute(route);
      refreshAllForRoute();
    });
  });

  // ---------- SOS Logic ----------
  async function findNearestAgency({ type, lat, lng }) {
    const agencies = await TMS_DB.getAll(TMS_DB.STORES.agencies);
    const candidates = agencies
      .filter((x) => x.type === type)
      .map((x) => ({
        ...x,
        distanceKm: haversineKm(lat, lng, x.lat, x.lng),
      }))
      .filter((x) => x.distanceKm <= (x.coverageRadiusKm ?? 0));

    candidates.sort((a, b) => a.distanceKm - b.distanceKm);
    return candidates[0] ?? null;
  }

  function incidentMessage(incident) {
    const parts = [
      `SOS: Accident reported.`,
      `Severity: ${incident.severity}.`,
      `Location: ${incident.lat.toFixed(6)}, ${incident.lng.toFixed(6)}.`,
    ];
    if (typeof incident.injuredCount === "number") parts.push(`Injured: ${incident.injuredCount}.`);
    if (incident.description) parts.push(`Note: ${incident.description}`);
    return parts.join(" ");
  }

  async function createNotification({ channel, toType, toName, toContact, message, incidentId }) {
    await TMS_DB.add(TMS_DB.STORES.notifications, {
      channel: channel ?? "LOCAL",
      toType,
      toName,
      toPhone: toContact?.phone ?? null,
      toEmail: toContact?.email ?? null,
      message,
      incidentId: incidentId ?? null,
      createdAt: TMS_DB.nowIso(),
    });
  }

  async function sendSosForIncident(incident) {
    const msg = incidentMessage(incident);

    const police = await findNearestAgency({ type: "POLICE", lat: incident.lat, lng: incident.lng });
    const highway = await findNearestAgency({ type: "HIGHWAY", lat: incident.lat, lng: incident.lng });

    if (police) {
      await createNotification({
        toType: "POLICE",
        toName: police.name,
        toContact: { phone: police.phone, email: police.email },
        message: msg,
        incidentId: incident.id,
      });
    } else {
      await createNotification({
        toType: "POLICE",
        toName: "No police in coverage",
        toContact: null,
        message: `${msg} (Warning: no Police agency matched by coverage radius.)`,
        incidentId: incident.id,
      });
    }

    if (highway) {
      await createNotification({
        toType: "HIGHWAY",
        toName: highway.name,
        toContact: { phone: highway.phone, email: highway.email },
        message: msg,
        incidentId: incident.id,
      });
    } else {
      await createNotification({
        toType: "HIGHWAY",
        toName: "No highway team in coverage",
        toContact: null,
        message: `${msg} (Warning: no Highway agency matched by coverage radius.)`,
        incidentId: incident.id,
      });
    }

    if (sevRank(incident.severity) >= sevRank("HIGH")) {
      const hospital = await findNearestAgency({ type: "HOSPITAL", lat: incident.lat, lng: incident.lng });
      if (hospital) {
        await createNotification({
          toType: "HOSPITAL",
          toName: hospital.name,
          toContact: { phone: hospital.phone, email: hospital.email },
          message: `${msg} Escalation: prepare Emergency Ward.`,
          incidentId: incident.id,
        });
      } else {
        await createNotification({
          toType: "HOSPITAL",
          toName: "No hospital in coverage",
          toContact: null,
          message: `${msg} Escalation needed (Warning: no Hospital agency matched by coverage radius.)`,
          incidentId: incident.id,
        });
      }
    }
  }

  // ---------- Report: create incident ----------
  formReport.addEventListener("submit", async (e) => {
    e.preventDefault();
    const lat = toNum(reportLat.value);
    const lng = toNum(reportLng.value);
    const sev = reportSeverity.value;
    if (lat == null || lng == null) return;

    const injured = reportInjured.value ? toNum(reportInjured.value) : null;
    const desc = reportDesc.value?.trim() ?? "";

    const incident = {
      lat,
      lng,
      severity: sev,
      injuredCount: injured == null ? null : Math.max(0, Math.floor(injured)),
      description: desc,
      createdAt: TMS_DB.nowIso(),
    };

    const id = await TMS_DB.add(TMS_DB.STORES.incidents, incident);
    incident.id = id;

    await sendSosForIncident(incident);
    await refreshIncidents();
    await refreshNotifications();

    showRoute("incidents");
    refreshAllForRoute();
  });

  btnUseMyLocation.addEventListener("click", async () => {
    const loc = await safeGeolocate();
    if (!loc) return alert("Geolocation not available / permission denied.");
    setReportLocation(loc.lat, loc.lng, true);
  });

  // ---------- Incidents UI ----------
  function incidentItemHtml(i) {
    const when = new Date(i.createdAt).toLocaleString();
    const desc = i.description ? `<div class="meta mt-1">${escapeHtml(i.description)}</div>` : "";
    const injured =
      typeof i.injuredCount === "number" ? `<span class="badge text-bg-light border">Injured: ${i.injuredCount}</span>` : "";
    return `
      <div class="d-flex justify-content-between align-items-start gap-2">
        <div>
          <div class="d-flex gap-2 align-items-center flex-wrap">
            <strong>#${i.id}</strong>
            ${badgeForSeverity(i.severity)}
            ${injured}
          </div>
          <div class="meta">📍 ${fmtCoord(i.lat)}, ${fmtCoord(i.lng)} · ${escapeHtml(when)}</div>
          ${desc}
        </div>
        <button class="btn btn-outline-primary btn-sm" data-incident-select="${i.id}">Select</button>
      </div>
    `;
  }

  async function refreshIncidents() {
    const incidents = await TMS_DB.getAll(TMS_DB.STORES.incidents);
    incidents.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

    incidentList.innerHTML = incidents.length
      ? incidents
          .map(
            (i) =>
              `<div class="list-group-item list-group-item-action" data-incident-id="${i.id}">${incidentItemHtml(i)}</div>`
          )
          .join("")
      : `<div class="text-muted small">No incidents yet. Use "Report Accident".</div>`;

    incidentList.querySelectorAll("[data-incident-select]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-incident-select"));
        selectedIncidentId = id;
        btnCenterOnSelected.disabled = false;
        await redrawMapLayers();
        await refreshAmbulanceDestinations();
      });
    });
    await redrawMapLayers();
    await refreshAmbulanceDestinations();
  }

  btnRefreshIncidents.addEventListener("click", refreshIncidents);
  btnCenterOnSelected.addEventListener("click", async () => {
    if (!selectedIncidentId) return;
    const i = await TMS_DB.getById(TMS_DB.STORES.incidents, selectedIncidentId);
    if (!i) return;
    map.setView([i.lat, i.lng], Math.max(map.getZoom(), 15));
  });

  // ---------- Agencies UI ----------
  function agencyItemHtml(a) {
    const when = new Date(a.createdAt).toLocaleString();
    const contactParts = [];
    if (a.phone) contactParts.push(`📞 ${escapeHtml(a.phone)}`);
    if (a.email) contactParts.push(`✉️ ${escapeHtml(a.email)}`);
    const contact = contactParts.length ? `<div class="meta">${contactParts.join(" · ")}</div>` : "";
    return `
      <div class="d-flex justify-content-between align-items-start gap-2">
        <div>
          <div class="d-flex gap-2 align-items-center flex-wrap">
            <strong>${escapeHtml(a.name)}</strong>
            <span class="badge text-bg-secondary">${escapeHtml(a.type)}</span>
            <span class="badge text-bg-light border">Radius: ${a.coverageRadiusKm} km</span>
          </div>
          <div class="meta">📍 ${fmtCoord(a.lat)}, ${fmtCoord(a.lng)} · ${escapeHtml(when)}</div>
          ${contact}
        </div>
        <button class="btn btn-outline-danger btn-sm" data-agency-del="${a.id}">Delete</button>
      </div>
    `;
  }

  async function refreshAgencies() {
    const agencies = await TMS_DB.getAll(TMS_DB.STORES.agencies);
    agencies.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    agencyList.innerHTML = agencies.length
      ? agencies
          .map((a) => `<div class="list-group-item" data-agency-id="${a.id}">${agencyItemHtml(a)}</div>`)
          .join("")
      : `<div class="text-muted small">No agencies yet. Add Police / Highway / Hospital.</div>`;

    agencyList.querySelectorAll("[data-agency-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-agency-del"));
        if (!confirm("Delete this agency?")) return;
        await TMS_DB.del(TMS_DB.STORES.agencies, id);
        await refreshAgencies();
        await redrawMapLayers();
        await refreshAmbulanceDestinations();
      });
    });
    await redrawMapLayers();
    await refreshAmbulanceDestinations();
  }

  btnRefreshAgencies.addEventListener("click", refreshAgencies);

  formAgency.addEventListener("submit", async (e) => {
    e.preventDefault();
    const lat = toNum(agencyLat.value);
    const lng = toNum(agencyLng.value);
    const radius = toNum(agencyRadius.value);
    if (lat == null || lng == null || radius == null) return;

    const a = {
      type: agencyType.value,
      name: agencyName.value.trim(),
      lat,
      lng,
      coverageRadiusKm: Math.max(1, radius),
      phone: agencyPhone.value.trim() || null,
      email: agencyEmail.value.trim() || null,
      createdAt: TMS_DB.nowIso(),
    };
    await TMS_DB.add(TMS_DB.STORES.agencies, a);
    agencyName.value = "";
    agencyPhone.value = "";
    agencyEmail.value = "";
    await refreshAgencies();
  });

  btnAgencyUseMap.addEventListener("click", () => {
    const c = map.getCenter();
    agencyLat.value = String(c.lat);
    agencyLng.value = String(c.lng);
  });

  btnLoadDemoAgencies.addEventListener("click", async () => {
    const base = map.getCenter();
    const demo = [
      {
        type: "POLICE",
        name: "Demo Police Station",
        lat: base.lat + 0.02,
        lng: base.lng + 0.02,
        coverageRadiusKm: 25,
        phone: "+91-00000-00000",
        email: "police@example.com",
      },
      {
        type: "HIGHWAY",
        name: "Demo National Highway Team",
        lat: base.lat - 0.04,
        lng: base.lng + 0.01,
        coverageRadiusKm: 40,
        phone: "+91-11111-11111",
        email: "highway@example.com",
      },
      {
        type: "HOSPITAL",
        name: "Demo Hospital Emergency Ward",
        lat: base.lat + 0.03,
        lng: base.lng - 0.03,
        coverageRadiusKm: 30,
        phone: "+91-22222-22222",
        email: "er@example.com",
      },
    ];
    for (const d of demo) {
      await TMS_DB.add(TMS_DB.STORES.agencies, { ...d, createdAt: TMS_DB.nowIso() });
    }
    await refreshAgencies();
  });

  // ---------- Notifications UI ----------
  function notifItemHtml(n) {
    const when = new Date(n.createdAt).toLocaleString();
    const incident = n.incidentId ? `<span class="badge text-bg-light border">Incident #${n.incidentId}</span>` : "";
    const phone = n.toPhone ?? n.toContact ?? null;
    const email = n.toEmail ?? null;
    const contactParts = [];
    if (phone) contactParts.push(`📞 ${escapeHtml(phone)}`);
    if (email) contactParts.push(`✉️ ${escapeHtml(email)}`);
    const contact = contactParts.length ? `<div class="meta">To: ${contactParts.join(" · ")}</div>` : "";

    const phoneUri = phone ? String(phone).trim().replaceAll(" ", "") : null;
    const smsHref = phoneUri ? `sms:${phoneUri}?body=${encodeURIComponent(n.message)}` : null;
    const telHref = phoneUri ? `tel:${phoneUri}` : null;
    const waDigits = normalizePhoneForWhatsApp(phone);
    const waHref = waDigits ? `https://wa.me/${waDigits}?text=${encodeURIComponent(n.message)}` : null;
    const mailHref = email
      ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("SOS Alert")}&body=${encodeURIComponent(
          n.message
        )}`
      : null;

    const actions = `
      <div class="d-flex gap-2 flex-wrap mt-2">
        ${telHref ? `<a class="btn btn-outline-secondary btn-sm" href="${telHref}">Call</a>` : ""}
        ${smsHref ? `<a class="btn btn-outline-primary btn-sm" href="${smsHref}">SMS</a>` : ""}
        ${waHref ? `<a class="btn btn-outline-success btn-sm" href="${waHref}" target="_blank" rel="noreferrer">WhatsApp</a>` : ""}
        ${mailHref ? `<a class="btn btn-outline-dark btn-sm" href="${mailHref}">Email</a>` : ""}
        <button class="btn btn-outline-secondary btn-sm" type="button" data-copy-msg="${escapeHtml(n.message)}">Copy message</button>
      </div>
    `;
    return `
      <div class="d-flex justify-content-between align-items-start gap-2">
        <div>
          <div class="d-flex gap-2 align-items-center flex-wrap">
            <strong>${escapeHtml(n.toName)}</strong>
            <span class="badge text-bg-secondary">${escapeHtml(n.toType)}</span>
            <span class="badge text-bg-info">${escapeHtml(n.channel)}</span>
            ${incident}
          </div>
          <div class="meta">${escapeHtml(when)}</div>
          ${contact}
          <div class="mt-1">${escapeHtml(n.message)}</div>
          ${actions}
        </div>
      </div>
    `;
  }

  async function refreshNotifications() {
    const notifs = await TMS_DB.getAll(TMS_DB.STORES.notifications);
    notifs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    notificationList.innerHTML = notifs.length
      ? notifs.map((n) => `<div class="list-group-item">${notifItemHtml(n)}</div>`).join("")
      : `<div class="text-muted small">No notifications yet.</div>`;

    notificationList.querySelectorAll("[data-copy-msg]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const msg = btn.getAttribute("data-copy-msg") || "";
        try {
          await navigator.clipboard.writeText(msg);
          btn.textContent = "Copied";
          setTimeout(() => (btn.textContent = "Copy message"), 1200);
        } catch {
          alert("Copy failed. Your browser may block clipboard access.");
        }
      });
    });
  }

  btnRefreshNotifications.addEventListener("click", refreshNotifications);
  btnClearNotifications.addEventListener("click", async () => {
    if (!confirm("Clear all notifications?")) return;
    await TMS_DB.clear(TMS_DB.STORES.notifications);
    await refreshNotifications();
  });

  // ---------- Ambulance Mode ----------
  async function refreshAmbulanceDestinations() {
    const [incidents, agencies] = await Promise.all([
      TMS_DB.getAll(TMS_DB.STORES.incidents),
      TMS_DB.getAll(TMS_DB.STORES.agencies),
    ]);
    const hospitals = agencies.filter((a) => a.type === "HOSPITAL");

    const items = [];
    for (const i of incidents) {
      items.push({ kind: "INCIDENT", id: i.id, label: `Incident #${i.id} (${i.severity})`, lat: i.lat, lng: i.lng });
    }
    for (const h of hospitals) {
      items.push({ kind: "HOSPITAL", id: h.id, label: `Hospital: ${h.name}`, lat: h.lat, lng: h.lng });
    }

    items.sort((a, b) => a.label.localeCompare(b.label));

    ambuDestination.innerHTML = items.length
      ? items
          .map(
            (x) =>
              `<option value="${x.kind}:${x.id}" data-lat="${x.lat}" data-lng="${x.lng}">${escapeHtml(
                x.label
              )}</option>`
          )
          .join("")
      : `<option value="" disabled selected>No destinations yet (add incidents or hospitals)</option>`;
  }

  btnAmbuUseMyLocation.addEventListener("click", async () => {
    const loc = await safeGeolocate();
    if (!loc) return alert("Geolocation not available / permission denied.");
    setAmbulanceLocation(loc.lat, loc.lng, true);
  });

  btnAmbuCenter.addEventListener("click", () => {
    const lat = toNum(ambuLat.value);
    const lng = toNum(ambuLng.value);
    if (lat == null || lng == null) return;
    map.setView([lat, lng], Math.max(map.getZoom(), 14));
  });

  async function tryOsrmRoute(fromLat, fromLng, toLat, toLng) {
    // OSRM demo server: may rate-limit; fallback is straight line.
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&alternatives=false&steps=false`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) throw new Error("OSRM route failed");
    const json = await res.json();
    const r = json?.routes?.[0];
    if (!r) throw new Error("No route");
    return {
      distanceKm: r.distance / 1000,
      durationMin: r.duration / 60,
      geometry: r.geometry,
      via: "OSRM",
    };
  }

  function straightLineRoute(fromLat, fromLng, toLat, toLng) {
    return {
      distanceKm: haversineKm(fromLat, fromLng, toLat, toLng),
      durationMin: null,
      geometry: {
        type: "LineString",
        coordinates: [
          [fromLng, fromLat],
          [toLng, toLat],
        ],
      },
      via: "Direct",
    };
  }

  async function showRouteLine(fromLat, fromLng, toLat, toLng) {
    let r;
    try {
      r = await tryOsrmRoute(fromLat, fromLng, toLat, toLng);
    } catch {
      r = straightLineRoute(fromLat, fromLng, toLat, toLng);
    }
    routeLayer.clearLayers();
    routeLayer.addData({ type: "Feature", geometry: r.geometry, properties: {} });
    const bounds = routeLayer.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds.pad(0.2));
    const dur = r.durationMin != null ? `, ~${r.durationMin.toFixed(0)} min` : "";
    ambuRouteInfo.textContent = `Route (${r.via}): ${r.distanceKm.toFixed(2)} km${dur}`;
    return r;
  }

  formAmbulance.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fromLat = toNum(ambuLat.value);
    const fromLng = toNum(ambuLng.value);
    if (fromLat == null || fromLng == null) return;
    const opt = ambuDestination.selectedOptions?.[0];
    if (!opt) return;
    const toLat = toNum(opt.getAttribute("data-lat"));
    const toLng = toNum(opt.getAttribute("data-lng"));
    if (toLat == null || toLng == null) return;
    setAmbulanceLocation(fromLat, fromLng);
    await showRouteLine(fromLat, fromLng, toLat, toLng);
  });

  btnRequestClearance.addEventListener("click", async () => {
    const fromLat = toNum(ambuLat.value);
    const fromLng = toNum(ambuLng.value);
    if (fromLat == null || fromLng == null) return alert("Set ambulance location first.");
    const opt = ambuDestination.selectedOptions?.[0];
    const toLat = toNum(opt?.getAttribute("data-lat"));
    const toLng = toNum(opt?.getAttribute("data-lng"));
    const destLabel = opt?.textContent ?? "destination";

    const police = await findNearestAgency({ type: "POLICE", lat: fromLat, lng: fromLng });
    const msg = `SOS: Ambulance needs traffic clearance. Current: ${fromLat.toFixed(6)}, ${fromLng.toFixed(
      6
    )}. Heading to: ${destLabel}. Destination: ${toLat?.toFixed(6) ?? "—"}, ${toLng?.toFixed(6) ?? "—"}.`;

    await TMS_DB.add(TMS_DB.STORES.routeRequests, {
      fromLat,
      fromLng,
      toLat: toLat ?? null,
      toLng: toLng ?? null,
      destination: destLabel,
      createdAt: TMS_DB.nowIso(),
    });

    if (police) {
      await createNotification({
        toType: "POLICE",
        toName: police.name,
        toContact: { phone: police.phone, email: police.email },
        message: msg,
        incidentId: null,
      });
    } else {
      await createNotification({
        toType: "POLICE",
        toName: "No police in coverage",
        message: `${msg} (Warning: no Police agency matched by coverage radius.)`,
      });
    }
    await refreshNotifications();
    showRoute("notifications");
    refreshAllForRoute();
  });

  // ---------- Map layers ----------
  async function redrawMapLayers() {
    incidentLayerGroup.clearLayers();
    agencyLayerGroup.clearLayers();

    const [incidents, agencies] = await Promise.all([
      TMS_DB.getAll(TMS_DB.STORES.incidents),
      TMS_DB.getAll(TMS_DB.STORES.agencies),
    ]);

    for (const a of agencies) {
      const color = a.type === "POLICE" ? "#0d6efd" : a.type === "HIGHWAY" ? "#fd7e14" : "#dc3545";
      const marker = L.circleMarker([a.lat, a.lng], { radius: 7, color, weight: 3, fillOpacity: 0.4 });
      marker.bindPopup(
        `<strong>${escapeHtml(a.name)}</strong><br/>${escapeHtml(a.type)}<br/>Radius: ${a.coverageRadiusKm} km<br/>${
          a.phone ? `Phone: ${escapeHtml(a.phone)}<br/>` : ""
        }${a.email ? `Email: ${escapeHtml(a.email)}` : ""}`
      );
      marker.addTo(agencyLayerGroup);
      L.circle([a.lat, a.lng], { radius: (a.coverageRadiusKm ?? 0) * 1000, color, weight: 1, fillOpacity: 0.04 }).addTo(
        agencyLayerGroup
      );
    }

    for (const i of incidents) {
      const color =
        i.severity === "CRITICAL"
          ? "#dc3545"
          : i.severity === "HIGH"
          ? "#fd7e14"
          : i.severity === "MEDIUM"
          ? "#0dcaf0"
          : "#6c757d";
      const marker = L.circleMarker([i.lat, i.lng], { radius: i.id === selectedIncidentId ? 10 : 7, color, weight: 3 });
      marker.bindPopup(
        `<strong>Incident #${i.id}</strong><br/>${escapeHtml(i.severity)}<br/>${fmtCoord(i.lat)}, ${fmtCoord(i.lng)}`
      );
      marker.on("click", () => {
        selectedIncidentId = i.id;
        btnCenterOnSelected.disabled = false;
        refreshAmbulanceDestinations();
      });
      marker.addTo(incidentLayerGroup);
    }
  }

  // ---------- App init ----------
  async function refreshAllForRoute() {
    if (currentRoute === "auth") return;
    if (currentRoute === "report") return;
    if (currentRoute === "incidents") return await refreshIncidents();
    if (currentRoute === "agencies") return await refreshAgencies();
    if (currentRoute === "notifications") return await refreshNotifications();
    if (currentRoute === "ambulance") {
      await refreshAmbulanceDestinations();
      return;
    }
  }

  // ---------- Auth handlers ----------
  btnLogout.addEventListener("click", () => {
    setUser(null);
    showRoute("auth");
  });

  async function signUp({ displayName, role, username, password }) {
    const uKey = normalizeUsername(username);
    if (!uKey) throw new Error("Username is required");
    if (!password || password.length < 4) throw new Error("Password must be at least 4 characters");
    const existing = await TMS_DB.getByIndex(TMS_DB.STORES.users, "username", uKey);
    if (existing) throw new Error("Username already exists");

    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const iterations = 120_000;
    const hash = await pbkdf2Hash(password, salt.buffer, iterations);

    const user = {
      username: uKey,
      displayName: String(displayName ?? "").trim(),
      role,
      saltB64: bufToB64(salt.buffer),
      hashB64: bufToB64(hash),
      iterations,
      createdAt: TMS_DB.nowIso(),
    };
    const id = await TMS_DB.add(TMS_DB.STORES.users, user);
    return { id, username: user.username, displayName: user.displayName, role: user.role };
  }

  async function signIn({ username, password }) {
    const uKey = normalizeUsername(username);
    const user = await TMS_DB.getByIndex(TMS_DB.STORES.users, "username", uKey);
    if (!user) throw new Error("Invalid username or password");
    const saltBuf = b64ToBuf(user.saltB64);
    const iterations = user.iterations ?? 120_000;
    const hash = await pbkdf2Hash(password, saltBuf, iterations);
    const hashB64 = bufToB64(hash);
    if (hashB64 !== user.hashB64) throw new Error("Invalid username or password");
    return { id: user.id, username: user.username, displayName: user.displayName, role: user.role };
  }

  formSignUp.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const u = await signUp({
        displayName: signUpName.value,
        role: signUpRole.value,
        username: signUpUsername.value,
        password: signUpPassword.value,
      });
      setUser(u);
      showRoute(canAccess("report", u.role) ? "report" : "incidents");
    } catch (err) {
      alert(err?.message ?? "Sign up failed");
    }
  });

  formSignIn.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const u = await signIn({ username: signInUsername.value, password: signInPassword.value });
      setUser(u);
      showRoute(canAccess("report", u.role) ? "report" : "incidents");
    } catch (err) {
      alert(err?.message ?? "Sign in failed");
    }
  });

  btnResetAll.addEventListener("click", async () => {
    if (!confirm("This will delete ALL local data (agencies/incidents/notifications). Continue?")) return;
    await TMS_DB.resetAll();
    selectedIncidentId = null;
    btnCenterOnSelected.disabled = true;
    routeLayer.clearLayers();
    ambuRouteInfo.textContent = "Route: —";
    setUser(null);
    await Promise.all([refreshAgencies(), refreshIncidents(), refreshNotifications(), refreshAmbulanceDestinations()]);
    await redrawMapLayers();
    showRoute("auth");
  });

  async function init() {
    try {
      await TMS_DB.openDb();
      statusDb.textContent = `DB: ready (${TMS_DB.DB_NAME})`;
      statusDb.className = "badge text-bg-success";
    } catch (e) {
      statusDb.textContent = "DB: error";
      statusDb.className = "badge text-bg-danger";
      console.error(e);
    }

    setUser(loadSession());

    const loc = await safeGeolocate();
    if (loc) {
      map.setView([loc.lat, loc.lng], 13);
      setReportLocation(loc.lat, loc.lng);
      setAmbulanceLocation(loc.lat, loc.lng);
    } else {
      setReportLocation(defaultCenter.lat, defaultCenter.lng);
      setAmbulanceLocation(defaultCenter.lat, defaultCenter.lng);
    }

    await Promise.all([refreshAgencies(), refreshIncidents(), refreshNotifications(), refreshAmbulanceDestinations()]);
    await redrawMapLayers();
    if (currentUser) {
      showRoute(canAccess("report", currentUser.role) ? "report" : "incidents");
    } else {
      showRoute("auth");
    }
  }

  init();
})();

