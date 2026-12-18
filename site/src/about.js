export const aboutHTML = (n) => `
<div class="cols">
<p>This is the viewer for <a href="https://github.com/Londopy/socal-snowpack-sim">socal-snowpack-sim</a>, a terrain and snowpack
simulator for ${n} Southern California ski-touring peaks. The terrain is real. The winters are simulated.</p>

<h3>Not an avalanche forecast</h3>
<p>The weather is randomly generated, the snowpack rules are hand-tuned, and nothing here has been checked against field
data. It shows patterns to learn from. It cannot tell you whether a slope is safe. Avalanches, falls on ice and rockfall
kill people in these mountains: take an avalanche course, carry rescue gear and practise with it, read current
observations, and make your own decisions in the field. The nonprofit So Cal Snow Avalanche Center shares observations
and runs courses.</p>

<h3>What you are looking at</h3>
<ul>
  <li><b>Terrain:</b> USGS 3DEP elevation from the AWS Terrain Tiles, about 8 m per pixel around each peak (shown at about 14 m)
  and about 130 m for the range overview. Zoom in on any map and it loads the same elevation tiles live, down to
  about 8 m. Around Mt. Baldy and Baldy Bowl a finer level is built into the site: USGS lidar terrain drawn at about 4 m,
  with a 1 m aerial photo and 1 m lidar shading. With <b>Sharper terrain</b> switched on, closing in further asks the USGS 3DEP
  elevation service for lidar heights down to 1 m, and USGS NAIP Plus for the air photo. The coarser ground shows at once and
  sharpens when the finer heights arrive; if USGS is slow or down the map stays as it was. Each block of ground is a megabyte
  or so, so the switch is there for slow or metered connections, and your choice is kept on this device. The blocks
  you loaded most recently are kept on the device too, so going back to a place does not fetch them again, and where
  no lidar has been flown the 1 m level is skipped, since it would only be coarser ground stretched. Peak views are true scale; the overview is stretched vertically so the ranges read, and eases back to true
  scale as you close in.</li>
  <li><b>Lidar hillshade:</b> in a peak view, the lidar hillshade rendered by the USGS 3DEP elevation service, which uses 1 m
  lidar wherever it has been flown; the painted relief borrows its fine detail. On the three-ranges map only the ground
  round Mt. Baldy has a lidar image, so elsewhere the same grey shading is worked out from the terrain on screen.
  Closer in than that image goes, it is kept and the fine detail of the 1 m ground is added to it.</li>
  <li><b>Satellite and topo:</b> USGS National Map imagery and topo basemaps, loaded live.</li>
  <li><b>How the ground is drawn:</b> steep ground is a little darker, so cliffs and chute walls stand out, and on the
  painted relief ground closed in by higher ground, such as a gully floor, gets less light. The satellite photo is
  lightened and darkened by the shape of the ground under it, which brings out ribs and gullies without laying a second
  sun over the photo's own. Washes over snow stay close to their legend colours: a touch lighter in the sun and a touch
  bluer in shade. With the day clock on, the sky follows the hour, and near the middle of the view shadows are cast by
  the ground on screen, down to a chute wall a few metres high; further out they come from coarser terrain. Slope and
  light are worked out for each pixel from the heights, and ground of a few metres a sample or finer carries a hillshade
  of its own. As you zoom in, finer ground rises out of the coarser ground it replaces instead of snapping in, and its
  photo or map fades in over the coarser one; zooming out, the finer ground settles back first. On 1 m ground the
  shading of closed-in ground reaches down to runnels and rock steps a few metres across. Snow is drawn on ground up to
  about 52&deg; and on none past 62&deg;; close in that is judged over a metre or two, so a cliff band in a snowy slope
  shows bare.</li>
  <li><b>Contour lines:</b> drawn from the terrain every 40 ft, with a heavier line every 200 ft. They thin out as you
  zoom out or tilt, before they run together. They follow a smooth surface through the heights, so they curve where
  the terrain's facets would kink them. Once the map stands still the 200 ft lines get their elevation in feet,
  where there is room. The topo map has its own, so it gets none. Only as good as the terrain
  under them: about 8 m on most ground, finer round Mt. Baldy.</li>
  <li><b>Routes</b> (on the Mt. Baldy sheet and the three-ranges map): the 11 approaches that stay outside the Mt. Baldy area closure, each in its own colour with its number. The list under the switches names them, and so does pointing at a number on the map. Forest Order
  05-01-26-16 closes the area from Dec 21, 2026 through Jan 20, 2027. An earlier order, 05-01-26-15, ran from Dec 1,
  2026 until the Forest Service ended it on Dec 7. Until the order runs out, a Closed area switch hatches the
  approximate closed area, and a notice at the top of the page gives the dates until it is dismissed. The routes come from the
  <a href="https://londo.me/baldy-closure-routes/">Mt. Baldy closure routes</a> project. Most are traced by
  computer on a lidar elevation model. They are not GPS tracks and not for navigation: a traced line can cross cliffs,
  cornices and avalanche paths. The area can be closed again when conditions change; the Forest Service's
  <a href="https://www.fs.usda.gov/r05/angeles/alerts/mt-baldy-conditions">Mt. Baldy conditions page</a> is the
  authority on what is open.</li>
  <li><b>Ski runs:</b> downhill runs and lifts from OpenStreetMap, coloured by the difficulty it gives them: Mountain
  High, Mt. Baldy, Snow Summit, Bear Mountain, Snow Valley and Mt. Waterman. Dashed lines are lifts it marks abandoned,
  such as the Kratka Ridge single chair, and the old runs of Kratka Ridge and of Snow Forest above Big Bear Lake, which
  are traced by eye along the cleared swaths in an aerial photo and only approximate. Those two are named on the map
  with when they closed, as local history pages give it. A run on the map is not a statement that an area is
  open.</li>
  <li><b>Palm Springs Aerial Tramway:</b> drawn on the three-ranges map as a dash-and-dot line with its name, whatever
  is switched on. It runs up the east side of San Jacinto. It is a tramway, not a ski lift, and no ski area is at the
  top of it. Its line is from OpenStreetMap.</li>
  <li><b>Sun and shadows:</b> switch on the day clock and the terrain is lit from where the sun is at that hour on that
  date, with the shadows the ridges cast. The clock shows sunrise and sunset over a flat horizon and the sun's path
  across the sky, turned to match the map. Its times are local solar time, which stays within about half an hour of
  Pacific Standard Time. The <b>Hours of sun</b> layer adds up the day: how many hours of direct sun each slope would get
  on that date if the sky were clear, counting the terrain's shadows and which way the slope faces. It is a clear-sky
  estimate from geometry. It ignores cloud, trees and haze, and it cannot see a ridge that is off the edge of the sheet
  or more than a quarter of the sheet away, so close-ups miss some morning and evening shade.</li>
  <li><b>Temperature:</b> the clock and the readout under the mouse give an air temperature for that hour and height.
  It is the simulated day's high and low spread over a curve that peaks at 3 pm, cooling 6.5 &deg;C per 1,000 m, the way
  the hourly version of the model spreads a day. The snow on the map comes from the daily model, which uses the day's
  high and low and neither this curve nor the Hours of sun layer. It is the simulation's weather, not a forecast and
  not a measurement.</li>
  <li><b>Shadow detail:</b> shadows and hours of sun are worked out from each map's own height grid, so on the
  three-ranges map (about 130 m) they are soft and miss small features.</li>
  <li><b>Named peaks:</b> the summits in the USGS Geographic Names Information System that fall on the map,
  beside the 34 the model covers, each moved to the highest ground within 150 m of its listed point and given that
  ground's height. Where the USGS lists a name at several points, only the highest is shown, and peaks with only an
  unofficial name are not in its list. West Baldy, the 9,988 ft top on the ridge west of Mt. Baldy's summit, is one of
  those and is added by hand, at the top the terrain shows. A name is not a route: nothing here says a peak can be reached or skied.</li>
  <li><b>Trailheads, parking, camps:</b> trailheads, parking that serves one, named campsites and picnic sites, huts and ranger
  stations, from OpenStreetMap. A symbol on the map does not mean a place is open, has space or can be reached in
  winter; many of these roads are gated when it snows.</li>
  <li><b>Search:</b> the box at the top of the page finds a place by name and goes to it: the ${n} peaks, the other
  named summits, and every trailhead, trailhead parking area, campsite, picnic site, hut and ranger station on the
  map that has a name in OpenStreetMap. It knows only those lists, so a place missing from them is not found.</li>
  <li><b>Measure:</b> the button under the zoom buttons lets you click points on the map and reads off the straight
  line through them: its length, the climb and drop along it, the steepest ground under it and an elevation profile,
  with the ground of 25&deg; and steeper marked in the Slope angle layer's colours. It reads the terrain as drawn, so
  the figures sharpen as you zoom in, and at about 8 m a pixel they still smooth over cliffs and gullies. It is a ruler,
  not a route.</li>
  <li><b>Your own track:</b> Add a GPX track, or drop a GPX file on the map, and its track or route is drawn in yellow
  with the same figures and profile as a measured line, so you can hold it against the slope angle or the hours of
  sun. The file is read by the page in your browser and is not sent anywhere; it is gone when you
  close or reload the page. Its climb and slope come from the map's terrain, not the heights your device logged,
  and a track that has been recorded says nothing about whether the ground under it is safe.</li>
  <li><b>Recorded avalanches:</b> a red diamond marks an avalanche with a published account: a news report, a
  sheriff's notice or an observation sent to the So Cal Snow Avalanche Center. Click one for what the account says
  and a link to it. Each is placed as near as its account allows, which is often no nearer than a canyon or a face,
  and its card says how it was placed. It is far from a full record. Most slides in these mountains are never
  reported, and the map has only those whose accounts were found and read, so ground with no diamond is not ground
  that has never slid, and is no safer for having none. These are real events, apart from the simulated winters, and the model was not tuned to
  them.</li>
  <li><b>Backcountry ski runs:</b> nine runs that trip reports and route pages name, from Baldy Bowl to Snow Creek.
  Nobody publishes these as map data, so each line is computed: it starts at the top of the slope the accounts
  describe and follows the fall line down this map's terrain until the ground levels out or it reaches the height the
  run is said to end at, or, where no account says, a height picked for the map. It is not a track and not a route, real descents wander off the fall line, and where several
  chutes share a face one line stands for all of them. Each run's card gives its sources and says how it was placed. The names
  show on the peak maps; on the three-ranges map only the lines are drawn.
  A line on the map says nothing about whether a slope has snow, is in condition or is safe.</li>
  <li><b>Trails and roads:</b> the USGS National Map's transportation data: highways, connecting roads, Forest Service
  roads, 4WD roads and trails. City streets are left out. A line here does not mean a road or trail is open, maintained
  or findable under snow. With Trails on, pointing the mouse at a trail shows the name the USGS has for it; about a
  quarter of them have none.</li>
  <li><b>Simulated snow and problems:</b> three winters from the repo's model (dry, typical and big: the 10th, 50th and 90th
  percentile of snowfall at 8,500-9,500 ft among its 400 simulated winters). The model works on 8 aspects and 5 elevation
  bands on a 38&deg; slope; the map blends those cells across the real slopes. Problems are only drawn on 30-50&deg;
  ground, where slab avalanches start, as a wash in each problem's colour: light below the model's elevated line (0.45),
  twice as strong at or above it. Those cut-offs are the author's. Pointing at a slope gives its angle, aspect and the
  problem the map shows there, with its index.</li>
</ul>

<h3>Limits</h3>
<ul>
  <li>The weather is made up, not fitted to station records, and the same weather falls on every range.</li>
  <li>It runs snowy: median simulated snowfall at 7,500-8,500 ft is about twice Mt. Baldy resort's reported average.</li>
  <li>All thresholds and rates are hand-set. The aspect and timing patterns are sturdier than the day counts.</li>
  <li>One slope angle and a daily time step. No terrain shading, trees, gullies, cornices or rockfall. It cannot see a
  slope that is safe at 8 am and dangerous at noon.</li>
  <li>The grid smooths the steepest pitches. Headwalls and chutes are steeper than they map.</li>
  <li>Below 6,600 ft the model has no band, so the map fades the snow out there.</li>
  <li>The Baldy Bowl slide is a drawing. The release zone comes from the terrain, it only plays when the model flags the
  zone's slopes, and the blocks slide down the real fall line with friction set by hand. Its thickness, run-out and drop
  are not predictions.</li>
  <li>The Baldy Bowl run-out is computed by <a href="https://avaframe.org">AvaFrame</a>'s dense-flow model (com1DFA 2.2,
  EUPL-1.2), run offline on USGS lidar terrain at a 5 m mesh, releasing the whole headwall zone at 40, 80 or 120 cm. It
  shows where AvaFrame computes such a slab would flow. It does not say whether one will release, and it is not
  calibrated to SoCal snow. AvaFrame picks its friction by release volume, so the 120 cm run slides more easily than the
  other two and its longer run-out is not thickness alone.</li>
</ul>

<h3>Moving between peaks</h3>
<p>Going from one peak's map to another more than about 10 km away, something runs over the map for a second while it
changes. Each time it is a different one of the things that go wrong in these mountains, with its name in the corner:
a storm slab, a wind slab, a wet loose slide, a persistent slab going in blocks, a cornice fall, rockfall, or the
glare of low sun on snow. Which one you get is picked at random. It is a drawing to show you have travelled, and it
says nothing about either peak or about the day on the map. After ten of them it stops for the rest of the visit, and
starts again when the page is reloaded. If your device is set to reduce motion it does not play at all.</p>

<h3>Keys</h3>
<p>On the three-ranges map, drag to move, right-drag or two fingers to turn and tilt, and scroll or pinch to zoom toward
the pointer. In a peak view, drag to orbit and right-drag or two fingers to pan. The buttons on the map turn it north up,
switch between looking straight down and a tilted view, and zoom. Tab to the map and the arrow keys move it, Shift
with an arrow turns or tilts it, and + and - zoom; once you click the map the arrows go back to stepping the day.
While measuring from the keyboard, Enter adds the point under the cross in the middle of the map.
Space plays and pauses, the arrow keys
step a day (Shift for a week), 1-7 switch map layers, / goes to the search box, Esc closes a panel or the tour.</p>

<h3>Visit counts</h3>
<p>The site counts page views with <a href="https://www.goatcounter.com/">GoatCounter</a>, which sets no cookies. It is
sent the page's address without the part after the #, so not your place on the map, along with the page that linked
here, the page title and your screen width.</p>

<h3>Credits and licences</h3>
<ul>
  <li>Elevation: Terrain Tiles on AWS Open Data, built from USGS 3DEP. Lidar hillshade, imagery and topo: USGS The National
  Map. US Government works, public domain.</li>
  <li>Aerial photo around Mt. Baldy and close in elsewhere: USGS NAIP Plus, which is USDA NAIP and USGS high-resolution orthoimagery. Public
  domain.</li>
  <li>Ski runs and lifts, the tramway, and trailheads, campsites and the like: &copy;
  <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, under the Open Database License.
  Those three data files keep that licence.</li>
  <li>Summit names: USGS Geographic Names Information System. Public domain.</li>
  <li>Trails and roads: USGS The National Map, National Transportation Dataset, built on U.S. Census Bureau TIGER/Line and
  U.S. Forest Service data. Public domain.</li>
  <li>Peak list cross-checked against the Sierra Club Hundred Peaks Section list.</li>
  <li>Built with three.js and Vite (MIT, <a href="licenses/three.txt">three.js licence</a>). Type: Barlow and Barlow
  Condensed by Jeremy Tribby, <a href="licenses/barlow.txt">SIL Open Font License</a>.</li>
  <li>Code: MIT licence, by Londopy. Source, model and figures on
  <a href="https://github.com/Londopy/socal-snowpack-sim">GitHub</a>; report problems in its
  <a href="https://github.com/Londopy/socal-snowpack-sim/issues">issues</a>.</li>
</ul>
</div>
`;
