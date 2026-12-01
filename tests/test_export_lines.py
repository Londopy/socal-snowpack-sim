import export_lines as el


def test_simplify_keeps_corners_and_drops_points_on_the_line():
    pts = [(0, 0), (50, 0.5), (100, 0), (100, 60), (100, 120)]
    assert el.simplify(pts, 3.0) == [(0, 0), (100, 0), (100, 120)]


def test_simplify_keeps_a_bend_wider_than_the_tolerance():
    pts = [(0, 0), (50, 8), (100, 0)]
    assert el.simplify(pts, 3.0) == pts


def test_simplify_keeps_bends_on_both_sides_of_the_widest_one():
    pts = [(0, 0), (20, 6), (40, 0), (60, 40), (80, 0), (100, 6), (120, 0)]
    assert el.simplify(pts, 3.0) == pts


def test_simplify_measures_to_the_segment_not_the_endless_line():
    # the middle point is on the line through the ends, but 50 m beyond the far one
    pts = [(0, 0), (150, 0), (100, 0)]
    assert el.simplify(pts, 3.0) == pts


def test_runs_inside_splits_a_path_where_it_leaves_the_sheet():
    path = [(10, 10), (20, 20), (150, 20), (400, 20), (500, 20), (150, 60), (90, 60), (80, 70)]
    assert list(el.runs_inside(path, (0, 0, 100, 100))) == [
        [(10, 10), (20, 20), (150, 20)],
        [(150, 60), (90, 60), (80, 70)],
    ]


def test_runs_inside_counts_the_sheet_edge_as_on_the_sheet():
    path = [(0, 50), (100, 50)]
    assert list(el.runs_inside(path, (0, 0, 100, 100))) == [path]


def test_runs_inside_drops_a_path_that_misses_the_sheet():
    assert list(el.runs_inside([(200, 200), (300, 300)], (0, 0, 100, 100))) == []


def test_pack_decodes_to_within_half_a_step():
    bbox = (1000.0, 2000.0, 9000.0, 8000.0)
    pts = [(1010.0, 7990.0), (1013.2, 7990.4), (1500.0, 7000.0)]
    cls, *steps = el.pack(pts, bbox, "trail")
    assert el.CLASSES[cls] == "trail"
    x = y = 0
    for (px, py), dx, dy in zip(pts, steps[0::2], steps[1::2], strict=True):
        x += dx
        y += dy
        assert abs(bbox[0] + x * el.STEP_M - px) <= el.STEP_M / 2
        assert abs(bbox[3] - y * el.STEP_M - py) <= el.STEP_M / 2


def test_pack_drops_a_line_that_collapses_to_one_point():
    assert el.pack([(10.0, 10.0), (10.4, 10.3)], (0.0, 0.0, 100.0, 100.0), "road") is None


def test_fetch_paths_follows_pages_until_the_service_says_it_is_done(monkeypatch):
    pages = {
        0: {"features": [{"geometry": {"paths": [[[0, 0], [1, 1]]]}}, {"geometry": {"paths": [[[2, 2], [3, 3]]]}}],
            "exceededTransferLimit": True},
        2: {"features": [{"geometry": {"paths": [[[4, 4], [5, 5]], [[6, 6], [7, 7]]]}}, {}]},
    }
    asked = []

    def page(layer, where, bbox, offset, fields):
        asked.append((layer, where, offset))
        return pages[offset]

    monkeypatch.setattr(el, "fetch_page", page)
    paths = el.fetch_paths(37, "1=1", (0, 0, 10, 10))
    assert paths == [(None, [[0, 0], [1, 1]]), (None, [[2, 2], [3, 3]]), (None, [[4, 4], [5, 5]]), (None, [[6, 6], [7, 7]])]
    assert asked == [(37, "1=1", 0), (37, "1=1", 2)]


def test_fetch_paths_gives_every_path_of_a_feature_its_name(monkeypatch):
    page = {"features": [
        {"attributes": {"name": "ICEHOUSE CANYON"}, "geometry": {"paths": [[[0, 0], [1, 1]], [[2, 2], [3, 3]]]}},
        {"attributes": {"name": " "}, "geometry": {"paths": [[[4, 4], [5, 5]]]}},
        {"attributes": {"name": None}, "geometry": {"paths": [[[6, 6], [7, 7]]]}},
    ]}
    monkeypatch.setattr(el, "fetch_page", lambda *a: page)
    assert el.fetch_paths(37, "1=1", (0, 0, 10, 10), "objectid,name") == [
        ("Icehouse Canyon", [[0, 0], [1, 1]]),
        ("Icehouse Canyon", [[2, 2], [3, 3]]),
        (None, [[4, 4], [5, 5]]),
        (None, [[6, 6], [7, 7]]),
    ]


def test_tidy_name_sets_shouted_names_in_ordinary_capitals():
    assert el.tidy_name("TELEGRAPH PEAK TRAIL") == "Telegraph Peak Trail"
    assert el.tidy_name("MT. HILLYER") == "Mt. Hillyer"
    assert el.tidy_name("TRAIL OF THE PHOENIX") == "Trail of the Phoenix"
    assert el.tidy_name("HOT SPRINGS / GOAT TRAIL") == "Hot Springs / Goat Trail"
    assert el.tidy_name("DEVIL'S SLIDE") == "Devil's Slide"
    assert el.tidy_name("CLARK'S RANCH/SIBERIA CREEK") == "Clark's Ranch/Siberia Creek"
    assert el.tidy_name("2N59 FOREST HWY RD") == "2N59 Forest Hwy Rd"
    assert el.tidy_name("PCT PACIFICO MOUNTAIN") == "PCT Pacifico Mountain"
    assert el.tidy_name("SANTIAGO 4X4 OHV TRAIL") == "Santiago 4X4 OHV Trail"
    assert el.tidy_name("CAMP CREEK NRT") == "Camp Creek NRT"


def test_tidy_name_leaves_a_name_already_in_mixed_case_alone():
    assert el.tidy_name("Suicide Rock Trail") == "Suicide Rock Trail"
    assert el.tidy_name("Cleghorn Trl") == "Cleghorn Trl"


def test_tidy_name_mends_a_capital_after_an_apostrophe():
    assert el.tidy_name("Wellman'S Cienega Trail") == "Wellman's Cienega Trail"


def test_tidy_name_names_the_pacific_crest_trail_whatever_its_section():
    assert el.tidy_name("PCT SECTION 33A") == "Pacific Crest Trail"
    assert el.tidy_name("PCT SECTION 8") == "Pacific Crest Trail"


def test_tidy_name_has_nothing_for_a_blank():
    assert el.tidy_name(None) is None
    assert el.tidy_name("  ") is None
    assert el.tidy_name("Unnamed") is None


def test_collect_ties_each_named_line_to_one_copy_of_its_name(monkeypatch):
    bbox = (0.0, 0.0, 1000.0, 1000.0)
    found = {
        "road": [(None, [(10, 10), (500, 10)])],
        # the first trail leaves the sheet and comes back, so it packs as two lines
        "trail": [
            ("Ridge Trail", [(10, 900), (400, 900), (1500, 900), (2000, 900), (1500, 500), (400, 500), (10, 500)]),
            (None, [(10, 100), (500, 100)]),
            ("Ridge Trail", [(10, 300), (500, 300)]),
            ("Creek Trail", [(10, 200), (500, 200)]),
        ],
    }
    monkeypatch.setattr(el, "SOURCES", [(31, "1=1", "road", "objectid"), (37, "1=1", "trail", "objectid,name")])
    monkeypatch.setattr(el, "fetch_paths", lambda layer, where, box, fields: found["road" if layer == 31 else "trail"])
    out = el.collect(bbox)
    classes = [el.CLASSES[line[0]] for line in out["lines"]]
    assert classes == ["road", "trail", "trail", "trail", "trail", "trail"]
    assert out["names"] == ["Ridge Trail", "Creek Trail"]
    pairs = list(zip(out["named"][0::2], out["named"][1::2], strict=True))
    assert pairs == [(1, 0), (2, 0), (4, 0), (5, 1)]
