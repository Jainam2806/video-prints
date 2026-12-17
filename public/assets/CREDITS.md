# Asset credits (all free to use)

- **Globe maps** (`earth_color.jpg`, `earth_normal.jpg`, `earth_height.png`, `earth_rough.jpg`): baked for this app from Sentinel-2 cloudless (EOX, CC BY-NC-SA 4.0) and AWS Terrain Tiles (land relief + ocean depth); polar caps from NASA imagery via the three.js examples. Clouds (`earth_clouds_soft.jpg`): softened from the three.js examples (MIT).
- **Ocean normal map** (`waternormals.jpg`), **Stork.glb**: three.js examples (MIT).
- **Rock PBR texture** (`Rock020_*`): ambientCG, CC0 (https://ambientcg.com), via pmndrs/market-assets.
- **Elevation** (runtime): Terrain Tiles on AWS (Mapzen/Tilezen; sources: SRTM, GMTED, GEBCO, USGS NED, etc.) — https://registry.opendata.aws/terrain-tiles/
- **Satellite imagery** (runtime): *Sentinel-2 cloudless* — https://s2maps.eu by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020), CC BY-NC-SA 4.0 (non-commercial use).
- **Place search** (runtime): OpenStreetMap Nominatim, © OpenStreetMap contributors.
- **Landmark 3D models** (runtime, cached on the phone): OpenStreetMap 3D Model Repository — https://3dmr.eu — models used are **CC0 1.0** (public domain), each geo-located by its author (many modelled from published dimensions + OpenStreetMap footprints by the 3dmr-landmarks project, https://github.com/ysimonx/3dmr-landmarks). Footprints © OpenStreetMap contributors (ODbL).
- **Chenab Bridge, waterfalls, summit flags, and the Indian landmarks** (India Gate, Golden Temple, Gateway of India, Qutub Minar, Charminar, Lotus Temple, Hawa Mahal, Victoria Memorial, Howrah Bridge, Meenakshi Temple): built procedurally in this app (`src/india.ts`) from published dimensions.
