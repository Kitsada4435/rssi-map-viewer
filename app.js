// RSSI Map Visualizer - OpenStreetMap & Leaflet Engine

// Global State
let allTelemetryData = [];
let filteredData = [];
let map = null;
let markerLayer = null;
let routeLayer = null;
let heatLayer = null;

// CMU Suan Sak AP & Road Trip Planner State
let suanSakAps = [];
let boundaryLayer = null;
let presetRouteLayer = null;
let apPinLayer = null;
let apHeatLayer = null;
let plannerLayer = null;
let collectedTripsLayer = null;
let collectedTrips = [];
let plannedWaypoints = [];
const ROUTE_COLORS = { R1: '#38bdf8', R2: '#22c55e', R3: '#a855f7', R4_unseen: '#ef4444', Unknown: '#94a3b8' };
const MODE_COLORS = { walk: '#22c55e', moto: '#f97316' };
const SUAN_SAK_CENTER = [18.800937, 98.952613];
const SUAN_SAK_BOUNDS = [[18.7900, 98.9435], [18.8085, 98.9615]];

const PRESET_ROUTES = [
  {
    id: 'R1',
    name: 'R1 (Train/CV): OOP ↔ SCI ↔ REG ↔ HM ↔ SOC ↔ LAW',
    color: '#38bdf8',
    points: [
      [18.80412, 98.95516, 'OOP สำนักงานฯ'],
      [18.80230, 98.95416, 'SCI วิทยาศาสตร์'],
      [18.80137, 98.95263, 'REG สำนักทะเบียน'],
      [18.80390, 98.95097, 'HM มนุษยศาสตร์'],
      [18.80272, 98.94984, 'SOC สังคมศาสตร์'],
      [18.80475, 98.94804, 'LAW นิติศาสตร์']
    ]
  },
  {
    id: 'R2',
    name: 'R2 (Train/CV): หอ L1/L8 ↔ L2/L3 ↔ หอชาย G5/G6 ↔ ENG ↔ ARC ↔ CAMT',
    color: '#22c55e',
    points: [
      [18.79850, 98.95553, 'L1/L8/L13 หอหญิง'],
      [18.79995, 98.95340, 'L2/L3'],
      [18.79756, 98.95190, 'G5/G6 หอชาย'],
      [18.79561, 98.95186, 'ENG วิศวกรรมศาสตร์'],
      [18.79830, 98.95108, 'G1'],
      [18.79821, 98.94895, 'ARC สถาปัตย์'],
      [18.80021, 98.95064, 'CAMT']
    ]
  },
  {
    id: 'R3',
    name: 'R3 (Train/CV): หอ 40 ปี L10 ↔ AGRI ↔ FIN ↔ BA ↔ EDU',
    color: '#a855f7',
    points: [
      [18.79922, 98.95873, 'L10 หอ 40 ปี'],
      [18.79343, 98.96030, 'AGRI เกษตรศาสตร์'],
      [18.79306, 98.95812, 'FIN วิจิตรศิลป์'],
      [18.79397, 98.95690, 'BA บริหารธุรกิจ'],
      [18.79436, 98.95518, 'EDU ศึกษาศาสตร์']
    ]
  },
  {
    id: 'R4_unseen',
    name: 'R4_unseen (Test Only): ARC ↔ MASS ↔ ECON ↔ LAW',
    color: '#ef4444',
    dashArray: '8, 6',
    points: [
      [18.79821, 98.94895, 'ARC สถาปัตย์'],
      [18.80144, 98.94785, 'MASS สื่อสารมวลชน'],
      [18.80167, 98.94992, 'ECON เศรษฐศาสตร์'],
      [18.80475, 98.94804, 'LAW นิติศาสตร์']
    ]
  }
];

// Color thresholds for RSSI (dBm)
function getRssiColor(rssi) {
  if (rssi >= -60) return '#22c55e'; // Green
  if (rssi >= -70) return '#3b82f6'; // Blue
  if (rssi >= -80) return '#eab308'; // Yellow
  return '#ef4444';                 // Red
}

function normalizeRssiHeat(rssi) {
  // Normalize RSSI (-100 to -40) -> (0.1 to 1.0)
  const clamped = Math.max(-100, Math.min(-40, rssi));
  return (clamped + 100) / 60;
}

// 1. Initialize Map (Centered on Chiang Mai University — Suan Sak Campus)
function initMap() {
  map = L.map('map', {
    zoomControl: true,
    preferCanvas: true
  }).setView(SUAN_SAK_CENTER, 16);

  // OpenStreetMap Standard Tiles
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  boundaryLayer = L.layerGroup().addTo(map);
  presetRouteLayer = L.layerGroup().addTo(map);
  apPinLayer = L.layerGroup().addTo(map);
  collectedTripsLayer = L.layerGroup().addTo(map);
  plannerLayer = L.layerGroup().addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup().addTo(map);

  map.on('click', (e) => {
    const plannerOn = document.getElementById('toggle-planner')?.checked;
    if (!plannerOn) return;
    plannedWaypoints.push([e.latlng.lat, e.latlng.lng]);
    renderPlannedRoute();
  });
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = x => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function loadSuanSakAPs() {
  const payload = window.SUANSAK_AP_DATA;
  const statsEl = document.getElementById('ap-layer-stats');
  if (!payload || !Array.isArray(payload.aps)) {
    if (statsEl) statsEl.textContent = 'ไม่พบ suansak_aps_data.js (รัน fetch_jumbomap_aps.py)';
    return;
  }
  suanSakAps = payload.aps;
  renderBoundary();
  renderPresetRoutes();
  renderApLayers();
}

function renderPresetRoutes() {
  presetRouteLayer.clearLayers();
  if (!document.getElementById('toggle-preset-routes')?.checked) return;

  const profile = document.getElementById('filter-route-profile')?.value || 'moto';
  const osmRoutes = window.CMU_PRESET_ROUTES;

  if (Array.isArray(osmRoutes) && osmRoutes.length) {
    osmRoutes.forEach(rt => {
      const seg = rt[profile] || rt.moto;
      const line = L.polyline(seg.coords, {
        color: rt.color,
        weight: 5,
        opacity: 0.92,
        dashArray: rt.dashArray || null
      });
      const modeLbl = profile === 'walk' ? '🚶 เดินเท้า' : '🏍️ รถจักรยานยนต์';
      line.bindTooltip(
        `<b>${rt.name}</b><br>${modeLbl}: <b>${seg.distance_km.toFixed(2)} กม.</b> (~${seg.est_min} นาที)<br>AP รัศมี 40m ตลอดเส้น: <b>${seg.nearby_aps_40m.toLocaleString()} จุด</b><br>บทบาท: ${rt.role}`,
        { sticky: true }
      );
      presetRouteLayer.addLayer(line);

      rt.waypoints.forEach((wp, idx) => {
        const m = L.circleMarker([wp.lat, wp.lng], {
          radius: idx === 0 || idx === rt.waypoints.length - 1 ? 7 : 4.5,
          fillColor: rt.color,
          color: '#ffffff',
          weight: 2,
          fillOpacity: 1
        });
        m.bindTooltip(`<b>${rt.id} จุดที่ ${idx + 1}</b> — ${wp.label}`, { direction: 'top' });
        presetRouteLayer.addLayer(m);
      });
    });
    return;
  }

  // Fallback to straight lines if preset_routes_data.js not loaded
  PRESET_ROUTES.forEach(rt => {
    const latlngs = rt.points.map(p => [p[0], p[1]]);
    const line = L.polyline(latlngs, {
      color: rt.color,
      weight: 4.5,
      opacity: 0.9,
      dashArray: rt.dashArray || null
    });
    line.bindTooltip(`<b>${rt.name}</b>`, { sticky: true });
    presetRouteLayer.addLayer(line);
  });
}

function renderBoundary() {
  boundaryLayer.clearLayers();
  if (!document.getElementById('toggle-boundary')?.checked) return;
  const rect = L.rectangle(SUAN_SAK_BOUNDS, {
    color: '#f59e0b',
    weight: 2.5,
    dashArray: '8, 6',
    fillColor: '#f59e0b',
    fillOpacity: 0.04
  });
  rect.bindTooltip('ขอบเขตพื้นที่ศึกษา: มช. เขตสวนสัก', { sticky: true });
  boundaryLayer.addLayer(rect);
}

function getFilteredAPs() {
  const src = document.getElementById('filter-ap-source')?.value || 'ALL';
  return suanSakAps.filter(ap => {
    if (src !== 'ALL' && ap.source !== src) return false;
    return true;
  });
}

function renderApLayers() {
  apPinLayer.clearLayers();
  if (apHeatLayer) {
    map.removeLayer(apHeatLayer);
    apHeatLayer = null;
  }

  const aps = getFilteredAPs();
  const upCount = aps.filter(a => a.status === 'up').length;
  const statsEl = document.getElementById('ap-layer-stats');
  if (statsEl) {
    statsEl.textContent = `Suan Sak APs: ${aps.length.toLocaleString()} (UP: ${upCount.toLocaleString()})`;
  }

  if (document.getElementById('toggle-ap-heat')?.checked && window.L.heatLayer && aps.length) {
    const pts = aps.map(a => [a.lat, a.lng, a.status === 'up' ? 0.6 : 0.2]);
    apHeatLayer = L.heatLayer(pts, {
      radius: 16,
      blur: 14,
      maxZoom: 18,
      gradient: { 0.2: '#0ea5e9', 0.5: '#22c55e', 0.8: '#eab308', 1.0: '#ef4444' }
    }).addTo(map);
  }

  if (document.getElementById('toggle-ap-pins')?.checked) {
    const canvasRenderer = L.canvas({ padding: 0.5 });
    aps.forEach(ap => {
      const color = ap.status !== 'up' ? '#64748b' : (ap.source === 'dorm' ? '#a855f7' : '#06b6d4');
      const m = L.circleMarker([ap.lat, ap.lng], {
        renderer: canvasRenderer,
        radius: 3.5,
        fillColor: color,
        color: '#0f172a',
        weight: 0.6,
        fillOpacity: 0.85
      });
      m.bindTooltip(
        `<b>${ap.ap_name}</b><br>MAC: ${ap.ap_mac}<br>Building: ${ap.building_code} (${ap.source})<br>Status: ${ap.status}`,
        { direction: 'top' }
      );
      apPinLayer.addLayer(m);
    });
  }
}

function countAPsNearRoute(waypoints, radiusMeters = 40) {
  if (waypoints.length < 2 || suanSakAps.length === 0) return 0;
  // Sample points every ~25m along route segments
  const samplePts = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [a1, o1] = waypoints[i];
    const [a2, o2] = waypoints[i + 1];
    const segLen = haversineMeters(a1, o1, a2, o2);
    const steps = Math.max(1, Math.ceil(segLen / 25));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      samplePts.push([a1 + (a2 - a1) * t, o1 + (o2 - o1) * t]);
    }
  }
  const aps = getFilteredAPs().filter(a => a.status === 'up');
  let matched = 0;
  const degPad = 0.0005; // ~55m fast prefilter
  for (const ap of aps) {
    for (const [lat, lng] of samplePts) {
      if (Math.abs(ap.lat - lat) > degPad || Math.abs(ap.lng - lng) > degPad) continue;
      if (haversineMeters(ap.lat, ap.lng, lat, lng) <= radiusMeters) {
        matched++;
        break;
      }
    }
  }
  return matched;
}

function renderPlannedRoute() {
  plannerLayer.clearLayers();
  let totalMeters = 0;
  for (let i = 0; i < plannedWaypoints.length; i++) {
    const [lat, lng] = plannedWaypoints[i];
    if (i > 0) {
      totalMeters += haversineMeters(plannedWaypoints[i - 1][0], plannedWaypoints[i - 1][1], lat, lng);
    }
    const dot = L.circleMarker([lat, lng], {
      radius: i === 0 ? 7 : 5,
      fillColor: i === 0 ? '#22c55e' : '#f97316',
      color: '#ffffff',
      weight: 2,
      fillOpacity: 1
    });
    dot.bindTooltip(`จุดที่ ${i + 1} (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
    plannerLayer.addLayer(dot);
  }
  if (plannedWaypoints.length >= 2) {
    L.polyline(plannedWaypoints, { color: '#f97316', weight: 4, opacity: 0.9 }).addTo(plannerLayer);
  }

  const km = totalMeters / 1000;
  const walkMin = Math.round((km / 4.5) * 60);
  const motoMin = Math.max(km > 0 ? 1 : 0, Math.round((km / 25.0) * 60));
  const nearAps = countAPsNearRoute(plannedWaypoints, 40);
  const el = document.getElementById('planner-stats');
  if (el) {
    el.innerHTML = `ระยะทาง: ${km.toFixed(2)} กม. | เดิน: ~${walkMin} น. | มอไซค์: ~${motoMin} น.<br>AP รัศมี 40m ตลอดเส้น: ${nearAps.toLocaleString()} จุด`;
  }
}

function exportPlannedRoute() {
  if (plannedWaypoints.length < 2) {
    alert('คลิกวางจุดบนแผนที่อย่างน้อย 2 จุดก่อน Export ครับ');
    return;
  }
  let totalMeters = 0;
  for (let i = 1; i < plannedWaypoints.length; i++) {
    totalMeters += haversineMeters(
      plannedWaypoints[i - 1][0], plannedWaypoints[i - 1][1],
      plannedWaypoints[i][0], plannedWaypoints[i][1]
    );
  }
  const payload = {
    name: `CMU_SuanSak_Route_${new Date().toISOString().slice(0, 10)}`,
    campus: 'CMU Suan Sak',
    distance_km: Number((totalMeters / 1000).toFixed(3)),
    nearby_ap_count_40m: countAPsNearRoute(plannedWaypoints, 40),
    waypoints: plannedWaypoints.map(([lat, lng], idx) => ({ idx: idx + 1, lat, lng }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${payload.name}.json`;
  a.click();
}

// 2. Process & Ingest Raw Points
function ingestPoints(records, append = false) {
  if (!Array.isArray(records)) {
    if (typeof records === 'object' && records !== null) {
      if (Array.isArray(records.logs)) records = records.logs;
      else if (Array.isArray(records.data)) records = records.data;
      else records = [records];
    } else {
      records = [];
    }
  }

  const validPoints = [];

  records.forEach((r, idx) => {
    const lat = parseFloat(r.lat ?? r.latitude);
    const lon = parseFloat(r.lon ?? r.lng ?? r.longitude);
    const rawRssi = r.rssi ?? r.rssi_raw;
    const rssi = rawRssi !== undefined && rawRssi !== '' ? parseFloat(rawRssi) : -99;

    if (!isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0) {
      validPoints.push({
        id: r.id || `pt_${idx}_${Date.now()}`,
        lat: lat,
        lon: lon,
        rssi: Math.round(rssi),
        ssid: r.ssid || 'Unknown SSID',
        bssid: r.bssid || '-',
        trip_id: r.trip_id || r.tripId || 'DEFAULT_TRIP',
        participant_id: r.participant_id || r.participantId || r.userId || 'anonymous',
        platform: r.platform || '-',
        speed: parseFloat(r.speed || 0),
        accuracy: parseFloat(r.accuracy || 0),
        mode: r.user_label_mode || r.mode || '-',
        timestamp: r.timestamp || r.time || new Date().toISOString()
      });
    }
  });

  if (validPoints.length === 0) {
    alert('ไม่พบข้อมูลพิกัด (lat/lon) ที่ถูกต้องในไฟล์หรือข้อมูลที่เลือก');
    return;
  }

  allTelemetryData = append ? allTelemetryData.concat(validPoints) : validPoints;
  updateFilterDropdowns();
  applyFiltersAndRender();
  fitBounds();
}

// 2B. Collected Field Trips Overlay (Preloaded from collected_trips_data.js)
function loadCollectedTrips() {
  const payload = window.COLLECTED_TRIPS_DATA;
  const statsEl = document.getElementById('collected-stats');
  if (!payload || !Array.isArray(payload.trips)) {
    if (statsEl) statsEl.textContent = 'ยังไม่มี collected_trips_data.js (รัน export_trips_for_map.py)';
    return;
  }
  collectedTrips = payload.trips;

  const tripSel = document.getElementById('collected-filter-trip');
  if (tripSel) {
    tripSel.innerHTML = '<option value="ALL">-- แสดงทุกทริปที่กรอง --</option>';
    collectedTrips.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.trip_id;
      const numLbl = t.num < 999 ? `#${String(t.num).padStart(2, '0')}` : '#--';
      opt.textContent = `${numLbl} ${t.note} [${t.group}: ${t.pattern}] (${t.dur_min}น.)`;
      tripSel.appendChild(opt);
    });
  }

  const rtCounts = { R1: 0, R2: 0, R3: 0, R4_unseen: 0 };
  collectedTrips.forEach(t => { if (rtCounts[t.route] !== undefined) rtCounts[t.route]++; });
  if (statsEl) {
    statsEl.innerHTML =
      `เก็บแล้ว <b>${payload.total_trips}/${payload.target_trips} ทริป</b> (${payload.total_points.toLocaleString()} จุด)<br>` +
      `R1:${rtCounts.R1} | R2:${rtCounts.R2} | R3:${rtCounts.R3} | R4:${rtCounts.R4_unseen}`;
  }

  renderCollectedTrips();
}

function getFilteredCollectedTrips() {
  const rtFilter = document.getElementById('collected-filter-route')?.value || 'ALL';
  const tripFilter = document.getElementById('collected-filter-trip')?.value || 'ALL';
  return collectedTrips.filter(t => {
    if (rtFilter !== 'ALL' && t.route !== rtFilter) return false;
    if (tripFilter !== 'ALL' && t.trip_id !== tripFilter) return false;
    return true;
  });
}

function renderCollectedTrips() {
  if (!collectedTripsLayer) return;
  collectedTripsLayer.clearLayers();
  if (!document.getElementById('toggle-collected-trips')?.checked) return;

  const colorBy = document.getElementById('collected-color-by')?.value || 'mode';
  const modeFilter = document.getElementById('collected-filter-mode')?.value || 'ALL';
  const singleSelected = (document.getElementById('collected-filter-trip')?.value || 'ALL') !== 'ALL';
  const trips = getFilteredCollectedTrips();

  trips.forEach(t => {
    const numLbl = t.num < 999 ? `#${String(t.num).padStart(2, '0')}` : '#--';
    t.segments.forEach(seg => {
      if (modeFilter !== 'ALL' && seg.m !== modeFilter) return;
      if (!seg.c || seg.c.length < 2) return;

      const color = colorBy === 'route' ? (ROUTE_COLORS[t.route] || '#38bdf8') : (MODE_COLORS[seg.m] || '#38bdf8');
      const line = L.polyline(seg.c, {
        color,
        weight: singleSelected ? 6 : 3.8,
        opacity: singleSelected ? 0.95 : 0.72,
      });
      const modeTh = seg.m === 'walk' ? '🚶 เดินเท้า (walk)' : '🏍️ มอเตอร์ไซค์ (moto)';
      line.bindTooltip(
        `<b>${numLbl} ${t.note}</b><br>` +
        `โหมดช่วงนี้: <b>${modeTh}</b><br>` +
        `โซน: ${t.route} | กลุ่ม: ${t.group} (${t.pattern})<br>` +
        `วันที่: ${t.date} | ${t.dur_min} นาที (${t.n_rows} จุด)`,
        { sticky: true }
      );
      line.on('click', () => {
        const tripSel = document.getElementById('collected-filter-trip');
        if (tripSel && tripSel.value !== t.trip_id) {
          tripSel.value = t.trip_id;
          renderCollectedTrips();
          fitCollectedBounds();
        }
      });
      collectedTripsLayer.addLayer(line);
    });

    if (singleSelected && t.pts.length >= 2) {
      const start = t.pts[0];
      const end = t.pts[t.pts.length - 1];
      L.circleMarker([start[0], start[1]], {
        radius: 7, fillColor: '#22c55e', color: '#fff', weight: 2.5, fillOpacity: 1
      }).bindTooltip(`🟢 จุดเริ่ม: ${numLbl} ${t.note}`).addTo(collectedTripsLayer);
      L.circleMarker([end[0], end[1]], {
        radius: 7, fillColor: '#ef4444', color: '#fff', weight: 2.5, fillOpacity: 1
      }).bindTooltip(`🔴 จุดจบ: ${numLbl} ${t.note}`).addTo(collectedTripsLayer);
    }
  });
}

function fitCollectedBounds() {
  const modeFilter = document.getElementById('collected-filter-mode')?.value || 'ALL';
  const coords = [];
  getFilteredCollectedTrips().forEach(t => {
    t.segments.forEach(seg => {
      if (modeFilter !== 'ALL' && seg.m !== modeFilter) return;
      seg.c.forEach(c => coords.push(c));
    });
  });
  if (coords.length === 0) return;
  map.fitBounds(L.latLngBounds(coords), { padding: [45, 45], maxZoom: 18 });
}

function loadCollectedIntoRssiInspector() {
  const modeFilter = document.getElementById('collected-filter-mode')?.value || 'ALL';
  const records = [];
  getFilteredCollectedTrips().forEach(t => {
    t.pts.forEach((p, idx) => {
      const modeStr = p[3] === 0 ? 'walk' : 'moto';
      if (modeFilter !== 'ALL' && modeStr !== modeFilter) return;
      records.push({
        id: `${t.trip_id}_${idx}`,
        lat: p[0],
        lon: p[1],
        rssi: p[2],
        ssid: '@JumboPlus',
        bssid: '-',
        trip_id: `#${String(t.num).padStart(2, '0')} ${t.note} (${t.trip_id.slice(-4)})`,
        participant_id: '680631031',
        platform: 'ios',
        speed: p[4],
        mode: modeStr,
        timestamp: t.date
      });
    });
  });
  if (!records.length) {
    alert('ไม่พบจุดข้อมูลตามตัวกรองที่เลือก');
    return;
  }
  ingestPoints(records, false);
}

// 3. Update Dropdown Options
function updateFilterDropdowns() {
  const tripSelect = document.getElementById('filter-trip');
  const ssidSelect = document.getElementById('filter-ssid');
  const userSelect = document.getElementById('filter-user');

  const trips = [...new Set(allTelemetryData.map(d => d.trip_id))].filter(Boolean);
  const ssids = [...new Set(allTelemetryData.map(d => d.ssid))].filter(Boolean);
  const users = [...new Set(allTelemetryData.map(d => d.participant_id))].filter(Boolean);

  populateSelect(tripSelect, trips, '-- แสดงทุก Trip --');
  populateSelect(ssidSelect, ssids, '-- ทุก SSID --');
  populateSelect(userSelect, users, '-- ทุก User --');
}

function populateSelect(elem, items, defaultText) {
  const currentVal = elem.value;
  elem.innerHTML = `<option value="ALL">${defaultText}</option>`;
  items.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item;
    opt.textContent = item;
    elem.appendChild(opt);
  });
  if (items.includes(currentVal)) {
    elem.value = currentVal;
  }
}

// 4. Apply Filters & Render
function applyFiltersAndRender() {
  const tripFilter = document.getElementById('filter-trip').value;
  const ssidFilter = document.getElementById('filter-ssid').value;
  const userFilter = document.getElementById('filter-user').value;
  const minRssi = parseFloat(document.getElementById('filter-rssi-min').value);
  const showRoute = document.getElementById('toggle-route').checked;
  const showHeatmap = document.getElementById('toggle-heatmap').checked;

  filteredData = allTelemetryData.filter(d => {
    if (tripFilter !== 'ALL' && d.trip_id !== tripFilter) return false;
    if (ssidFilter !== 'ALL' && d.ssid !== ssidFilter) return false;
    if (userFilter !== 'ALL' && d.participant_id !== userFilter) return false;
    if (d.rssi < minRssi) return false;
    return true;
  });

  // Render on Map
  markerLayer.clearLayers();
  routeLayer.clearLayers();
  if (heatLayer) {
    map.removeLayer(heatLayer);
    heatLayer = null;
  }

  if (filteredData.length === 0) {
    updateSummaryStats();
    return;
  }

  // Draw Heatmap Mode
  if (showHeatmap && window.L.heatLayer) {
    const heatPoints = filteredData.map(d => [d.lat, d.lon, normalizeRssiHeat(d.rssi)]);
    heatLayer = L.heatLayer(heatPoints, {
      radius: 25,
      blur: 15,
      maxZoom: 18,
      gradient: {
        0.2: '#ef4444',
        0.5: '#eab308',
        0.8: '#3b82f6',
        1.0: '#22c55e'
      }
    }).addTo(map);
  }

  // Draw Circle Markers
  filteredData.forEach(pt => {
    const color = getRssiColor(pt.rssi);
    const marker = L.circleMarker([pt.lat, pt.lon], {
      radius: 6,
      fillColor: color,
      color: '#ffffff',
      weight: 1.5,
      opacity: 0.9,
      fillOpacity: 0.85
    });

    marker.on('click', () => showPointInspector(pt));
    marker.bindTooltip(`<b>${pt.ssid}</b><br>RSSI: ${pt.rssi} dBm`, { direction: 'top', offset: [0, -6] });
    markerLayer.addLayer(marker);
  });

  // Draw Polyline Route if enabled
  if (showRoute) {
    // Group by trip_id to draw separate lines
    const tripGroups = {};
    filteredData.forEach(pt => {
      if (!tripGroups[pt.trip_id]) tripGroups[pt.trip_id] = [];
      tripGroups[pt.trip_id].push([pt.lat, pt.lon]);
    });

    Object.keys(tripGroups).forEach(tripId => {
      const coords = tripGroups[tripId];
      if (coords.length > 1) {
        const polyline = L.polyline(coords, {
          color: '#38bdf8',
          weight: 3,
          opacity: 0.7,
          dashArray: '4, 6'
        });
        routeLayer.addLayer(polyline);
      }
    });
  }

  updateSummaryStats();
}

// 5. Update Metrics Display
function updateSummaryStats() {
  const pointsEl = document.getElementById('stat-points');
  const avgEl = document.getElementById('stat-avg-rssi');
  const bestEl = document.getElementById('stat-best-rssi');
  const worstEl = document.getElementById('stat-worst-rssi');

  pointsEl.textContent = filteredData.length.toLocaleString();

  if (filteredData.length === 0) {
    avgEl.textContent = '--';
    bestEl.textContent = '--';
    worstEl.textContent = '--';
    return;
  }

  const rssiValues = filteredData.map(d => d.rssi);
  const sum = rssiValues.reduce((a, b) => a + b, 0);
  const avg = Math.round(sum / rssiValues.length);
  const best = Math.max(...rssiValues);
  const worst = Math.min(...rssiValues);

  avgEl.textContent = `${avg} dBm`;
  bestEl.textContent = `${best} dBm`;
  worstEl.textContent = `${worst} dBm`;
}

// 6. Point Inspector Overlay
function showPointInspector(pt) {
  const inspector = document.getElementById('point-inspector');
  const content = document.getElementById('inspector-content');

  content.innerHTML = `
    <div class="inspect-row"><span class="inspect-lbl">SSID:</span><span class="inspect-val">${pt.ssid}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">RSSI:</span><span class="inspect-val" style="color: ${getRssiColor(pt.rssi)}">${pt.rssi} dBm</span></div>
    <div class="inspect-row"><span class="inspect-lbl">Trip ID:</span><span class="inspect-val">${pt.trip_id}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">User ID:</span><span class="inspect-val">${pt.participant_id}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">Mode:</span><span class="inspect-val">${pt.mode}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">ความเร็ว:</span><span class="inspect-val">${pt.speed.toFixed(1)} km/h</span></div>
    <div class="inspect-row"><span class="inspect-lbl">พิกัด GPS:</span><span class="inspect-val">${pt.lat.toFixed(6)}, ${pt.lon.toFixed(6)}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">เวลา:</span><span class="inspect-val">${pt.timestamp}</span></div>
  `;

  inspector.style.display = 'block';
}

// 7. Auto Zoom / Fit Bounds
function fitBounds() {
  if (filteredData.length === 0) return;
  const bounds = L.latLngBounds(filteredData.map(d => [d.lat, d.lon]));
  map.fitBounds(bounds, { padding: [50, 50], maxZoom: 18 });
}

// 8. CSV Parsing Helper
function parseCSV(text) {
  const lines = text.trim().split(/\r\n|\n/);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const results = [];

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    const values = rawLine.split(',').map(v => v.trim().replace(/^["']|["']$/g, ''));
    const entry = {};
    headers.forEach((h, idx) => {
      entry[h] = values[idx];
    });
    results.push(entry);
  }
  return results;
}

// 9. Load Demo Data if empty
function loadDemoTrip() {
  const baseLat = 13.7563;
  const baseLon = 100.5018;
  const demoPoints = [];
  const now = Date.now();

  for (let i = 0; i < 40; i++) {
    const progress = i / 40;
    const lat = baseLat + (i * 0.00035) + (Math.sin(i / 3) * 0.0001);
    const lon = baseLon + (i * 0.00045) + (Math.cos(i / 3) * 0.0001);
    const rssi = Math.round(-50 - (i * 0.8) + (Math.sin(i) * 8));

    demoPoints.push({
      trip_id: 'DEMO_TRIP_01',
      participant_id: 'DEMO_STUDENT',
      ssid: i < 20 ? 'Campus_WiFi_5G' : 'Eduroam',
      rssi: rssi,
      lat: lat,
      lon: lon,
      speed: 1.2 + Math.random() * 0.5,
      accuracy: 4.5,
      mode: 'walking',
      timestamp: new Date(now + i * 3000).toISOString()
    });
  }

  ingestPoints(demoPoints);
}

// 10. Event Listeners Setup
function setupEvents() {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');

  dropzone.addEventListener('click', () => fileInput.click());

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleFiles(e.target.files);
  });

  function handleFiles(files) {
    const fileArr = Array.from(files);
    if (!fileArr.length) return;
    Promise.all(
      fileArr.map(file => new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = (event) => {
          const content = event.target.result;
          if (file.name.toLowerCase().endsWith('.json')) {
            try {
              const data = JSON.parse(content);
              const arr = Array.isArray(data) ? data : (data.logs || data.data || [data]);
              resolve(arr);
            } catch (err) {
              alert(`ไม่สามารถอ่านไฟล์ JSON (${file.name}): ${err.message}`);
              resolve([]);
            }
          } else if (file.name.toLowerCase().endsWith('.csv')) {
            resolve(parseCSV(content));
          } else {
            resolve([]);
          }
        };
        reader.onerror = () => resolve([]);
        reader.readAsText(file);
      }))
    ).then(chunks => {
      const merged = chunks.flat();
      if (merged.length) ingestPoints(merged, false);
    });
  }

  // API Fetch
  document.getElementById('btn-fetch-api').addEventListener('click', async () => {
    const url = document.getElementById('api-url').value.trim();
    if (!url) return;
    try {
      const btn = document.getElementById('btn-fetch-api');
      btn.textContent = 'กำลังโหลด...';
      const res = await fetch(url);
      const data = await res.json();
      ingestPoints(data);
      btn.textContent = 'ดึงข้อมูล';
    } catch (err) {
      alert(`ดึงข้อมูลไม่สำเร็จ: ${err.message}\n(ตรวจสอบว่าเซิร์ฟเวอร์เปิดอยู่และรองรับ CORS)`);
      document.getElementById('btn-fetch-api').textContent = 'ดึงข้อมูล';
    }
  });

  // Filter Changes
  document.getElementById('filter-trip').addEventListener('change', applyFiltersAndRender);
  document.getElementById('filter-ssid').addEventListener('change', applyFiltersAndRender);
  document.getElementById('filter-user').addEventListener('change', applyFiltersAndRender);
  
  const rssiSlider = document.getElementById('filter-rssi-min');
  rssiSlider.addEventListener('input', (e) => {
    document.getElementById('rssi-min-val').textContent = `${e.target.value} dBm`;
    applyFiltersAndRender();
  });

  document.getElementById('toggle-route').addEventListener('change', applyFiltersAndRender);
  document.getElementById('toggle-heatmap').addEventListener('change', applyFiltersAndRender);

  // Map Tools
  document.getElementById('btn-fit-bounds').addEventListener('click', fitBounds);
  document.getElementById('btn-clear-map').addEventListener('click', () => {
    allTelemetryData = [];
    filteredData = [];
    markerLayer.clearLayers();
    routeLayer.clearLayers();
    if (heatLayer) map.removeLayer(heatLayer);
    updateFilterDropdowns();
    updateSummaryStats();
    document.getElementById('point-inspector').style.display = 'none';
  });

  document.getElementById('btn-close-inspector').addEventListener('click', () => {
    document.getElementById('point-inspector').style.display = 'none';
  });

  // CMU Suan Sak AP & Route Planner Events
  document.getElementById('filter-ap-source')?.addEventListener('change', () => {
    renderApLayers();
    if (plannedWaypoints.length >= 2) renderPlannedRoute();
  });
  document.getElementById('filter-route-profile')?.addEventListener('change', renderPresetRoutes);
  document.getElementById('toggle-preset-routes')?.addEventListener('change', renderPresetRoutes);
  document.getElementById('toggle-boundary')?.addEventListener('change', renderBoundary);
  document.getElementById('toggle-ap-heat')?.addEventListener('change', renderApLayers);
  document.getElementById('toggle-ap-pins')?.addEventListener('change', renderApLayers);
  document.getElementById('btn-route-undo')?.addEventListener('click', () => {
    plannedWaypoints.pop();
    renderPlannedRoute();
  });
  document.getElementById('btn-route-clear')?.addEventListener('click', () => {
    plannedWaypoints = [];
    renderPlannedRoute();
  });
  document.getElementById('btn-route-export')?.addEventListener('click', exportPlannedRoute);

  // Collected Field Trips Controls
  document.getElementById('toggle-collected-trips')?.addEventListener('change', renderCollectedTrips);
  document.getElementById('collected-color-by')?.addEventListener('change', renderCollectedTrips);
  document.getElementById('collected-filter-route')?.addEventListener('change', () => {
    const tripSel = document.getElementById('collected-filter-trip');
    if (tripSel) tripSel.value = 'ALL';
    renderCollectedTrips();
    fitCollectedBounds();
  });
  document.getElementById('collected-filter-mode')?.addEventListener('change', renderCollectedTrips);
  document.getElementById('collected-filter-trip')?.addEventListener('change', () => {
    renderCollectedTrips();
    fitCollectedBounds();
  });
  document.getElementById('btn-fit-collected')?.addEventListener('click', fitCollectedBounds);
  document.getElementById('btn-load-collected-rssi')?.addEventListener('click', loadCollectedIntoRssiInspector);
}

// Bootstrap
window.addEventListener('DOMContentLoaded', () => {
  initMap();
  setupEvents();
  loadSuanSakAPs();
  loadCollectedTrips();
});
