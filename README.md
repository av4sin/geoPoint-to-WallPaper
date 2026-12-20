# geoPoint-to-WallPaper

A Python script that generates **Dracula Dark** topographic wallpapers from real-world terrain data, placing your chosen **UTM coordinates** at the exact center of the image.

Inspired by the color palette, dual-contrast contour lines, and dashed `+` grid of `kali-topology-dracula-dark-3840x2160.jpg`, featuring a clean **logo-free layout** (no text or bounding box) and a **strictly square grid** centered on the target point.

## Features

- **Real terrain centered on UTM:** Reprojects elevation data onto a true metric UTM grid (north-up, without Web Mercator distortion) with your target coordinate at the exact center pixel.
- **Dual elevation sources:**
  - Automatically downloads free global elevation tiles (**AWS Terrain Tiles**, Terrarium format) with no API key required.
  - Optionally loads local **GeoTIFF** DEM files (`--dem`), such as high-resolution regional datasets (`MDT05`/`MDT25`).
- **Reference-driven styling:** Pass a reference image with `--ref` (or keep `kali-topology-dracula-dark-3840x2160.jpg` in the same folder) to automatically extract its dimensions, format, and color palette (background, minor contours, and major contours). Falls back to matching `3840×2160` JPEG defaults if no reference is found.
- **Symmetric square grid:** Renders dashed grid lines with `+` intersections using equal horizontal and vertical pixel spacing, aligned so an intersection sits directly on the central point.
- **Flexible output path:** Accepts either a target file path or a destination directory.

## Web app (GitHub Pages)

The repository also includes a static web interface. It runs the terrain sampling and image generation in the visitor's browser, so visitors do not need to install Python or download an application. The browser fetches public AWS Terrain Tiles directly; coordinates and the generated image are not sent to this project's server. An internet connection is required.

The browser version exports 1920×1080 or 3840×2160 images, with palette and grid presets. It supports configurable background and contour colors, contour widths, and grid visibility, color, spacing, width, and opacity. Opaque backgrounds are saved as JPEG; transparent backgrounds are saved as PNG. An interactive OpenStreetMap map can set the center point and convert it to UTM coordinates; map tiles are credited on the page. The command-line version below remains available for local GeoTIFF files and reference-image styling.

## Requirements & Installation

Requires **Python 3.10+**.

```bash
git clone https://github.com/av4sin/geoPoint-to-WallPaper.git
cd geoPoint-to-WallPaper
pip install numpy scipy pillow pyproj matplotlib
```

*(Optional)* To read local GeoTIFF DEM files with `--dem`:

```bash
pip install rasterio
```

## Basic Usage

```bash
python3 main.py <output_path>
```

The script interactively prompts for:

1. **Easting (X)** in meters
2. **Northing (Y)** in meters
3. **UTM Zone** (`1–60`, default: `30`)
4. **Hemisphere** (`N`/`S`, default: `N`)
5. **Datum** (`WGS84` or `ETRS89`, prompted automatically for zones `28–38N`)

## Command-Line Options

| Argument | Description | Default |
| :--- | :--- | :--- |
| `salida` | Output file path or destination folder for the generated image. | *(Required)* |
| `--ref` | Reference image used to copy dimensions, format, and color palette. | Looks for `kali-topology-dracula-dark-3840x2160.jpg` |
| `--width-km` | Real-world width covered by the map (in kilometers). | `14.0` |
| `--levels` | Approximate number of contour levels when `--interval` is not set. | `28` |
| `--interval` | Fixed contour interval in meters (overrides `--levels`; major contours every 5×). | Auto |
| `--smooth` | Gaussian smoothing sigma applied to the elevation grid. | `2.5` |
| `--grid-px` | Side length of each square grid cell in pixels (minimum `32`). | ~7.5% of width (`288 px` at 4K) |
| `--dem` | Path to a local GeoTIFF DEM instead of downloading online tiles. | None |
| `--dem-epsg` | CRS of the local GeoTIFF if missing from its metadata (e.g., `EPSG:25830`). | File metadata |

## Examples

### 1. Non-interactive input
```bash
printf "398683\n4707964.8\n30\nN\n2\n" | python3 main.py \
  --ref reference.jpg \
  --width-km 16 \
  --smooth 2.5 \
  ./image-3840x2160.jpg
```

### 2. Custom contour spacing and exact square grid divisions

Set `--interval` to control contour density (e.g., minor lines every 5 m, major lines every 25 m) and `--grid-px 240` for an exact `16×9` square grid at `3840×2160`:

```bash
python3 main.py \
  --width-km 16 \
  --interval 5 \
  --grid-px 240 \
  ./output/
```

### 3. Maximum detail with a local GeoTIFF DEM

```bash
python3 main.py \
  --ref reference.jpg \
  --dem MDT05_hoja165.tif \
  --dem-epsg EPSG:25830 \
  --width-km 16 \
  --smooth 1.0 \
  ./image-mdt05.jpg
```

## Notes
- **Based on:** Kali wallpaper, not provided, I recommend downloading it from official sources.
- **Output format:** Saved images match the format of the reference image (JPEG uses `quality=95` and `subsampling=0` to avoid blurring thin lines on dark backgrounds; PNG uses `optimize=True`). To output a PNG, provide a PNG reference image or update the save block to follow the output file extension.
- **Datum offset:** Legacy coordinates derived from older datums (such as `ED50` in Spain) can show a slight shift (~100–200 m) relative to `ETRS89`/`WGS84`.
- **License:** MIT.
