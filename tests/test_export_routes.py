import export_routes as er
from export_site import merc

KML = """<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Style id="r2"><LineStyle><color>ff0e7fff</color><width>4</width></LineStyle></Style>
<Placemark><name>2. Northeast face (off trail, traced)</name><styleUrl>#r2</styleUrl><description>Computer-traced, not a GPS track.</description>
<LineString><coordinates>-117.60,34.29,2000 -117.61,34.30,2100
-117.62,34.31,2200</coordinates></LineString></Placemark>
<Placemark><name>Devils Backbone (7W05)</name><description>Closed by Forest Order 05-01-26-15.</description>
<LineString><coordinates>-117.60,34.27 -117.64,34.28</coordinates></LineString></Placemark>
<Placemark><name>Notch service road, traced</name><description>Closed by Forest Order 05-01-26-15.</description>
<LineString><coordinates>-117.62,34.26 -117.61,34.27</coordinates></LineString></Placemark>
<Placemark><name>Closure area (approximate)</name><description>NOT FOR NAVIGATION.</description>
<Polygon><outerBoundaryIs><LinearRing><coordinates>-117.66,34.24 -117.60,34.24 -117.60,34.29 -117.66,34.24</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><name>Mt. Baldy</name><description>peak</description><Point><coordinates>-117.6462,34.2890</coordinates></Point></Placemark>
</Document></kml>
"""


def test_routes_keeps_numbered_lines_and_the_closure_ring(tmp_path):
    path = tmp_path / "routes.kml"
    path.write_text(KML, encoding="utf-8")
    found = list(er.routes(str(path)))
    assert [(name, cls) for name, _, cls, _ in found] == [
        ("2. Northeast face (off trail, traced)", "route"),
        ("Closure area (approximate)", "closure"),
    ]


def test_routes_reads_the_line_colour_from_its_style(tmp_path):
    path = tmp_path / "routes.kml"
    path.write_text(KML, encoding="utf-8")
    assert next(er.routes(str(path)))[1] == "#ff7f0e"


def test_routes_reads_longitude_then_latitude_and_ignores_height(tmp_path):
    path = tmp_path / "routes.kml"
    path.write_text(KML, encoding="utf-8")
    *_, pts = next(er.routes(str(path)))
    assert len(pts) == 3
    assert pts[0] == merc(34.29, -117.60)
    assert pts[2] == merc(34.31, -117.62)
