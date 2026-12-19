# Changelog

All notable changes to socal-snowpack-sim are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The section for a version is
what appears on its GitHub release page.

## [Unreleased]

### Added

- The model is now an importable package, `socal_snowpack`, with every threshold in `params.toml`.
- An hourly version of the model with a layer stack, terrain shading and a snow-level uncertainty
  band, checked against the daily model over 30 simulated winters for storm days, wet days and
  north-facing ice days at 8,500-9,500 ft. Each hour reports the melt and rain reaching its
  snow (`water_mm`).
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
- Sharper terrain: close in, the map loads USGS 3DEP lidar heights down to 1 m and the USGS NAIP Plus air photo,
  live. The coarser ground stays until they arrive, and for good if USGS does not answer. A switch turns it
  off, since each block of ground is a megabyte or so.
- Optional trails and roads on every map, from the USGS National Map.
- Buttons on the map to turn it north up, look straight down or tilt, and zoom.
- The day clock casts the terrain's shadows, and works with every overprint, not only freeze-thaw.
- A finer level of detail around Mt. Baldy and Baldy Bowl, built into the site: lidar terrain at about 4 m
  with a 1 m aerial photo and lidar shading.
- Peak views sharpen to about 8 m as you zoom in.
- On the Mt. Baldy sheet, optional routes that stayed outside the December 2026 area closure, with the approximate
  outline of the closed area while the order lasted. They are traced, not GPS tracks, and marked as not for navigation.
- A notice about the Mt. Baldy area closure (Forest Order 05-01-26-15). The Forest Service ended the order on
  December 7, 2026, so the notice is yellow and says the area is open again and can close again.
- A preview image and description when the site's link is shared.
- An embed view, `?embed` before the `#`, that shows only the map and its layer switches so another page can
  frame it. The Mt. Baldy closure routes page uses it.
- The Mt. Baldy closure routes are drawn one by one, each in its colour with its number as on the
  Mt. Baldy closure routes maps, and listed by name under the switches. They show on the three-ranges map too,
  so the long ones can be followed from end to end.
- Contour lines drawn from the terrain every 40 ft, heavier every 200 ft, with a switch. They are on unless a
  link says `e=0`.
- The 200 ft contour lines carry their elevation in feet once the map stands still.
- With the day clock on, the sky and haze follow the hour: blue by day, warm near sunrise and sunset, deep blue at night.
- The latitude, longitude and elevation under the mouse, shown on the map.
- Page views are counted with GoatCounter, which sets no cookies. About says what is sent.
- An Hours of sun layer: the hours of direct sun each slope would get on the date in view if the sky were clear.
- The day clock shows sunrise, sunset and the sun's path, and the simulated air temperature for the hour;
  the readout under the mouse gives it for that height.
- Optional ski runs and lifts from OpenStreetMap, coloured by difficulty, for Mountain High, Mt. Baldy, Snow
  Summit, Bear Mountain, Snow Valley and Mt. Waterman, with abandoned lifts and the old Snow Forest runs dashed.
  The Palm Springs Aerial Tramway is on the three-ranges map as a labelled line of its own, not as a ski lift.
- The old runs of Kratka Ridge, traced from an aerial photo like Snow Forest's.
- Kratka Ridge and Snow Forest are named on the map, with when they closed, while Ski runs is on.
- A Trailheads, parking, camps switch: trailheads, parking by them, campsites, picnic sites, huts and ranger stations
  from OpenStreetMap, each with a small symbol.
- A Named peaks switch: the summits the USGS has a name for, with their heights, not only the 34 modelled.
  West Baldy, which the USGS does not name, is added to them.
- A search box that finds a peak, named summit, trailhead, campsite or the like by name and goes to it.
- The map can be moved, turned, tilted and zoomed from the keyboard once it has the focus.
- With Trails on, pointing at a trail shows its name.
- A measuring tool: click points on the map for the distance, climb, drop and steepest ground along the line
  through them, with an elevation profile.
- Add a GPX track, or drop the file on the map, to draw your own track with its profile. The file stays in
  the browser.
- A Backcountry ski runs switch: nine named runs, each drawn as the computed fall line from its top, with its
  sources.
- A Recorded avalanches switch: slides with a published account, each placed on the map with what the
  account says and a link to it.
- Going between two peaks more than about 10 km apart, a drawn hazard sweeps over the map while it changes: a storm
  slab, wind slab, wet loose slide, persistent slab, cornice fall, rockfall or sun glare, picked at random and named.
  After ten in one visit it stops until the page is reloaded.

### Changed

- Steep ground is drawn a little darker, and on the painted relief gully floors and other closed-in ground get less
  light, so cliffs, ribs and gullies read more clearly.
- Slope and light are worked out for each pixel from the heights instead of across the mesh's facets, so slope
  classes have cleaner edges, and ground of a few metres a sample or finer carries its own hillshade on the
  relief and lidar layers. Contour lines follow a smooth surface through the heights.
- With the day clock on, shadows near the middle of the view are cast by the ground on screen, not only by the
  coarser sheet under it.
- Finer ground rises out of the ground it replaces over a third of a second instead of snapping in. Not with
  reduced motion.
- Zooming out, finer ground settles onto the coarser ground before the swap, and a tile's photo or map fades in
  over the one it replaces. Not with reduced motion.
- Round Mt. Baldy the lidar hillshade stays on closer in than its image goes, with the detail of the 1 m ground
  added to it, on the relief and lidar layers.
- Close in, snow is left off cliff bands a few metres high, and the shading of closed-in ground reaches runnels
  and rock steps a few metres across.
- Sharper terrain keeps the USGS blocks it has loaded on the device, skips the 1 m level where no lidar has been
  flown, and asks again for an air photo that failed while its tile is still in view.
- The satellite photo is shaded by the shape of the ground under it instead of by a fixed north-west light, which
  had darkened whole faces such as Baldy Bowl.
- Problem and freeze-thaw washes are a touch lighter in the sun and a touch bluer in shade, still within their legend colours.
- The Mt. Baldy notice, the Closed area switch and the route notes follow Forest Order 05-01-26-16, which closes
  the area from December 21, 2026 through January 20, 2027. The notice says when the closure starts, then that the
  area is closed, then that it is open again, and comes back for anyone who dismissed the earlier one.
- Avalanche problems and freeze-thaw are drawn as colour washes on the slopes instead of stripes, dots and rings,
  which stayed fixed to the screen while the map moved. Storm slab is violet, so it no longer looks like a shaded
  slope, and the four problem colours pass a colour-blind check. Pointing at a slope names the problem or
  freeze-thaw state there.
- The lidar hillshade layer works on the three-ranges map, shaded from the terrain where there is no lidar image.
  It used to be greyed out until a peak was open.
- On the three-ranges map a drag now moves the map and a right-drag turns it. Peak views still orbit.
- The three-ranges map eases from 2.2x vertical exaggeration to true scale as you zoom in.
- The Mt. Baldy sheet is 10 km across instead of 7.2, so Devil's Backbone is on it as far as Baldy Notch.

### Fixed

- Seen from straight above, hairline gaps no longer show where a tile meets one of coarser ground.
- The lifts of a tubing hill and an alpine slide in Big Bear are no longer drawn as ski lifts.
- Names of campsites, trailheads, peaks and runs on the far side of a ridge no longer show through it.
- Trails are wider, with a pale edge, so they stand out on snow.
- The page no longer scrolls into empty space below the map on a desktop screen.
- Trails and roads keep the same width on screen at every zoom. They used to swell into blobs or thin out as
  the map sharpened.
- About uses the width of the panel on a wide screen instead of one narrow column.
- Scrolling over a peak's name or the scale bar zooms the map. The wheel used to do nothing there.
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
