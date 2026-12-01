# Changelog

All notable changes to socal-snowpack-sim are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The section for a version is
what appears on its GitHub release page.

## [Unreleased]

### Added

- The model is now an importable package, `socal_snowpack`, with every threshold in `params.toml`.
- An hourly version of the model with a layer stack, terrain shading and a snow-level uncertainty
  band, checked against the daily model over 30 simulated winters.
- The peak list and the terrain download are part of the package (`socal_snowpack.peaks`,
  `socal_snowpack.terrain`), so other projects can use them.
- A Baldy Bowl close-up on 3 m USGS terrain with a drawn slab release. It plays only when the model flags the
  headwall's slopes, and is labelled as a drawing, not a prediction.
- A computed run-out for the same release zone at 40, 80 and 120 cm, from AvaFrame's dense-flow model on a
  4.8 x 6 km grid. The flow is computed; the release is hypothetical.
- Findings for each peak: the days each problem shows up on its steep terrain in the three playable winters,
  how it ranks against the other peaks, and which slopes carry each problem. Click a day to go to it.
- Clicking a problem's row in the peak sidebar, or its name under a rose, goes to its next day.
- The three-ranges map can be explored freely: drag to move, zoom toward the pointer, and the terrain,
  satellite and topo sharpen to about 8 m wherever you look. The link keeps your place.
- Optional trails and roads on every map, from the USGS National Map.

### Changed

- On the three-ranges map a drag now moves the map and a right-drag turns it. Peak views still orbit.
- The three-ranges map eases from 2.2x vertical exaggeration to true scale as you zoom in.

### Fixed

- The tour card no longer covers the winter timeline on phones and tablets, or the day line on desktop.

## [0.1.0] - 2026-11-23

### Added

- Terrain analysis for 34 Southern California ski-touring peaks from USGS 3DEP elevation.
- A daily snowpack model run over 400 simulated winters, with storm slab, wind slab, wet,
  persistent slab, ice, freeze-thaw and corn by aspect and elevation.
- Figures, per-peak results and the README write-up.
- A 3D viewer at londo.me/socal-snowpack-sim: the three ranges and every peak on real terrain,
  painted relief, satellite, USGS topo, lidar hillshade, slope and aspect views, and dry,
  typical and big simulated winters played back day by day.
- Freeze-thaw view with an illustrated day clock, freeze-thaw charts and per-peak cycle counts.
- `src/export_site.py`, which builds the viewer's terrain, lidar hillshade and winter data.

[Unreleased]: https://github.com/Londopy/socal-snowpack-sim/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Londopy/socal-snowpack-sim/releases/tag/v0.1.0
