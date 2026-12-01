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

    def page(layer, where, bbox, offset):
        asked.append((layer, where, offset))
        return pages[offset]

    monkeypatch.setattr(el, "fetch_page", page)
    paths = el.fetch_paths(37, "1=1", (0, 0, 10, 10))
    assert paths == [[[0, 0], [1, 1]], [[2, 2], [3, 3]], [[4, 4], [5, 5]], [[6, 6], [7, 7]]]
    assert asked == [(37, "1=1", 0), (37, "1=1", 2)]
