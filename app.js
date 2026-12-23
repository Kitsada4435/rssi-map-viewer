// RSSI Map Visualizer — Warm Paper (Notion Minimal) & Multi-File Per-File Toggle Engine (EN)

// Global State
let uploadedFiles = []; // [{ id, name, color, visible, points, pattern, note }]
let allTelemetryData = [];
let filteredData = [];
let map = null;
let tileLayer = null;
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
let plannedWaypoints = [];
const SUAN_SAK_CENTER = [18.800937, 98.952613];
const SUAN_SAK_BOUNDS = [[18.7900, 98.9435], [18.8085, 98.9615]];

const FILE_PALETTE = [
  '#0f766e', '#059669', '#0284c7', '#ea580c', '#7c3aed', '#e11d48',
  '#0d9488', '#ca8a04', '#2563eb', '#65a30d', '#db2777', '#4f46e5'
];

const PRESET_ROUTES = [
  {
    id: 'R1',
    name: 'R1 (Train/CV): OOP ↔ SCI ↔ REG ↔ HM ↔ SOC ↔ LAW',
    color: '#38bdf8',
    points: [
      [18.80412, 98.95516, 'OOP Office of the President'],
      [18.80230, 98.95416, 'SCI Science'],
      [18.80137, 98.95263, 'REG Registration Office'],
      [18.80390, 98.95097, 'HM Humanities'],
      [18.80272, 98.94984, 'SOC Social Sciences'],
      [18.80475, 98.94804, 'LAW Law']
    ]
  },
  {
    id: 'R2',
    name: 'R2 (Train/CV): Dorm L1/L8 ↔ L2/L3 ↔ G5/G6 ↔ ENG ↔ ARC ↔ CAMT',
    color: '#22c55e',
    points: [
      [18.79850, 98.95553, 'L1/L8/L13 Dorm'],
      [18.79995, 98.95340, 'L2/L3 Dorm'],
      [18.79756, 98.95190, 'G5/G6 Dorm'],
      [18.79561, 98.95186, 'ENG Engineering'],
      [18.79830, 98.95108, 'G1 Dorm'],
      [18.79821, 98.94895, 'ARC Architecture'],
      [18.80021, 98.95064, 'CAMT']
    ]
  },
  {
    id: 'R3',
    name: 'R3 (Train/CV): Dorm 40th L10 ↔ AGRI ↔ FIN ↔ BA ↔ EDU',
    color: '#a855f7',
    points: [
      [18.79922, 98.95873, 'L10 40th Year Dorm'],
      [18.79343, 98.96030, 'AGRI Agriculture'],
      [18.79306, 98.95812, 'FIN Fine Arts'],
      [18.79397, 98.95690, 'BA Business Admin'],
      [18.79436, 98.95518, 'EDU Education']
    ]
  },
  {
    id: 'R4_unseen',
    name: 'R4_unseen (Test Only): ARC ↔ MASS ↔ ECON ↔ LAW',
    color: '#ef4444',
    dashArray: '8, 6',
    points: [
      [18.79821, 98.94895, 'ARC Architecture'],
      [18.80144, 98.94785, 'MASS Mass Comm'],
      [18.80167, 98.94992, 'ECON Economics'],
      [18.80475, 98.94804, 'LAW Law']
    ]
  }
];

function getRssiColor(rssi) {
  if (rssi >= -60) return '#10b981';
  if (rssi >= -70) return '#38bdf8';
  if (rssi >= -80) return '#f59e0b';
  return '#f43f5e';
}

function normalizeRssiHeat(rssi) {
  const clamped = Math.max(-100, Math.min(-40, rssi));
  return (clamped + 100) / 60;
}

function applyMapTiles(theme) {
  if (!map) return;
  if (tileLayer) {
    map.removeLayer(tileLayer);
  }
  const url = theme === 'dark'
    ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
    : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
  tileLayer = L.tileLayer(url, {
    maxZoom: 20,
    subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO'
  }).addTo(map);
}

function getCurrentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('thesis_theme', theme); } catch (e) {}
  applyMapTiles(theme);
  if (boundaryLayer) renderBoundary();
}

function initMap() {
  map = L.map('map', {
    zoomControl: true,
    preferCanvas: true
  }).setView(SUAN_SAK_CENTER, 16);

  applyMapTiles(getCurrentTheme());

  boundaryLayer = L.layerGroup().addTo(map);
  presetRouteLayer = L.layerGroup().addTo(map);
  apPinLayer = L.layerGroup().addTo(map);
  plannerLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup().addTo(map);
  markerLayer = L.layerGroup().addTo(map);

  map.on('click', (e) => {
    if (!document.getElementById('toggle-planner')?.checked) return;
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
    if (statsEl) statsEl.textContent = 'suansak_aps_data.js not found';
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
        weight: 4,
        opacity: 0.78,
        dashArray: rt.dashArray || null
      });
      const modeLbl = profile === 'walk' ? '🚶 Walk' : '🏍️ Moto';
      line.bindTooltip(
        `<b>${rt.name}</b><br>${modeLbl}: <b>${seg.distance_km.toFixed(2)} km</b> (~${seg.est_min} min)<br>APs within 40m: <b>${seg.nearby_aps_40m.toLocaleString()}</b>`,
        { sticky: true }
      );
      presetRouteLayer.addLayer(line);

      rt.waypoints.forEach((wp, idx) => {
        const m = L.circleMarker([wp.lat, wp.lng], {
          radius: idx === 0 || idx === rt.waypoints.length - 1 ? 6 : 4,
          fillColor: rt.color,
          color: '#ffffff',
          weight: 1.8,
          fillOpacity: 0.95
        });
        m.bindTooltip(`<b>${rt.id} WP ${idx + 1}</b> — ${wp.label}`, { direction: 'top' });
        presetRouteLayer.addLayer(m);
      });
    });
    return;
  }

  PRESET_ROUTES.forEach(rt => {
    const line = L.polyline(rt.points.map(p => [p[0], p[1]]), {
      color: rt.color, weight: 4, opacity: 0.78, dashArray: rt.dashArray || null
    });
    line.bindTooltip(`<b>${rt.name}</b>`, { sticky: true });
    presetRouteLayer.addLayer(line);
  });
}

function renderBoundary() {
  boundaryLayer.clearLayers();
  if (!document.getElementById('toggle-boundary')?.checked) return;
  const rect = L.rectangle(SUAN_SAK_BOUNDS, {
    color: '#0f766e',
    weight: 2,
    dashArray: '8, 6',
    fillColor: '#0f766e',
    fillOpacity: 0.04
  });
  rect.bindTooltip('Study Area: CMU Suan Sak Campus', { sticky: true });
  boundaryLayer.addLayer(rect);
}

function getFilteredAPs() {
  const src = document.getElementById('filter-ap-source')?.value || 'ALL';
  return suanSakAps.filter(ap => src === 'ALL' || ap.source === src);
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
      radius: 16, blur: 14, maxZoom: 18,
      gradient: { 0.2: '#0ea5e9', 0.5: '#10b981', 0.8: '#eab308', 1.0: '#ef4444' }
    }).addTo(map);
  }

  if (document.getElementById('toggle-ap-pins')?.checked) {
    const canvasRenderer = L.canvas({ padding: 0.5 });
    aps.forEach(ap => {
      const color = ap.status !== 'up' ? '#64748b' : (ap.source === 'dorm' ? '#c084fc' : '#38bdf8');
      const m = L.circleMarker([ap.lat, ap.lng], {
        renderer: canvasRenderer, radius: 3.2,
        fillColor: color, color: '#0f172a', weight: 0.5, fillOpacity: 0.85
      });
      m.bindTooltip(`<b>${ap.ap_name}</b><br>MAC: ${ap.ap_mac}<br>Building: ${ap.building_code} (${ap.source})<br>Status: ${ap.status}`, { direction: 'top' });
      apPinLayer.addLayer(m);
    });
  }
}

function countAPsNearRoute(waypoints, radiusMeters = 40) {
  if (waypoints.length < 2 || suanSakAps.length === 0) return 0;
  const samplePts = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [a1, o1] = waypoints[i];
    const [a2, o2] = waypoints[i + 1];
    const steps = Math.max(1, Math.ceil(haversineMeters(a1, o1, a2, o2) / 25));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      samplePts.push([a1 + (a2 - a1) * t, o1 + (o2 - o1) * t]);
    }
  }
  const aps = getFilteredAPs().filter(a => a.status === 'up');
  let matched = 0;
  const degPad = 0.0005;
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
    if (i > 0) totalMeters += haversineMeters(plannedWaypoints[i - 1][0], plannedWaypoints[i - 1][1], lat, lng);
    const dot = L.circleMarker([lat, lng], {
      radius: i === 0 ? 7 : 5,
      fillColor: i === 0 ? '#059669' : '#0f766e',
      color: '#ffffff', weight: 2, fillOpacity: 1
    });
    dot.bindTooltip(`Waypoint ${i + 1} (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
    plannerLayer.addLayer(dot);
  }
  if (plannedWaypoints.length >= 2) {
    L.polyline(plannedWaypoints, { color: '#0f766e', weight: 4, opacity: 0.9 }).addTo(plannerLayer);
  }
  const km = totalMeters / 1000;
  const walkMin = Math.round((km / 4.5) * 60);
  const motoMin = Math.max(km > 0 ? 1 : 0, Math.round((km / 25.0) * 60));
  const nearAps = countAPsNearRoute(plannedWaypoints, 40);
  const el = document.getElementById('planner-stats');
  if (el) {
    el.innerHTML = `Distance: ${km.toFixed(2)} km | Walk: ~${walkMin}m | Moto: ~${motoMin}m<br>APs within 40m: ${nearAps.toLocaleString()}`;
  }
}

function exportPlannedRoute() {
  if (plannedWaypoints.length < 2) {
    alert('Please click at least 2 waypoints on the map before exporting.');
    return;
  }
  let totalMeters = 0;
  for (let i = 1; i < plannedWaypoints.length; i++) {
    totalMeters += haversineMeters(plannedWaypoints[i - 1][0], plannedWaypoints[i - 1][1], plannedWaypoints[i][0], plannedWaypoints[i][1]);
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

// 2. Multi-File Ingestion & Per-File Toggle State
function normalizeRecords(records, fileId, fileName, fileColor) {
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
    const rawMode = String(r.user_label_mode || r.mode || '-').trim().toLowerCase();
    const mode = rawMode.startsWith('walk') ? 'walk' : (rawMode.startsWith('moto') ? 'moto' : rawMode);

    if (!isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0) {
      validPoints.push({
        id: r.id || `${fileId}_pt_${idx}`,
        fileId,
        fileName,
        fileColor,
        lat,
        lon,
        rssi: Math.round(rssi),
        ssid: r.ssid || 'Unknown SSID',
        bssid: r.bssid || '-',
        trip_id: r.trip_id || r.tripId || fileName.replace(/\.(csv|json)$/i, ''),
        participant_id: r.participant_id || r.participantId || r.userId || 'anonymous',
        platform: r.platform || '-',
        speed: parseFloat(r.speed || 0),
        accuracy: parseFloat(r.accuracy || 0),
        mode,
        note: r.note || '',
        timestamp: r.timestamp || r.time || r.t_iso || ''
      });
    }
  });
  return validPoints;
}

function summarizeFileMeta(points) {
  const seq = [];
  let note = '';
  points.forEach(p => {
    if (!note && p.note) note = p.note;
    if (p.mode === 'walk' || p.mode === 'moto') {
      if (seq[seq.length - 1] !== p.mode) seq.push(p.mode);
    }
  });
  return { pattern: seq.join('→') || '-', note };
}

function addFileEntries(entries) {
  let addedAny = false;
  entries.forEach(({ name, records }) => {
    const existingIdx = uploadedFiles.findIndex(f => f.name === name);
    const color = existingIdx >= 0
      ? uploadedFiles[existingIdx].color
      : FILE_PALETTE[uploadedFiles.length % FILE_PALETTE.length];
    const fileId = existingIdx >= 0 ? uploadedFiles[existingIdx].id : `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const pts = normalizeRecords(records, fileId, name, color);
    if (!pts.length) return;

    const { pattern, note } = summarizeFileMeta(pts);
    const entry = { id: fileId, name, color, visible: true, points: pts, pattern, note };
    if (existingIdx >= 0) uploadedFiles[existingIdx] = entry;
    else uploadedFiles.push(entry);
    addedAny = true;
  });

  if (!addedAny) {
    alert('No valid GPS coordinates (lat/lon) found in the selected file(s).');
    return;
  }

  renderUploadedFileList();
  rebuildVisibleTelemetry(true);
}

function renderUploadedFileList() {
  const manager = document.getElementById('file-manager');
  const listEl = document.getElementById('uploaded-file-list');
  const badge = document.getElementById('uploaded-files-badge');

  const visibleCount = uploadedFiles.filter(f => f.visible).length;
  if (badge) {
    badge.textContent = uploadedFiles.length ? `${visibleCount}/${uploadedFiles.length} files` : '0 files';
  }
  if (!uploadedFiles.length) {
    if (manager) manager.style.display = 'none';
    if (listEl) listEl.innerHTML = '';
    return;
  }

  if (manager) manager.style.display = 'flex';
  listEl.innerHTML = '';

  uploadedFiles.forEach(file => {
    const row = document.createElement('div');
    row.className = 'file-item' + (file.visible ? '' : ' is-hidden');

    const titleText = file.note ? `${file.note} · ${file.name}` : file.name;
    row.innerHTML = `
      <label class="toggle-switch sm" title="Toggle file visibility">
        <input type="checkbox" class="file-vis-chk" ${file.visible ? 'checked' : ''}>
        <span class="toggle-slider"></span>
      </label>
      <span class="file-color-dot" style="background:${file.color}; color:${file.color};"></span>
      <div class="file-info" title="${file.name}">
        <div class="file-name">${titleText}</div>
        <div class="file-meta">${file.points.length.toLocaleString()} pts · ${file.pattern}</div>
      </div>
      <div class="file-item-btns">
        <button type="button" class="btn-icon-xs zoom" title="Zoom to file">🎯</button>
        <button type="button" class="btn-icon-xs del" title="Remove file">×</button>
      </div>
    `;

    row.querySelector('.file-vis-chk').addEventListener('change', (e) => {
      file.visible = e.target.checked;
      row.classList.toggle('is-hidden', !file.visible);
      if (badge) badge.textContent = `${uploadedFiles.filter(f => f.visible).length}/${uploadedFiles.length} files`;
      rebuildVisibleTelemetry(false);
    });

    row.querySelector('.zoom').addEventListener('click', () => {
      if (!file.visible) {
        file.visible = true;
        renderUploadedFileList();
        rebuildVisibleTelemetry(false);
      }
      const b = L.latLngBounds(file.points.map(p => [p.lat, p.lon]));
      map.fitBounds(b, { padding: [55, 55], maxZoom: 18 });
    });

    row.querySelector('.del').addEventListener('click', () => {
      uploadedFiles = uploadedFiles.filter(f => f.id !== file.id);
      renderUploadedFileList();
      rebuildVisibleTelemetry(false);
    });

    listEl.appendChild(row);
  });
}

function rebuildVisibleTelemetry(autoFit = false) {
  allTelemetryData = [];
  uploadedFiles.forEach(f => {
    if (f.visible) allTelemetryData.push(...f.points);
  });
  updateFilterDropdowns();
  applyFiltersAndRender();
  if (autoFit && filteredData.length) fitBounds();
}

function updateFilterDropdowns() {
  const tripSelect = document.getElementById('filter-trip');
  const ssidSelect = document.getElementById('filter-ssid');
  const userSelect = document.getElementById('filter-user');

  const trips = [...new Set(allTelemetryData.map(d => d.trip_id))].filter(Boolean);
  const ssids = [...new Set(allTelemetryData.map(d => d.ssid))].filter(Boolean);
  const users = [...new Set(allTelemetryData.map(d => d.participant_id))].filter(Boolean);

  populateSelect(tripSelect, trips, 'All Trips');
  populateSelect(ssidSelect, ssids, 'All SSIDs');
  populateSelect(userSelect, users, 'All Users');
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
  if (items.includes(currentVal)) elem.value = currentVal;
}

function applyFiltersAndRender() {
  const tripFilter = document.getElementById('filter-trip').value;
  const modeFilter = document.getElementById('filter-mode').value;
  const ssidFilter = document.getElementById('filter-ssid').value;
  const userFilter = document.getElementById('filter-user').value;
  const lineColorMode = document.getElementById('filter-line-color').value;
  const minRssi = parseFloat(document.getElementById('filter-rssi-min').value);
  const showRoute = document.getElementById('toggle-route').checked;
  const showMarkers = document.getElementById('toggle-markers').checked;
  const showHeatmap = document.getElementById('toggle-heatmap').checked;

  filteredData = allTelemetryData.filter(d => {
    if (tripFilter !== 'ALL' && d.trip_id !== tripFilter) return false;
    if (modeFilter !== 'ALL' && d.mode !== modeFilter) return false;
    if (ssidFilter !== 'ALL' && d.ssid !== ssidFilter) return false;
    if (userFilter !== 'ALL' && d.participant_id !== userFilter) return false;
    if (d.rssi < minRssi) return false;
    return true;
  });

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

  if (showHeatmap && window.L.heatLayer) {
    const heatPoints = filteredData.map(d => [d.lat, d.lon, normalizeRssiHeat(d.rssi)]);
    heatLayer = L.heatLayer(heatPoints, {
      radius: 22, blur: 15, maxZoom: 18,
      gradient: { 0.2: '#f43f5e', 0.5: '#f59e0b', 0.8: '#38bdf8', 1.0: '#10b981' }
    }).addTo(map);
  }

  if (showRoute) {
    const byFile = new Map();
    filteredData.forEach(pt => {
      if (!byFile.has(pt.fileId)) byFile.set(pt.fileId, []);
      byFile.get(pt.fileId).push(pt);
    });

    byFile.forEach(pts => {
      if (pts.length < 2) return;
      if (lineColorMode === 'mode') {
        let segCoords = [[pts[0].lat, pts[0].lon]];
        let curMode = pts[0].mode;
        const flushSeg = () => {
          if (segCoords.length < 2) return;
          const col = curMode === 'walk' ? '#059669' : (curMode === 'moto' ? '#ea580c' : '#0f766e');
          const pl = L.polyline(segCoords, { color: col, weight: 4.2, opacity: 0.9 });
          pl.bindTooltip(`<b>${pts[0].fileName}</b><br>Mode: ${curMode}`, { sticky: true });
          routeLayer.addLayer(pl);
        };
        for (let i = 1; i < pts.length; i++) {
          const c = [pts[i].lat, pts[i].lon];
          if (pts[i].mode === curMode) {
            segCoords.push(c);
          } else {
            segCoords.push(c);
            flushSeg();
            curMode = pts[i].mode;
            segCoords = [c];
          }
        }
        flushSeg();
      } else {
        const col = lineColorMode === 'gold' ? '#0f766e' : pts[0].fileColor;
        const pl = L.polyline(pts.map(p => [p.lat, p.lon]), { color: col, weight: 4, opacity: 0.88 });
        pl.bindTooltip(`<b>${pts[0].fileName}</b> (${pts.length} pts)`, { sticky: true });
        routeLayer.addLayer(pl);
      }
    });
  }

  if (showMarkers) {
    const canvasRenderer = L.canvas({ padding: 0.5 });
    filteredData.forEach(pt => {
      const marker = L.circleMarker([pt.lat, pt.lon], {
        renderer: canvasRenderer,
        radius: 5,
        fillColor: getRssiColor(pt.rssi),
        color: '#0b0d12',
        weight: 1.2,
        opacity: 0.95,
        fillOpacity: 0.9
      });
      marker.on('click', () => showPointInspector(pt));
      marker.bindTooltip(`<b>${pt.fileName}</b><br>RSSI: ${pt.rssi} dBm · ${pt.mode}`, { direction: 'top', offset: [0, -6] });
      markerLayer.addLayer(marker);
    });
  }

  updateSummaryStats();
}

function updateSummaryStats() {
  const pointsEl = document.getElementById('stat-points');
  const avgEl = document.getElementById('stat-avg-rssi');
  const bestEl = document.getElementById('stat-best-rssi');
  const worstEl = document.getElementById('stat-worst-rssi');

  pointsEl.textContent = filteredData.length.toLocaleString();
  if (!filteredData.length) {
    avgEl.textContent = '--';
    bestEl.textContent = '--';
    worstEl.textContent = '--';
    return;
  }

  const rssiValues = filteredData.map(d => d.rssi);
  const avg = Math.round(rssiValues.reduce((a, b) => a + b, 0) / rssiValues.length);
  avgEl.textContent = `${avg} dBm`;
  bestEl.textContent = `${Math.max(...rssiValues)} dBm`;
  worstEl.textContent = `${Math.min(...rssiValues)} dBm`;
}

function showPointInspector(pt) {
  const inspector = document.getElementById('point-inspector');
  const content = document.getElementById('inspector-content');
  content.innerHTML = `
    <div class="inspect-row"><span class="inspect-lbl">File</span><span class="inspect-val">${pt.fileName}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">RSSI</span><span class="inspect-val" style="color:${getRssiColor(pt.rssi)}">${pt.rssi} dBm</span></div>
    <div class="inspect-row"><span class="inspect-lbl">SSID / BSSID</span><span class="inspect-val">${pt.ssid} · ${pt.bssid}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">Trip / Note</span><span class="inspect-val">${pt.note || pt.trip_id}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">Mode</span><span class="inspect-val">${pt.mode}</span></div>
    <div class="inspect-row"><span class="inspect-lbl">Speed</span><span class="inspect-val">${pt.speed.toFixed(1)} km/h</span></div>
    <div class="inspect-row"><span class="inspect-lbl">GPS Coords</span><span class="inspect-val">${pt.lat.toFixed(6)}, ${pt.lon.toFixed(6)}</span></div>
  `;
  inspector.style.display = 'block';
}

function fitBounds() {
  if (!filteredData.length) return;
  const bounds = L.latLngBounds(filteredData.map(d => [d.lat, d.lon]));
  map.fitBounds(bounds, { padding: [55, 55], maxZoom: 18 });
}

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
    headers.forEach((h, idx) => { entry[h] = values[idx]; });
    results.push(entry);
  }
  return results;
}

function setupEvents() {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) handleFiles(e.target.files);
    fileInput.value = '';
  });

  function handleFiles(files) {
    const fileArr = Array.from(files);
    Promise.all(
      fileArr.map(file => new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = (event) => {
          const content = event.target.result;
          const lname = file.name.toLowerCase();
          if (lname.endsWith('.json')) {
            try { resolve({ name: file.name, records: JSON.parse(content) }); }
            catch (err) { alert(`Failed to parse JSON (${file.name}): ${err.message}`); resolve(null); }
          } else if (lname.endsWith('.csv')) {
            resolve({ name: file.name, records: parseCSV(content) });
          } else {
            resolve(null);
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsText(file);
      }))
    ).then(results => {
      const valid = results.filter(Boolean);
      if (valid.length) addFileEntries(valid);
    });
  }

  document.getElementById('btn-files-show-all')?.addEventListener('click', () => {
    uploadedFiles.forEach(f => { f.visible = true; });
    renderUploadedFileList();
    rebuildVisibleTelemetry(true);
  });
  document.getElementById('btn-files-hide-all')?.addEventListener('click', () => {
    uploadedFiles.forEach(f => { f.visible = false; });
    renderUploadedFileList();
    rebuildVisibleTelemetry(false);
  });
  const clearAll = () => {
    uploadedFiles = [];
    allTelemetryData = [];
    filteredData = [];
    markerLayer.clearLayers();
    routeLayer.clearLayers();
    if (heatLayer) { map.removeLayer(heatLayer); heatLayer = null; }
    renderUploadedFileList();
    updateFilterDropdowns();
    updateSummaryStats();
    document.getElementById('point-inspector').style.display = 'none';
  };
  document.getElementById('btn-files-clear-all')?.addEventListener('click', clearAll);
  document.getElementById('btn-clear-map')?.addEventListener('click', clearAll);

  document.getElementById('btn-fetch-api')?.addEventListener('click', async () => {
    const url = document.getElementById('api-url').value.trim();
    if (!url) return;
    const btn = document.getElementById('btn-fetch-api');
    try {
      btn.textContent = 'Loading...';
      const res = await fetch(url);
      const data = await res.json();
      addFileEntries([{ name: `API_${new Date().toLocaleTimeString('en-US')}`, records: data }]);
    } catch (err) {
      alert(`API fetch failed: ${err.message}`);
    } finally {
      btn.textContent = 'Fetch';
    }
  });

  ['filter-line-color', 'filter-trip', 'filter-mode', 'filter-ssid', 'filter-user', 'toggle-route', 'toggle-markers', 'toggle-heatmap']
    .forEach(id => document.getElementById(id)?.addEventListener('change', applyFiltersAndRender));

  document.getElementById('filter-rssi-min')?.addEventListener('input', (e) => {
    document.getElementById('rssi-min-val').textContent = `${e.target.value} dBm`;
    applyFiltersAndRender();
  });

  document.getElementById('btn-fit-bounds')?.addEventListener('click', fitBounds);
  document.getElementById('btn-close-inspector')?.addEventListener('click', () => {
    document.getElementById('point-inspector').style.display = 'none';
  });

  document.getElementById('filter-ap-source')?.addEventListener('change', () => {
    renderApLayers();
    if (plannedWaypoints.length >= 2) renderPlannedRoute();
  });
  document.getElementById('filter-route-profile')?.addEventListener('change', renderPresetRoutes);
  document.getElementById('toggle-preset-routes')?.addEventListener('change', renderPresetRoutes);
  document.getElementById('toggle-boundary')?.addEventListener('change', renderBoundary);
  document.getElementById('toggle-ap-heat')?.addEventListener('change', renderApLayers);
  document.getElementById('toggle-ap-pins')?.addEventListener('change', renderApLayers);
  document.getElementById('btn-route-undo')?.addEventListener('click', () => { plannedWaypoints.pop(); renderPlannedRoute(); });
  document.getElementById('btn-route-clear')?.addEventListener('click', () => { plannedWaypoints = []; renderPlannedRoute(); });
  document.getElementById('btn-route-export')?.addEventListener('click', exportPlannedRoute);

  // Theme Toggle (Sidebar + Map Overlay)
  const toggleTheme = () => setTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark');
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-theme-toggle-map')?.addEventListener('click', toggleTheme);

  // Mobile Drawer Controls
  const openDrawer = () => document.body.classList.add('sidebar-open');
  const closeDrawer = () => {
    document.body.classList.remove('sidebar-open');
    setTimeout(() => map?.invalidateSize(), 300);
  };
  document.getElementById('btn-open-sidebar')?.addEventListener('click', openDrawer);
  document.getElementById('btn-close-sidebar')?.addEventListener('click', closeDrawer);
  document.getElementById('sidebar-backdrop')?.addEventListener('click', closeDrawer);
  window.addEventListener('resize', () => {
    if (window.innerWidth > 960) document.body.classList.remove('sidebar-open');
    map?.invalidateSize();
  });
}

window.addEventListener('DOMContentLoaded', () => {
  initMap();
  setupEvents();
  loadSuanSakAPs();
});
