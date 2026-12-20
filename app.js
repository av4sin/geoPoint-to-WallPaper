(() => {
  "use strict";

  const form = document.querySelector("#generator-form");
  const button = document.querySelector("#generate-button");
  const preview = document.querySelector("#preview-image");
  const placeholder = document.querySelector("#placeholder");
  const overlay = document.querySelector("#loading-overlay");
  const progressTitle = document.querySelector("#progress-title");
  const progressDetail = document.querySelector("#progress-detail");
  const errorMessage = document.querySelector("#error-message");
  const downloadButton = document.querySelector("#download-button");
  const resolutionBadge = document.querySelector("#resolution-badge");
  const resultSummary = document.querySelector("#result-summary");
  const previewFrame = document.querySelector("#preview-frame");
  const mapContainer = document.querySelector("#map");
  const mapStatus = document.querySelector("#map-status");
  const mapLoadError = document.querySelector("#map-load-error");
  const presetButtons = document.querySelectorAll(".preset-card");
  let currentImageUrl = null;
  let currentImageIsTransparent = null;
  let map = null;
  let mapMarker = null;

  const TILE_SIZE = 256;
  const WORLD_HALF = Math.PI * 6378137;
  const TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
  const DEFAULT_STYLE = {
    background: "#313543",
    minor: "#5f6475",
    major: "#8c92a6",
    grid: "#bcc2d4"
  };
  const PRESETS = {
    dracula: {
      width: 3840, background: "#313543", minor: "#5f6475", major: "#8c92a6",
      minorWidth: 1.6, majorWidth: 2.25, grid: "#bcc2d4", gridOpacity: 36, gridPx: 288, gridWidth: 3
    },
    daylight: {
      width: 1920, background: "#e9edf0", minor: "#637889", major: "#354b5d",
      minorWidth: 1.5, majorWidth: 2, grid: "#344b60", gridOpacity: 35, gridPx: 144, gridWidth: 1.5
    },
    forest: {
      width: 3840, background: "#182720", minor: "#587767", major: "#b8d3bd",
      minorWidth: 1.6, majorWidth: 2.4, grid: "#b8d3bd", gridOpacity: 38, gridPx: 288, gridWidth: 3
    },
    mono: {
      width: 1920, background: "#16191d", minor: "#686f76", major: "#d2d6d9",
      minorWidth: 1.5, majorWidth: 2, grid: "#bec4c9", gridOpacity: 30, gridPx: 144, gridWidth: 1.5
    }
  };
  const PRESET_FIELDS = new Set([
    "resolution", "drawContours", "minorColor", "minorWidth", "majorColor", "majorWidth",
    "backgroundColor", "transparentBackground", "drawGrid", "gridColor", "gridOpacity", "gridPx", "gridWidth"
  ]);
  const NICE_INTERVALS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

  function setProgress(title, detail) {
    progressTitle.textContent = title;
    progressDetail.textContent = detail;
  }

  function colorWithOpacity(hex, opacity) {
    const red = Number.parseInt(hex.slice(1, 3), 16);
    const green = Number.parseInt(hex.slice(3, 5), 16);
    const blue = Number.parseInt(hex.slice(5, 7), 16);
    return `rgba(${red}, ${green}, ${blue}, ${opacity / 100})`;
  }

  function validate(settings) {
    if (!Number.isFinite(settings.easting) || settings.easting < 50000 || settings.easting > 950000) {
      throw new Error("Introduce una coordenada Este entre 50 000 y 950 000 metros.");
    }
    if (!Number.isFinite(settings.northing) || settings.northing < 0 || settings.northing > 10000000) {
      throw new Error("Introduce una coordenada Norte entre 0 y 10 000 000 metros.");
    }
    if (settings.hemisphere === "S" && settings.datum === "ETRS89") {
      throw new Error("ETRS89 solo está disponible en este generador para el hemisferio norte.");
    }
    if (settings.hemisphere === "N" && settings.datum === "ETRS89" && (settings.zone < 28 || settings.zone > 38)) {
      throw new Error("ETRS89 está disponible para los husos 28–38 norte.");
    }
    return settings;
  }

  function utmToLatLon(easting, northing, zone, hemisphere, datum) {
    const a = datum === "ETRS89" ? 6378137.0 : 6378137.0;
    const eccSquared = datum === "ETRS89" ? 0.00669438002290 : 0.00669437999014;
    const k0 = 0.9996;
    const x = easting - 500000.0;
    const y = hemisphere === "S" ? northing - 10000000.0 : northing;
    const eccPrimeSquared = eccSquared / (1.0 - eccSquared);
    const m = y / k0;
    const mu = m / (a * (1.0 - eccSquared / 4.0 - 3.0 * eccSquared ** 2 / 64.0 - 5.0 * eccSquared ** 3 / 256.0));
    const e1 = (1.0 - Math.sqrt(1.0 - eccSquared)) / (1.0 + Math.sqrt(1.0 - eccSquared));
    const phi1 = mu
      + (3.0 * e1 / 2.0 - 27.0 * e1 ** 3 / 32.0) * Math.sin(2.0 * mu)
      + (21.0 * e1 ** 2 / 16.0 - 55.0 * e1 ** 4 / 32.0) * Math.sin(4.0 * mu)
      + (151.0 * e1 ** 3 / 96.0) * Math.sin(6.0 * mu)
      + (1097.0 * e1 ** 4 / 512.0) * Math.sin(8.0 * mu);
    const sinPhi = Math.sin(phi1);
    const cosPhi = Math.cos(phi1);
    const tanPhi = Math.tan(phi1);
    const n1 = a / Math.sqrt(1.0 - eccSquared * sinPhi ** 2);
    const r1 = a * (1.0 - eccSquared) / (1.0 - eccSquared * sinPhi ** 2) ** 1.5;
    const t1 = tanPhi ** 2;
    const c1 = eccPrimeSquared * cosPhi ** 2;
    const d = x / (n1 * k0);
    const latitude = phi1 - (n1 * tanPhi / r1) * (
      d ** 2 / 2.0
      - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 ** 2 - 9.0 * eccPrimeSquared) * d ** 4 / 24.0
      + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 ** 2 - 252.0 * eccPrimeSquared - 3.0 * c1 ** 2) * d ** 6 / 720.0
    );
    const longitude = (
      d
      - (1.0 + 2.0 * t1 + c1) * d ** 3 / 6.0
      + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 ** 2 + 8.0 * eccPrimeSquared + 24.0 * t1 ** 2) * d ** 5 / 120.0
    ) / cosPhi;
    return {
      latitude: latitude * 180.0 / Math.PI,
      longitude: (zone - 1) * 6 - 180 + 3 + longitude * 180.0 / Math.PI
    };
  }

  function getUtmZone(latitude, longitude) {
    let zone = Math.floor((longitude + 180) / 6) + 1;
    if (latitude >= 56 && latitude < 64 && longitude >= 3 && longitude < 12) zone = 32;
    if (latitude >= 72 && latitude < 84) {
      if (longitude >= 0 && longitude < 9) zone = 31;
      else if (longitude < 21 && longitude >= 9) zone = 33;
      else if (longitude < 33 && longitude >= 21) zone = 35;
      else if (longitude < 42 && longitude >= 33) zone = 37;
    }
    return Math.max(1, Math.min(60, zone));
  }

  function latLonToUtm(latitude, longitude, zone, datum) {
    const a = 6378137.0;
    const eccSquared = datum === "ETRS89" ? 0.00669438002290 : 0.00669437999014;
    const eccPrimeSquared = eccSquared / (1 - eccSquared);
    const k0 = 0.9996;
    const latRad = latitude * Math.PI / 180;
    const lonRad = longitude * Math.PI / 180;
    const lonOrigin = (zone - 1) * 6 - 180 + 3;
    const lonOriginRad = lonOrigin * Math.PI / 180;
    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const tanLat = Math.tan(latRad);
    const n = a / Math.sqrt(1 - eccSquared * sinLat ** 2);
    const t = tanLat ** 2;
    const c = eccPrimeSquared * cosLat ** 2;
    const aa = cosLat * (lonRad - lonOriginRad);
    const e2 = eccSquared ** 2;
    const e3 = eccSquared ** 3;
    const m = a * (
      (1 - eccSquared / 4 - 3 * e2 / 64 - 5 * e3 / 256) * latRad
      - (3 * eccSquared / 8 + 3 * e2 / 32 + 45 * e3 / 1024) * Math.sin(2 * latRad)
      + (15 * e2 / 256 + 45 * e3 / 1024) * Math.sin(4 * latRad)
      - (35 * e3 / 3072) * Math.sin(6 * latRad)
    );
    const easting = k0 * n * (
      aa + (1 - t + c) * aa ** 3 / 6
      + (5 - 18 * t + t ** 2 + 72 * c - 58 * eccPrimeSquared) * aa ** 5 / 120
    ) + 500000;
    let northing = k0 * (
      m + n * tanLat * (
        aa ** 2 / 2
        + (5 - t + 9 * c + 4 * c ** 2) * aa ** 4 / 24
        + (61 - 58 * t + t ** 2 + 600 * c - 330 * eccPrimeSquared) * aa ** 6 / 720
      )
    );
    if (latitude < 0) northing += 10000000;
    return { easting, northing };
  }

  function populateUtmZones() {
    const zoneSelect = form.elements.zone;
    zoneSelect.replaceChildren();
    for (let zone = 1; zone <= 60; zone++) {
      const option = document.createElement("option");
      option.value = String(zone);
      option.textContent = String(zone);
      zoneSelect.append(option);
    }
    zoneSelect.value = "30";
  }

  function setMapMarker(latitude, longitude, center = false) {
    const position = [latitude, longitude];
    if (!mapMarker) {
      mapMarker = L.circleMarker(position, {
        radius: 8,
        color: "#ffffff",
        weight: 2,
        fillColor: "#16a085",
        fillOpacity: 1
      }).addTo(map);
    } else {
      mapMarker.setLatLng(position);
    }
    if (center) map.setView(position, Math.max(map.getZoom(), 5));
  }

  function formatSelectedLocation(latitude, longitude, zone, hemisphere, coordinates) {
    mapStatus.textContent = `Centro seleccionado: ${latitude.toFixed(4)}, ${longitude.toFixed(4)} · UTM ${zone}${hemisphere} (${Math.round(coordinates.easting)} E, ${Math.round(coordinates.northing)} N).`;
  }

  function selectMapLocation(latitude, longitude) {
    if (latitude < -80 || latitude > 84) {
      mapStatus.textContent = "UTM solo admite latitudes entre 80° sur y 84° norte. Selecciona otro punto.";
      return;
    }
    const zone = getUtmZone(latitude, longitude);
    const hemisphere = latitude < 0 ? "S" : "N";
    const keepEtrs89 = form.elements.datum.value === "ETRS89" && hemisphere === "N" && zone >= 28 && zone <= 38;
    const datum = keepEtrs89 ? "ETRS89" : "WGS84";
    const coordinates = latLonToUtm(latitude, longitude, zone, datum);
    form.elements.easting.value = coordinates.easting.toFixed(1);
    form.elements.northing.value = coordinates.northing.toFixed(1);
    form.elements.zone.value = String(zone);
    form.elements.hemisphere.value = hemisphere;
    form.elements.datum.value = datum;
    setMapMarker(latitude, longitude);
    formatSelectedLocation(latitude, longitude, zone, hemisphere, coordinates);
    errorMessage.hidden = true;
  }

  function syncMapFromCoordinates() {
    if (!map) return;
    const eastingValue = form.elements.easting.value;
    const northingValue = form.elements.northing.value;
    if (!eastingValue || !northingValue) {
      if (mapMarker) {
        map.removeLayer(mapMarker);
        mapMarker = null;
      }
      mapStatus.textContent = "Introduce coordenadas completas o selecciona un punto en el mapa.";
      return;
    }
    const latitudeLongitude = utmToLatLon(
      Number(eastingValue),
      Number(northingValue),
      Number(form.elements.zone.value),
      form.elements.hemisphere.value,
      form.elements.datum.value
    );
    if (!Number.isFinite(latitudeLongitude.latitude) || latitudeLongitude.latitude < -80 || latitudeLongitude.latitude > 84) {
      mapStatus.textContent = "Las coordenadas quedan fuera de la cobertura UTM.";
      return;
    }
    setMapMarker(latitudeLongitude.latitude, latitudeLongitude.longitude, true);
    formatSelectedLocation(
      latitudeLongitude.latitude,
      latitudeLongitude.longitude,
      Number(form.elements.zone.value),
      form.elements.hemisphere.value,
      { easting: Number(eastingValue), northing: Number(northingValue) }
    );
  }

  function initializeMap() {
    if (typeof L === "undefined") {
      mapContainer.hidden = true;
      mapLoadError.hidden = false;
      return;
    }
    map = L.map(mapContainer).setView([40.4168, -3.7038], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    map.on("click", event => selectMapLocation(event.latlng.lat, event.latlng.lng));
    map.on("tileerror", () => {
      mapLoadError.hidden = false;
      mapLoadError.textContent = "No se pudieron cargar las teselas de OpenStreetMap. Comprueba tu conexión.";
    });
  }

  function applyPreset(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    form.elements.resolution.value = String(preset.width);
    form.elements.backgroundColor.value = preset.background;
    form.elements.minorColor.value = preset.minor;
    form.elements.majorColor.value = preset.major;
    form.elements.minorWidth.value = String(preset.minorWidth);
    form.elements.majorWidth.value = String(preset.majorWidth);
    form.elements.gridColor.value = preset.grid;
    form.elements.gridOpacity.value = String(preset.gridOpacity);
    form.elements.gridPx.value = String(preset.gridPx);
    form.elements.gridPx.dataset.customized = "true";
    form.elements.gridWidth.value = String(preset.gridWidth);
    form.elements.drawContours.checked = true;
    form.elements.drawGrid.checked = true;
    form.elements.transparentBackground.checked = false;
    document.querySelector("#grid-opacity-value").textContent = `${preset.gridOpacity} %`;
    resolutionBadge.textContent = `${preset.width} × ${preset.width * 9 / 16}`;
    for (const button of presetButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.preset === name));
    }
    updateOptionStates();
  }

  function clearPresetSelection() {
    for (const button of presetButtons) button.setAttribute("aria-pressed", "false");
  }

  function mercatorTile(lat, lon, zoom) {
    const n = 2 ** zoom;
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const x = (lon + 180) / 360 * n;
    const latRad = clampedLat * Math.PI / 180;
    const y = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2 * n;
    return [x, y];
  }

  function chooseZoom(widthM, centerLat) {
    const desiredMpp = widthM / 1280;
    let zoom = Math.max(6, Math.min(14, Math.round(Math.log2(156543.033928 * Math.max(0.1, Math.cos(centerLat * Math.PI / 180)) / desiredMpp))));
    const center = utmToLatLon(Number(form.elements.easting.value), Number(form.elements.northing.value), Number(form.elements.zone.value), form.elements.hemisphere.value, form.elements.datum.value);
    while (zoom > 6) {
      const points = [
        [center.latitude + (widthM / 2) / 110574, center.longitude - (widthM / 2) / (111320 * Math.max(0.1, Math.cos(center.latitude * Math.PI / 180)))],
        [center.latitude - (widthM / 2) / 110574, center.longitude + (widthM / 2) / (111320 * Math.max(0.1, Math.cos(center.latitude * Math.PI / 180)))]
      ].map(([lat, lon]) => mercatorTile(lat, lon, zoom));
      const tileCount = (Math.floor(points[1][0]) - Math.floor(points[0][0]) + 1) * (Math.floor(points[1][1]) - Math.floor(points[0][1]) + 1);
      if (tileCount <= 64) break;
      zoom--;
    }
    return zoom;
  }

  async function loadTiles(zoom, tileBounds) {
    const { minX, maxX, minY, maxY } = tileBounds;
    const n = 2 ** zoom;
    const tiles = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) tiles.push({ x, y });
    }
    const mosaic = new Float32Array((maxY - minY + 1) * TILE_SIZE * (maxX - minX + 1) * TILE_SIZE);
    let complete = 0;
    let failures = 0;
    setProgress(`Descargando relieve · zoom ${zoom}`, `${tiles.length} teselas de elevación públicas`);
    await Promise.all(tiles.map(async ({ x, y }) => {
      try {
        const response = await fetch(`${TILE_URL}/${zoom}/${((x % n) + n) % n}/${y}.png`);
        if (response.status === 404) {
          failures++;
          return;
        }
        if (!response.ok) throw new Error(`Error HTTP ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob());
        const tileCanvas = document.createElement("canvas");
        tileCanvas.width = TILE_SIZE;
        tileCanvas.height = TILE_SIZE;
        const tileContext = tileCanvas.getContext("2d", { willReadFrequently: true });
        tileContext.drawImage(bitmap, 0, 0);
        bitmap.close();
        const pixels = tileContext.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
        const offsetX = (x - minX) * TILE_SIZE;
        const offsetY = (y - minY) * TILE_SIZE;
        const mosaicWidth = (maxX - minX + 1) * TILE_SIZE;
        for (let py = 0; py < TILE_SIZE; py++) {
          let dst = (offsetY + py) * mosaicWidth + offsetX;
          let src = py * TILE_SIZE * 4;
          for (let px = 0; px < TILE_SIZE; px++, dst++, src += 4) {
            mosaic[dst] = pixels[src] * 256 + pixels[src + 1] + pixels[src + 2] / 256 - 32768;
          }
        }
      } catch (error) {
        throw new Error(`No se pudo cargar la tesela ${x}, ${y}: ${error.message}. Comprueba la conexión e inténtalo de nuevo.`);
      } finally {
        complete++;
        if (complete === tiles.length) setProgress("Procesando elevación…", failures ? `${failures} teselas sin datos; se han rellenado a 0 m.` : "Preparando las curvas de nivel.");
      }
    }));
    return { mosaic, failures, mosaicWidth: (maxX - minX + 1) * TILE_SIZE, minX, minY };
  }

  function bilinear(data, width, height, x, y) {
    const px = Math.max(0, Math.min(width - 1.001, x));
    const py = Math.max(0, Math.min(height - 1.001, y));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const dx = px - x0;
    const dy = py - y0;
    const top = data[y0 * width + x0] * (1 - dx) + data[y0 * width + x0 + 1] * dx;
    const bottom = data[(y0 + 1) * width + x0] * (1 - dx) + data[(y0 + 1) * width + x0 + 1] * dx;
    return top * (1 - dy) + bottom * dy;
  }

  function sampleElevation(settings, tiles, zoom, sampleW, sampleH, widthM, heightM) {
    const sample = new Float32Array(sampleW * sampleH);
    const startX = settings.easting - widthM / 2;
    const startY = settings.northing - heightM / 2;
    const mosaicHeight = tiles.mosaic.length / tiles.mosaicWidth;
    for (let row = 0; row < sampleH; row++) {
      const northing = startY + row / (sampleH - 1) * heightM;
      for (let col = 0; col < sampleW; col++) {
        const easting = startX + col / (sampleW - 1) * widthM;
        const { latitude, longitude } = utmToLatLon(easting, northing, settings.zone, settings.hemisphere, settings.datum);
        const [tileX, tileY] = mercatorTile(latitude, longitude, zoom);
        const px = (tileX - tiles.minX) * TILE_SIZE - 0.5;
        const py = (tileY - tiles.minY) * TILE_SIZE - 0.5;
        sample[row * sampleW + col] = bilinear(tiles.mosaic, tiles.mosaicWidth, mosaicHeight, px, py);
      }
    }
    return sample;
  }

  function gaussianKernel(sigma) {
    if (sigma <= 0) return [1];
    const radius = Math.ceil(sigma * 3);
    const kernel = [];
    let sum = 0;
    for (let x = -radius; x <= radius; x++) {
      const value = Math.exp(-(x * x) / (2 * sigma * sigma));
      kernel.push(value);
      sum += value;
    }
    return kernel.map(value => value / sum);
  }

  function smoothGrid(data, width, height, sigma) {
    const kernel = gaussianKernel(sigma);
    if (kernel.length === 1) return data;
    const radius = (kernel.length - 1) / 2;
    const temp = new Float32Array(data.length);
    const output = new Float32Array(data.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let value = 0;
        for (let k = -radius; k <= radius; k++) value += data[y * width + Math.max(0, Math.min(width - 1, x + k))] * kernel[k + radius];
        temp[y * width + x] = value;
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let value = 0;
        for (let k = -radius; k <= radius; k++) value += temp[Math.max(0, Math.min(height - 1, y + k)) * width + x] * kernel[k + radius];
        output[y * width + x] = value;
      }
    }
    return output;
  }

  function contourSegments(ctx, data, sampleW, sampleH, level, color, lineWidth, outputW, outputH) {
    const dx = outputW / (sampleW - 1);
    const dy = outputH / (sampleH - 1);
    ctx.beginPath();
    for (let row = 0; row < sampleH - 1; row++) {
      const y0 = outputH - row * dy;
      const y1 = outputH - (row + 1) * dy;
      for (let col = 0; col < sampleW - 1; col++) {
        const x0 = col * dx;
        const x1 = (col + 1) * dx;
        const values = [
          data[(row + 1) * sampleW + col],
          data[(row + 1) * sampleW + col + 1],
          data[row * sampleW + col + 1],
          data[row * sampleW + col]
        ];
        let mask = 0;
        for (let i = 0; i < 4; i++) if (values[i] >= level) mask |= 1 << i;
        if (mask === 0 || mask === 15) continue;
        const points = [
          [x0 + (level - values[0]) / (values[1] - values[0]) * dx, y1],
          [x1, y1 + (level - values[1]) / (values[2] - values[1]) * (y0 - y1)],
          [x1 - (level - values[2]) / (values[3] - values[2]) * dx, y0],
          [x0, y0 + (level - values[3]) / (values[0] - values[3]) * (y1 - y0)]
        ];
        const edges = [];
        for (let i = 0; i < 4; i++) {
          const next = (i + 1) % 4;
          if ((values[i] < level) !== (values[next] < level)) edges.push(i);
        }
        for (let i = 0; i + 1 < edges.length; i += 2) {
          const a = points[edges[i]];
          const b = points[edges[i + 1]];
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  function drawContours(ctx, data, sampleW, sampleH, settings, outputW, outputH) {
    let min = Infinity;
    let max = -Infinity;
    for (const elevation of data) {
      min = Math.min(min, elevation);
      max = Math.max(max, elevation);
    }
    const span = max - min;
    if (span < 0.01) return { min, max, step: 0, count: 0 };
    if (!settings.drawContours) return { min, max, step: 0, count: 0, disabled: true };
    const step = settings.interval || NICE_INTERVALS.reduce((best, candidate) =>
      Math.abs(candidate - span / settings.levels) < Math.abs(best - span / settings.levels) ? candidate : best
    );
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    const scale = outputW / 3840;
    let count = 0;
    for (let level = start; level <= end + step * 0.5; level += step) {
      if (!(level > min && level < max)) continue;
      const isMajor = Math.abs(level / (step * 5) - Math.round(level / (step * 5))) < 1e-6;
      const color = isMajor ? settings.majorColor : settings.minorColor;
      const lineWidth = (isMajor ? settings.majorWidth : settings.minorWidth) * scale;
      contourSegments(ctx, data, sampleW, sampleH, level, color, lineWidth, outputW, outputH);
      count++;
    }
    return { min, max, step, count };
  }

  function drawGrid(ctx, width, height, settings) {
    const cell = settings.grid;
    const scale = width / 3840;
    const lineWidth = Math.max(0.5, settings.gridWidth * scale);
    const half = Math.max(2, Math.round(cell / 12));
    const gap = Math.max(2, cell * 30 / 288);
    let dashCount = 3;
    const distance = cell - 2 * half;
    let dash = (distance - (dashCount + 1) * gap) / dashCount;
    if (dash < 4) {
      dashCount = 1;
      dash = distance - 2 * gap;
    }
    const xs = [];
    const ys = [];
    for (let x = Math.floor(width / 2) % cell; x < width; x += cell) xs.push(x);
    for (let y = Math.floor(height / 2) % cell; y < height; y += cell) ys.push(y);
    for (let x = Math.floor(width / 2) % cell - cell; x >= 0; x -= cell) xs.unshift(x);
    for (let y = Math.floor(height / 2) % cell - cell; y >= 0; y -= cell) ys.unshift(y);
    ctx.strokeStyle = colorWithOpacity(settings.gridColor, settings.gridOpacity);
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "butt";
    function segment(a, b, fixed, horizontal) {
      const length = b - a;
      const count = Math.max(1, Math.min(dashCount, Math.floor((length - gap) / Math.max(1, dash + gap))));
      const actualDash = (length - (count + 1) * gap) / count;
      for (let i = 0; i < count; i++) {
        const start = a + gap + i * (actualDash + gap);
        const end = start + actualDash;
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(start, fixed); ctx.lineTo(end, fixed); }
        else { ctx.moveTo(fixed, start); ctx.lineTo(fixed, end); }
        ctx.stroke();
      }
    }
    for (const y of ys) for (let i = 0; i < xs.length - 1; i++) segment(xs[i] + half, xs[i + 1] - half, y, true);
    for (const x of xs) for (let i = 0; i < ys.length - 1; i++) segment(ys[i] + half, ys[i + 1] - half, x, false);
    ctx.lineWidth = lineWidth;
    for (const y of ys) {
      for (const x of xs) {
        ctx.beginPath();
        ctx.moveTo(x - half, y);
        ctx.lineTo(x + half, y);
        ctx.moveTo(x, y - half);
        ctx.lineTo(x, y + half);
        ctx.stroke();
      }
    }
  }

  function getSettings() {
    const values = new FormData(form);
    const resolution = Number(values.get("resolution"));
    return validate({
      easting: Number(values.get("easting")),
      northing: Number(values.get("northing")),
      zone: Number(values.get("zone")),
      hemisphere: values.get("hemisphere"),
      datum: values.get("datum"),
      widthKm: Number(values.get("widthKm")),
      levels: Number(values.get("levels")),
      smooth: Number(values.get("smooth")),
      interval: values.get("interval") ? Number(values.get("interval")) : null,
      width: resolution,
      height: resolution * 9 / 16,
      drawContours: values.has("drawContours"),
      minorColor: values.get("minorColor") || DEFAULT_STYLE.minor,
      minorWidth: Number(values.get("minorWidth")),
      majorColor: values.get("majorColor") || DEFAULT_STYLE.major,
      majorWidth: Number(values.get("majorWidth")),
      backgroundColor: values.get("backgroundColor") || DEFAULT_STYLE.background,
      transparentBackground: values.has("transparentBackground"),
      drawGrid: values.has("drawGrid"),
      gridColor: values.get("gridColor") || DEFAULT_STYLE.grid,
      gridOpacity: Number(values.get("gridOpacity")),
      grid: Number(values.get("gridPx")),
      gridWidth: Number(values.get("gridWidth"))
    });
  }

  async function generate(settings) {
    const widthM = settings.widthKm * 1000;
    const heightM = widthM * settings.height / settings.width;
    const center = utmToLatLon(settings.easting, settings.northing, settings.zone, settings.hemisphere, settings.datum);
    const zoom = chooseZoom(widthM, center.latitude);
    const sampleW = settings.width === 3840 ? 1200 : 800;
    const sampleH = Math.round(sampleW * settings.height / settings.width);
    const corners = [
      utmToLatLon(settings.easting - widthM / 2, settings.northing - heightM / 2, settings.zone, settings.hemisphere, settings.datum),
      utmToLatLon(settings.easting + widthM / 2, settings.northing + heightM / 2, settings.zone, settings.hemisphere, settings.datum)
    ].map(({ latitude, longitude }) => mercatorTile(latitude, longitude, zoom));
    const n = 2 ** zoom;
    const minX = Math.floor(Math.min(corners[0][0], corners[1][0]));
    const maxX = Math.floor(Math.max(corners[0][0], corners[1][0]));
    const minY = Math.max(0, Math.floor(Math.min(corners[0][1], corners[1][1])));
    const maxY = Math.min(n - 1, Math.floor(Math.max(corners[0][1], corners[1][1])));
    const tiles = await loadTiles(zoom, { minX, maxX, minY, maxY });
    setProgress("Calculando el relieve…", `${sampleW.toLocaleString("es-ES")} × ${sampleH.toLocaleString("es-ES")} muestras`);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const raw = sampleElevation(settings, tiles, zoom, sampleW, sampleH, widthM, heightM);
    const elevation = smoothGrid(raw, sampleW, sampleH, settings.smooth);
    const canvas = document.createElement("canvas");
    canvas.width = settings.width;
    canvas.height = settings.height;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!settings.transparentBackground) {
      ctx.fillStyle = settings.backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const stats = drawContours(ctx, elevation, sampleW, sampleH, settings, canvas.width, canvas.height);
    if (settings.drawGrid) drawGrid(ctx, canvas.width, canvas.height, settings);
    return { canvas, stats, zoom };
  }

  function canvasToBlob(canvas, transparent) {
    return new Promise((resolve, reject) => {
      const format = transparent ? "image/png" : "image/jpeg";
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("El navegador no pudo exportar la imagen.")), format, 0.95);
    });
  }

  function updateOptionStates() {
    const contoursEnabled = form.elements.drawContours.checked;
    const gridEnabled = form.elements.drawGrid.checked;
    for (const control of document.querySelectorAll("#contour-options input")) control.disabled = !contoursEnabled;
    for (const control of document.querySelectorAll("#grid-options input")) control.disabled = !gridEnabled;
    form.elements.backgroundColor.disabled = form.elements.transparentBackground.checked;
    if (currentImageIsTransparent === null) {
      previewFrame.classList.toggle("transparent-preview", form.elements.transparentBackground.checked);
    }
  }

  form.addEventListener("input", event => {
    if (event.target.name === "gridOpacity") {
      document.querySelector("#grid-opacity-value").value = `${event.target.value} %`;
      document.querySelector("#grid-opacity-value").textContent = `${event.target.value} %`;
    }
    if (event.target.name === "gridPx") event.target.dataset.customized = "true";
    if (PRESET_FIELDS.has(event.target.name)) clearPresetSelection();
  });

  form.addEventListener("change", event => {
    if (event.target.name === "resolution" && !form.elements.gridPx.dataset.customized) {
      form.elements.gridPx.value = Math.round(Number(event.target.value) * 0.075);
    }
    if (PRESET_FIELDS.has(event.target.name)) clearPresetSelection();
    if (["easting", "northing", "zone", "hemisphere", "datum"].includes(event.target.name)) {
      syncMapFromCoordinates();
    }
    resolutionBadge.textContent = `${Number(form.elements.resolution.value)} × ${Number(form.elements.resolution.value) * 9 / 16}`;
    updateOptionStates();
  });
  populateUtmZones();
  initializeMap();
  for (const presetButton of presetButtons) {
    presetButton.addEventListener("click", () => applyPreset(presetButton.dataset.preset));
  }
  updateOptionStates();

  form.addEventListener("submit", async event => {
    event.preventDefault();
    errorMessage.hidden = true;
    downloadButton.hidden = true;
    button.disabled = true;
    button.querySelector(".button-label").textContent = "Generando…";
    placeholder.hidden = true;
    overlay.hidden = false;
    preview.hidden = true;
    try {
      const settings = getSettings();
      resolutionBadge.textContent = `${settings.width} × ${settings.height}`;
      const result = await generate(settings);
      setProgress("Preparando descarga…", "Guardando tu fondo en alta calidad.");
      const blob = await canvasToBlob(result.canvas, settings.transparentBackground);
      const nextUrl = URL.createObjectURL(blob);
      if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
      currentImageUrl = nextUrl;
      preview.src = nextUrl;
      preview.hidden = false;
      placeholder.hidden = true;
      currentImageIsTransparent = settings.transparentBackground;
      previewFrame.classList.toggle("transparent-preview", currentImageIsTransparent);
      downloadButton.href = nextUrl;
      const extension = settings.transparentBackground ? "png" : "jpg";
      downloadButton.download = `topology-utm-${settings.zone}${settings.hemisphere}_${Math.round(settings.easting)}_${Math.round(settings.northing)}.${extension}`;
      downloadButton.hidden = false;
      downloadButton.textContent = `Descargar ${extension.toUpperCase()}`;
      const summary = settings.drawContours
        ? result.stats.count
          ? `Relieve ${Math.round(result.stats.min)}–${Math.round(result.stats.max)} m · Curvas cada ${result.stats.step} m`
          : "Terreno prácticamente plano"
        : "Curvas de nivel desactivadas";
      resultSummary.textContent = [
        summary,
        settings.drawGrid ? "Rejilla activa" : "Rejilla desactivada",
        settings.transparentBackground ? "Fondo transparente · PNG" : ""
      ].filter(Boolean).join(" · ");
    } catch (error) {
      placeholder.hidden = Boolean(currentImageUrl);
      preview.hidden = !currentImageUrl;
      errorMessage.textContent = error instanceof Error ? error.message : "Ha ocurrido un error inesperado al generar la imagen.";
      errorMessage.hidden = false;
    } finally {
      overlay.hidden = true;
      button.disabled = false;
      button.querySelector(".button-label").textContent = "Generar fondo";
    }
  });
})();
