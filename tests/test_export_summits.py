import export_summits as su


def test_metres_apart_along_a_meridian_and_a_parallel():
    assert abs(su.metres_apart((34.0, -117.0), (34.01, -117.0)) - 1113.2) < 1.0
    # a hundredth of a degree of longitude is shorter this far north
    east = su.metres_apart((34.0, -117.0), (34.0, -117.01))
    assert 915 < east < 930


def test_a_summit_beside_a_modelled_peak_is_that_peak():
    known = [(34.2890, -117.6462)]
    assert su.is_known((34.2905, -117.6470), known)
    assert not su.is_known((34.2990, -117.6462), known)


def test_fetch_summits_reads_single_and_multi_point_names_across_pages(monkeypatch):
    pages = {
        0: {"features": [
            {"attributes": {"gaz_id": 1, "gaz_name": "Ross Mountain"}, "geometry": {"x": -117.756, "y": 34.325}},
            {"attributes": {"gaz_id": 2, "gaz_name": "Black Mountain"}, "geometry": {"points": [[-116.740, 33.839], [-116.755, 33.827]]}},
        ], "exceededTransferLimit": True},
        2: {"features": [
            {"attributes": {"gaz_id": 3, "gaz_name": "Blue Mountain"}, "geometry": {"points": [[-117.297, 34.022]]}},
            # the service hands some records back twice
            {"attributes": {"gaz_id": 1, "gaz_name": "Ross Mountain"}, "geometry": {"x": -117.756, "y": 34.325}},
        ]},
    }
    asked = []

    def page(bbox, offset):
        asked.append(offset)
        return pages[offset]

    monkeypatch.setattr(su, "fetch_page", page)
    assert su.fetch_summits((0, 0, 1, 1)) == [
        ("Ross Mountain", [(34.325, -117.756)]),
        ("Black Mountain", [(33.839, -116.740), (33.827, -116.755)]),
        ("Blue Mountain", [(34.022, -117.297)]),
    ]
    assert asked == [0, 2]
