#!/usr/bin/env python3
"""
Generador de fondo de pantalla estilo Kali Topology Dracula Dark
centrado en unas coordenadas UTM reales (sin logotipo y con cuadrícula cuadrada).
CREADO POR: av4sin
Licencia MIT (Revisar adjunto)
"""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import io
import math
import os
import sys
import urllib.error
import urllib.request

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
import numpy as np
from PIL import Image, ImageDraw
from pyproj import CRS, Transformer
from scipy.ndimage import gaussian_filter, map_coordinates

EARTH_RADIUS = 6378137.0
WORLD_HALF = math.pi * EARTH_RADIUS
TILE_SIZE = 256
TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
DEFAULT_REF_NAME = "kali-topology-dracula-dark-3840x2160.jpg"

# Valores de respaldo fieles al estilo visual del fondo original
DEFAULT_WIDTH = 3840
DEFAULT_HEIGHT = 2160
DEFAULT_FORMAT = "JPEG"
DEFAULT_BG_RGB = (49, 53, 67)        # #313543
DEFAULT_MINOR_RGB = (95, 100, 117)   # #5f6475
DEFAULT_MAJOR_RGB = (140, 146, 166)  # #8c92a6
DEFAULT_GRID_RGBA = (188, 194, 212, 92)

NICE_INTERVALS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]

FORMAT_TO_EXT = {
    "JPEG": ".jpg",
    "PNG": ".png",
    "WEBP": ".webp",
    "BMP": ".bmp",
    "TIFF": ".tif",
}

EXT_TO_FORMAT = {
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".png": "PNG",
    ".webp": "WEBP",
    ".bmp": "BMP",
    ".tif": "TIFF",
    ".tiff": "TIFF",
}


def rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{int(rgb[0]):02x}{int(rgb[1]):02x}{int(rgb[2]):02x}"


def ensure_min_contrast(rgb: np.ndarray, bg_rgb: np.ndarray, min_delta: float) -> tuple[int, int, int]:
    bg_lum = float(0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2])
    cur_lum = float(0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2])
    if cur_lum - bg_lum < min_delta:
        out = np.clip(bg_rgb + (min_delta / max(cur_lum - bg_lum, 1.0)) * (rgb - bg_rgb), 0, 255)
        if float(0.299 * out[0] + 0.587 * out[1] + 0.114 * out[2]) - bg_lum < min_delta * 0.8:
            out = np.clip(bg_rgb + min_delta, 0, 255)
        return tuple(int(round(c)) for c in out)
    return tuple(int(round(c)) for c in np.clip(rgb, 0, 255))


def extract_reference_style(ref_path: str) -> dict:
    """Extrae dimensiones, formato y paleta de la imagen original (sin copiar el logotipo)."""
    with Image.open(ref_path) as raw:
        ref_format = raw.format or EXT_TO_FORMAT.get(os.path.splitext(ref_path)[1].lower(), DEFAULT_FORMAT)
        ref_rgb_img = raw.convert("RGB")
        width, height = ref_rgb_img.size
        arr = np.asarray(ref_rgb_img, dtype=np.float32)

    lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    # Se excluye la zona del logotipo original únicamente para no sesgar el muestreo de color
    non_logo_mask = np.ones((height, width), dtype=bool)
    non_logo_mask[int(height * 0.75):, int(width * 0.40):int(width * 0.60)] = False
    bg_samples_lum = lum[non_logo_mask]
    bg_samples_rgb = arr[non_logo_mask]

    # Color dominante de fondo (pico del histograma de luminancia oscura)
    hist, edges = np.histogram(bg_samples_lum, bins=120, range=(0, 120))
    peak_idx = int(np.argmax(hist))
    peak_lum = 0.5 * (edges[peak_idx] + edges[peak_idx + 1])
    bg_cluster = bg_samples_rgb[np.abs(bg_samples_lum - peak_lum) <= 4.0]
    bg_rgb_arr = np.median(bg_cluster, axis=0) if len(bg_cluster) else np.array(DEFAULT_BG_RGB, dtype=np.float32)
    bg_lum = float(0.299 * bg_rgb_arr[0] + 0.587 * bg_rgb_arr[1] + 0.114 * bg_rgb_arr[2])

    # Tonos de curvas secundarias y maestras
    line_mask = (bg_samples_lum >= bg_lum + 14.0) & (bg_samples_lum <= bg_lum + 115.0)
    line_lums = bg_samples_lum[line_mask]
    line_rgbs = bg_samples_rgb[line_mask]

    if len(line_lums) > 200:
        p_minor = float(np.percentile(line_lums, 60))
        p_major = float(np.percentile(line_lums, 94))
        minor_cluster = line_rgbs[np.abs(line_lums - p_minor) <= 6.0]
        major_cluster = line_rgbs[np.abs(line_lums - p_major) <= 8.0]
        minor_rgb_arr = np.median(minor_cluster, axis=0) if len(minor_cluster) else np.array(DEFAULT_MINOR_RGB)
        major_rgb_arr = np.median(major_cluster, axis=0) if len(major_cluster) else np.array(DEFAULT_MAJOR_RGB)
    else:
        minor_rgb_arr = np.array(DEFAULT_MINOR_RGB, dtype=np.float32)
        major_rgb_arr = np.array(DEFAULT_MAJOR_RGB, dtype=np.float32)

    bg_rgb = tuple(int(round(c)) for c in np.clip(bg_rgb_arr, 0, 255))
    minor_rgb = ensure_min_contrast(minor_rgb_arr, bg_rgb_arr, 32.0)
    major_rgb = ensure_min_contrast(major_rgb_arr, bg_rgb_arr, 68.0)

    return {
        "width": width,
        "height": height,
        "format": ref_format,
        "bg_rgb": bg_rgb,
        "minor_rgb": minor_rgb,
        "major_rgb": major_rgb,
        "grid_rgba": DEFAULT_GRID_RGBA,
    }


def default_style() -> dict:
    return {
        "width": DEFAULT_WIDTH,
        "height": DEFAULT_HEIGHT,
        "format": DEFAULT_FORMAT,
        "bg_rgb": DEFAULT_BG_RGB,
        "minor_rgb": DEFAULT_MINOR_RGB,
        "major_rgb": DEFAULT_MAJOR_RGB,
        "grid_rgba": DEFAULT_GRID_RGBA,
    }


def prompt_float(label: str, min_val: float, max_val: float) -> float:
    while True:
        raw = input(label).strip().replace(",", ".")
        try:
            val = float(raw)
        except ValueError:
            print("  Valor no válido. Introduce un número.")
            continue
        if not (min_val <= val <= max_val):
            print(f"  Valor fuera de rango ({min_val:g} – {max_val:g}).")
            continue
        return val


def prompt_utm_point() -> tuple[float, float, int, str, str]:
    print("=== Coordenadas UTM del punto central ===")
    easting = prompt_float("Coordenada Este (X) en metros [ej. 443000]: ", 50000.0, 950000.0)
    northing = prompt_float("Coordenada Norte (Y) en metros [ej. 4688000]: ", 0.0, 10000000.0)

    while True:
        raw_zone = input("Huso / Zona UTM (1-60) [por defecto 30]: ").strip()
        if not raw_zone:
            zone = 30
            break
        if raw_zone.isdigit() and 1 <= int(raw_zone) <= 60:
            zone = int(raw_zone)
            break
        print("  Introduce un número entero entre 1 y 60.")

    while True:
        raw_hem = input("Hemisferio (N/S) [por defecto N]: ").strip().upper()
        if not raw_hem:
            hem = "N"
            break
        if raw_hem in ("N", "S"):
            hem = raw_hem
            break
        print("  Introduce N o S.")

    datum = "WGS84"
    if hem == "N" and 28 <= zone <= 38:
        raw_datum = input("Datum (1=WGS84, 2=ETRS89) [por defecto 1]: ").strip()
        if raw_datum == "2":
            datum = "ETRS89"

    return easting, northing, zone, hem, datum


def build_utm_crs(zone: int, hem: str, datum: str) -> CRS:
    if datum == "ETRS89" and hem == "N" and 28 <= zone <= 38:
        epsg = 25800 + zone
    else:
        epsg = (32600 if hem == "N" else 32700) + zone
    return CRS.from_epsg(epsg)


def mercator_to_tile_xy(mx: np.ndarray, my: np.ndarray, zoom: int) -> tuple[np.ndarray, np.ndarray]:
    n = 2.0 ** zoom
    tx = (mx + WORLD_HALF) / (2.0 * WORLD_HALF) * n
    ty = (WORLD_HALF - my) / (2.0 * WORLD_HALF) * n
    return tx, ty


def choose_zoom(mx: np.ndarray, my: np.ndarray, width_m: float, center_lat: float, target_samples: int = 1280, max_tiles: int = 64) -> int:
    cos_lat = max(0.1, math.cos(math.radians(center_lat)))
    desired_mpp = width_m / max(target_samples, 1)
    zoom = int(round(math.log2(156543.033928 * cos_lat / max(desired_mpp, 1e-3))))
    zoom = max(6, min(14, zoom))

    while zoom > 6:
        tx, ty = mercator_to_tile_xy(mx, my, zoom)
        nx = int(math.floor(tx.max())) - int(math.floor(tx.min())) + 1
        ny = int(math.floor(ty.max())) - int(math.floor(ty.min())) + 1
        if nx * ny <= max_tiles:
            break
        zoom -= 1
    return zoom


def download_terrarium_tile(z: int, x: int, y: int) -> tuple[int, int, np.ndarray]:
    n = 2 ** z
    url_x = x % n
    url = TERRARIUM_URL.format(z=z, x=url_x, y=y)
    req = urllib.request.Request(url, headers={"User-Agent": "kali-topology-utm/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return x, y, np.zeros((TILE_SIZE, TILE_SIZE), dtype=np.float32)
        raise

    with Image.open(io.BytesIO(data)) as img:
        rgb = np.asarray(img.convert("RGB"), dtype=np.float32)
    elev = (rgb[:, :, 0] * 256.0 + rgb[:, :, 1] + rgb[:, :, 2] / 256.0) - 32768.0
    return x, y, elev


def fetch_elevation_online(
    easting: float,
    northing: float,
    utm_crs: CRS,
    width_m: float,
    height_m: float,
    sample_w: int,
    sample_h: int,
) -> np.ndarray:
    half_w = width_m / 2.0
    half_h = height_m / 2.0
    xs = np.linspace(easting - half_w, easting + half_w, sample_w)
    ys = np.linspace(northing - half_h, northing + half_h, sample_h)
    xx, yy = np.meshgrid(xs, ys)

    to_wgs = Transformer.from_crs(utm_crs, "EPSG:4326", always_xy=True)
    _, center_lat = to_wgs.transform(easting, northing)

    to_merc = Transformer.from_crs(utm_crs, "EPSG:3857", always_xy=True)
    mx, my = to_merc.transform(xx, yy)

    zoom = choose_zoom(mx, my, width_m, center_lat)
    xtile_f, ytile_f = mercator_to_tile_xy(mx, my, zoom)

    n = 2 ** zoom
    x_min = int(math.floor(xtile_f.min()))
    x_max = int(math.floor(xtile_f.max()))
    y_min = max(0, int(math.floor(ytile_f.min())))
    y_max = min(n - 1, int(math.floor(ytile_f.max())))

    tiles = [(tx, ty) for ty in range(y_min, y_max + 1) for tx in range(x_min, x_max + 1)]
    print(f"Descargando {len(tiles)} teselas de elevación (zoom {zoom}) desde AWS Terrain Tiles...")

    mosaic = np.zeros(((y_max - y_min + 1) * TILE_SIZE, (x_max - x_min + 1) * TILE_SIZE), dtype=np.float32)
    errors = []

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(download_terrarium_tile, zoom, tx, ty): (tx, ty) for tx, ty in tiles}
        for fut in as_completed(futures):
            try:
                tx, ty, tile_arr = fut.result()
                rx = tx - x_min
                ry = ty - y_min
                mosaic[ry * TILE_SIZE:(ry + 1) * TILE_SIZE, rx * TILE_SIZE:(rx + 1) * TILE_SIZE] = tile_arr
            except Exception as exc:
                errors.append(f"{futures[fut]}: {exc}")

    if errors:
        if len(errors) == len(tiles):
            raise RuntimeError(
                "No se pudieron descargar los datos de elevación. Verifica la conexión a internet "
                "o usa un GeoTIFF local con --dem.\nPrimer error: " + errors[0]
            )
        print(f"Aviso: fallaron {len(errors)}/{len(tiles)} teselas; se rellena con 0 m en esos bloques.")

    mosaic_px = (xtile_f - x_min) * TILE_SIZE - 0.5
    mosaic_py = (ytile_f - y_min) * TILE_SIZE - 0.5
    return map_coordinates(mosaic, [mosaic_py, mosaic_px], order=1, mode="nearest")


def read_elevation_local_dem(
    dem_path: str,
    dem_epsg: str | None,
    easting: float,
    northing: float,
    utm_crs: CRS,
    width_m: float,
    height_m: float,
    sample_w: int,
    sample_h: int,
) -> np.ndarray:
    try:
        import rasterio
        from rasterio.windows import Window, from_bounds
    except ImportError as exc:
        raise RuntimeError("Para usar --dem necesitas instalar rasterio: pip install rasterio") from exc

    half_w = width_m / 2.0
    half_h = height_m / 2.0
    xs = np.linspace(easting - half_w, easting + half_w, sample_w)
    ys = np.linspace(northing - half_h, northing + half_h, sample_h)
    xx, yy = np.meshgrid(xs, ys)

    with rasterio.open(dem_path) as src:
        dem_crs = CRS.from_user_input(dem_epsg) if dem_epsg else src.crs
        if dem_crs is None:
            raise RuntimeError("El archivo GeoTIFF no tiene CRS definido. Indica uno con --dem-epsg (ej. EPSG:25830).")

        transformer = Transformer.from_crs(utm_crs, dem_crs, always_xy=True)
        dx, dy = transformer.transform(xx, yy)

        win = from_bounds(float(dx.min()), float(dy.min()), float(dx.max()), float(dy.max()), transform=src.transform)
        win = Window(win.col_off - 4, win.row_off - 4, win.width + 8, win.height + 8)
        win = win.round_offsets().round_lengths().intersection(Window(0, 0, src.width, src.height))
        if win.width <= 0 or win.height <= 0:
            raise RuntimeError("El punto UTM indicado queda fuera de la cobertura del archivo GeoTIFF.")

        data = src.read(1, window=win).astype(np.float32)
        if src.nodata is not None:
            data[data == src.nodata] = np.nan
        if np.all(np.isnan(data)):
            raise RuntimeError("La zona solicitada contiene únicamente valores sin dato (nodata).")
        if np.any(np.isnan(data)):
            data = np.where(np.isnan(data), float(np.nanmedian(data)), data)

        inv = ~src.window_transform(win)
        col_f = inv.a * dx + inv.b * dy + inv.c
        row_f = inv.d * dx + inv.e * dy + inv.f

    return map_coordinates(data, [row_f - 0.5, col_f - 0.5], order=1, mode="nearest")


def choose_contour_interval(elev_min: float, elev_max: float, target_levels: int) -> float:
    span = max(elev_max - elev_min, 1.0)
    raw = span / max(target_levels, 1)
    return float(min(NICE_INTERVALS, key=lambda s: abs(s - raw)))


def render_contours_image(
    elev: np.ndarray,
    easting: float,
    northing: float,
    width_m: float,
    height_m: float,
    style: dict,
    target_levels: int,
    interval: float | None,
    smooth_sigma: float,
) -> Image.Image:
    width = style["width"]
    height = style["height"]
    bg_hex = rgb_to_hex(style["bg_rgb"])
    minor_hex = rgb_to_hex(style["minor_rgb"])
    major_hex = rgb_to_hex(style["major_rgb"])

    if smooth_sigma > 0:
        elev_smooth = gaussian_filter(elev.astype(np.float64), sigma=smooth_sigma)
    else:
        elev_smooth = elev.astype(np.float64)

    elev_min = float(np.min(elev_smooth))
    elev_max = float(np.max(elev_smooth))
    span = elev_max - elev_min

    dpi = 100
    fig = Figure(figsize=(width / dpi, height / dpi), dpi=dpi, facecolor=bg_hex)
    canvas = FigureCanvasAgg(fig)
    ax = fig.add_axes([0.0, 0.0, 1.0, 1.0], facecolor=bg_hex)
    ax.set_axis_off()
    ax.margins(0)

    half_w = width_m / 2.0
    half_h = height_m / 2.0
    ax.set_xlim(easting - half_w, easting + half_w)
    ax.set_ylim(northing - half_h, northing + half_h)

    if span < 1e-2:
        print(f"Aviso: el terreno es prácticamente plano ({elev_min:.1f} m); no se trazaron curvas de nivel.")
    else:
        step = float(interval) if interval and interval > 0 else choose_contour_interval(elev_min, elev_max, target_levels)
        start = math.floor(elev_min / step) * step
        end = math.ceil(elev_max / step) * step
        all_levels = np.arange(start, end + step * 0.5, step)
        all_levels = all_levels[(all_levels > elev_min) & (all_levels < elev_max)]

        if len(all_levels) > 0:
            major_step = step * 5.0
            ratio = all_levels / major_step
            is_major = np.isclose(ratio - np.round(ratio), 0.0, atol=1e-6)
            minor_levels = all_levels[~is_major]
            major_levels = all_levels[is_major]

            scale = width / 3840.0
            sample_h, sample_w = elev_smooth.shape
            xs = np.linspace(easting - half_w, easting + half_w, sample_w)
            ys = np.linspace(northing - half_h, northing + half_h, sample_h)

            if len(minor_levels) > 0:
                ax.contour(
                    xs,
                    ys,
                    elev_smooth,
                    levels=minor_levels,
                    colors=[minor_hex],
                    linewidths=1.6 * scale,
                    linestyles="solid",
                    antialiased=True,
                )
            if len(major_levels) > 0:
                ax.contour(
                    xs,
                    ys,
                    elev_smooth,
                    levels=major_levels,
                    colors=[major_hex],
                    linewidths=2.25 * scale,
                    linestyles="solid",
                    antialiased=True,
                )
            print(
                f"Relieve: {elev_min:.0f} m – {elev_max:.0f} m | "
                f"Equidistancia: {step:g} m ({len(all_levels)} niveles; maestras cada {major_step:g} m)"
            )

    canvas.draw()
    rgba = np.asarray(canvas.buffer_rgba())
    img = Image.fromarray(rgba, mode="RGBA")
    if img.size != (width, height):
        img = img.resize((width, height), Image.Resampling.LANCZOS)
    return img


def draw_dashed_grid(
    base_rgba: Image.Image,
    color_rgba: tuple[int, int, int, int],
    cell_px: int | None = None,
) -> Image.Image:
    """Dibuja una cuadrícula estrictamente cuadrada con cruces '+' centrada en el punto UTM."""
    w, h = base_rgba.size
    sx = w / 3840.0
    line_w = max(1, round(3 * sx))

    # Mismo paso en X e Y (en 3840x2160 son celdas cuadradas exactas de 288x288 px)
    step = int(cell_px) if cell_px and cell_px > 0 else max(32, round(w * 0.075))
    cross_half = max(2, round(step / 12.0))
    gap_f = max(2.0, step * 30.0 / 288.0)

    dist = step - 2 * cross_half
    n_dashes = 3
    dash_f = (dist - (n_dashes + 1) * gap_f) / n_dashes
    if dash_f < 4.0:
        n_dashes = 1
        dash_f = dist - 2 * gap_f

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    cx0 = w // 2
    cy0 = h // 2
    kx_max = cx0 // step
    ky_max = cy0 // step
    x_positions = [cx0 + k * step for k in range(-kx_max, kx_max + 1)]
    y_positions = [cy0 + k * step for k in range(-ky_max, ky_max + 1)]

    def draw_inner_dashes(a: int, fixed: int, horizontal: bool) -> None:
        if dash_f <= 1.0:
            return
        for k in range(n_dashes):
            s = round(a + gap_f + k * (dash_f + gap_f))
            e = round(a + gap_f + k * (dash_f + gap_f) + dash_f)
            if e > s:
                coords = [(s, fixed), (e, fixed)] if horizontal else [(fixed, s), (fixed, e)]
                draw.line(coords, fill=color_rgba, width=line_w)

    def draw_ray(edge: int, step_dir: int, limit: int, fixed: int, horizontal: bool) -> None:
        if dash_f <= 1.0:
            return
        cursor = edge + step_dir * gap_f
        while (step_dir < 0 and cursor > 0) or (step_dir > 0 and cursor < limit - 1):
            s_f = cursor
            e_f = cursor + step_dir * dash_f
            lo = max(0, round(min(s_f, e_f)))
            hi = min(limit - 1, round(max(s_f, e_f)))
            if hi > lo:
                coords = [(lo, fixed), (hi, fixed)] if horizontal else [(fixed, lo), (fixed, hi)]
                draw.line(coords, fill=color_rgba, width=line_w)
            cursor += step_dir * (dash_f + gap_f)

    # Trazos horizontales
    for py in y_positions:
        if not (0 <= py < h):
            continue
        if x_positions[0] > 0:
            draw_ray(x_positions[0] - cross_half, -1, w, py, horizontal=True)
        for i in range(len(x_positions) - 1):
            draw_inner_dashes(x_positions[i] + cross_half, py, horizontal=True)
        if x_positions[-1] < w - 1:
            draw_ray(x_positions[-1] + cross_half, 1, w, py, horizontal=True)

    # Trazos verticales (idéntico patrón de trazos y huecos que en horizontal)
    for px in x_positions:
        if not (0 <= px < w):
            continue
        if y_positions[0] > 0:
            draw_ray(y_positions[0] - cross_half, -1, h, px, horizontal=False)
        for j in range(len(y_positions) - 1):
            draw_inner_dashes(y_positions[j] + cross_half, px, horizontal=False)
        if y_positions[-1] < h - 1:
            draw_ray(y_positions[-1] + cross_half, 1, h, px, horizontal=False)

    # Cruces '+' en todas las intersecciones
    for py in y_positions:
        if not (0 <= py < h):
            continue
        for px in x_positions:
            if not (0 <= px < w):
                continue
            draw.line([(px - cross_half, py), (px + cross_half, py)], fill=color_rgba, width=line_w)
            draw.line([(px, py - cross_half), (px, py + cross_half)], fill=color_rgba, width=line_w)

    return Image.alpha_composite(base_rgba, overlay)


def resolve_output_path(output_arg: str, target_format: str, zone: int, hem: str, easting: float, northing: float) -> str:
    ext = FORMAT_TO_EXT.get(target_format.upper(), ".jpg")
    if os.path.isdir(output_arg) or output_arg.endswith(os.sep):
        filename = f"topology-utm-{zone}{hem}_{round(easting)}_{round(northing)}{ext}"
        return os.path.join(output_arg, filename)
    _, cur_ext = os.path.splitext(output_arg)
    if not cur_ext:
        return output_arg + ext
    return output_arg


def find_default_ref() -> str | None:
    candidates = [
        DEFAULT_REF_NAME,
        os.path.join(os.path.dirname(os.path.abspath(__file__)), DEFAULT_REF_NAME),
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Genera un fondo topográfico Dracula Dark con relieve real centrado en un punto UTM."
    )
    parser.add_argument(
        "salida",
        help="Ruta del archivo o carpeta de salida donde se guardará la imagen generada.",
    )
    parser.add_argument(
        "--ref",
        default=None,
        help=f"Imagen de referencia (por defecto busca '{DEFAULT_REF_NAME}' en la carpeta actual).",
    )
    parser.add_argument(
        "--width-km",
        type=float,
        default=14.0,
        help="Anchura real cubierta en kilómetros (por defecto: 14.0 km).",
    )
    parser.add_argument(
        "--levels",
        type=int,
        default=28,
        help="Número aproximado de niveles de curvas si no se fija --interval (por defecto: 28).",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=None,
        help="Equidistancia fija en metros entre curvas de nivel (anula --levels).",
    )
    parser.add_argument(
        "--smooth",
        type=float,
        default=2.5,
        help="Suavizado gaussiano del terreno para curvas fluidas (por defecto: 2.5).",
    )
    parser.add_argument(
        "--grid-px",
        type=int,
        default=None,
        help="Tamaño en píxeles del lado de cada celda cuadrada (por defecto: ~7.5 %% del ancho; 288 px en 4K).",
    )
    parser.add_argument(
        "--dem",
        default=None,
        help="Archivo GeoTIFF local (ej. MDT05/MDT25 del IGN) en lugar de descargar teselas online.",
    )
    parser.add_argument(
        "--dem-epsg",
        default=None,
        help="CRS del GeoTIFF local si no lo incluye en metadatos (ej. EPSG:25830).",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.width_km <= 0:
        sys.exit("Error: --width-km debe ser mayor que 0.")
    if args.grid_px is not None and args.grid_px < 32:
        sys.exit("Error: --grid-px debe ser al menos 32 píxeles.")

    ref_path = args.ref or find_default_ref()
    if ref_path:
        if not os.path.isfile(ref_path):
            sys.exit(f"Error: no se encuentra la imagen de referencia: {ref_path}")
        print(f"Usando referencia de estilo: {ref_path}")
        style = extract_reference_style(ref_path)
    else:
        print(
            f"Aviso: no se indicó ni se encontró '{DEFAULT_REF_NAME}'; "
            "se usan dimensiones (3840x2160), formato (JPEG) y estilo equivalentes."
        )
        style = default_style()

    width = style["width"]
    height = style["height"]
    target_format = style["format"]

    try:
        easting, northing, zone, hem, datum = prompt_utm_point()
    except (KeyboardInterrupt, EOFError):
        print("\nOperación cancelada.")
        sys.exit(1)

    utm_crs = build_utm_crs(zone, hem, datum)
    width_m = args.width_km * 1000.0
    height_m = width_m * (height / width)
    sample_w = min(1600, max(640, width // 2))
    sample_h = max(360, round(sample_w * height / width))

    print(
        f"Generando relieve de {args.width_km:.2f} × {height_m / 1000.0:.2f} km "
        f"centrado en {easting:.1f} E, {northing:.1f} N ({utm_crs.name})..."
    )

    if args.dem:
        elev = read_elevation_local_dem(
            args.dem, args.dem_epsg, easting, northing, utm_crs, width_m, height_m, sample_w, sample_h
        )
    else:
        elev = fetch_elevation_online(easting, northing, utm_crs, width_m, height_m, sample_w, sample_h)

    img = render_contours_image(
        elev,
        easting,
        northing,
        width_m,
        height_m,
        style,
        target_levels=args.levels,
        interval=args.interval,
        smooth_sigma=args.smooth,
    )
    img = draw_dashed_grid(img, style["grid_rgba"], cell_px=args.grid_px)

    out_path = resolve_output_path(args.salida, target_format, zone, hem, easting, northing)
    parent = os.path.dirname(os.path.abspath(out_path))
    if parent:
        os.makedirs(parent, exist_ok=True)

    final_rgb = img.convert("RGB")
    save_kwargs = {}
    if target_format.upper() == "JPEG":
        save_kwargs = {"quality": 95, "subsampling": 0}
    elif target_format.upper() == "PNG":
        save_kwargs = {"optimize": True}

    final_rgb.save(out_path, format=target_format, **save_kwargs)
    print(f"Imagen guardada correctamente en: {out_path} ({width}x{height}, {target_format})")


if __name__ == "__main__":
    main()
