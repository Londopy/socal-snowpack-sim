import export_places as ep


def test_trailheads_are_kept_with_or_without_a_name():
    assert ep.classify({"highway": "trailhead"}) == "trailhead"
    assert ep.classify({"information": "trailhead", "name": "Icehouse Canyon Trailhead"}) == "trailhead"


def test_parking_is_kept_unless_it_is_not_for_the_public():
    assert ep.classify({"amenity": "parking"}) == "parking"
    assert ep.classify({"amenity": "parking", "access": "permit"}) == "parking"
    assert ep.classify({"amenity": "parking", "access": "private"}) is None
    assert ep.classify({"amenity": "parking", "access": "customers"}) is None


def test_campsites_picnic_sites_and_ranger_stations_need_a_name():
    assert ep.classify({"tourism": "camp_site", "name": "Manker Flat"}) == "camp"
    assert ep.classify({"tourism": "camp_site"}) is None
    assert ep.classify({"tourism": "picnic_site"}) is None
    assert ep.classify({"amenity": "ranger_station"}) is None
    assert ep.classify({"amenity": "ranger_station", "name": "Mill Creek"}) == "ranger"


def test_huts_are_kept_and_other_features_are_not():
    assert ep.classify({"tourism": "alpine_hut"}) == "hut"
    assert ep.classify({"tourism": "viewpoint", "name": "Inspiration Point"}) is None
    assert ep.classify({"amenity": "shelter"}) is None


def test_merge_drops_a_repeat_and_an_unnamed_twin_but_keeps_other_kinds():
    places = [
        (1, "", 34.2664, -117.6268),                     # unnamed parking beside the named one
        (1, "Manker Flat Parking", 34.2665, -117.6270),
        (1, "Manker Flat Parking", 34.2666, -117.6271),  # the same lot mapped twice
        (0, "", 34.2665, -117.6270),                     # a trailhead on the same spot
        (1, "", 34.3000, -117.6000),                     # parking somewhere else
    ]
    assert ep.merge(places) == [
        (0, "", 34.2665, -117.6270),
        (1, "", 34.3000, -117.6000),
        (1, "Manker Flat Parking", 34.2665, -117.6270),
    ]


def test_the_query_only_takes_parking_near_a_trailhead_or_named_like_one():
    q = ep.query("34.0000,-118.0000,34.5000,-117.0000")
    assert 'nwr["amenity"="parking"](around.th:300)->.near;' in q
    assert q.count("(34.0000,-118.0000,34.5000,-117.0000)") == 5
    assert 'nwr["amenity"="parking"](34.0000' not in q
    # every set is in what comes back, with a centre so that ways and relations have a position
    assert q.endswith("(.th;.other;.near;.named;);out tags center;")


def test_rows_take_a_node_where_it_is_and_a_way_at_its_centre():
    elements = [
        {"type": "node", "lat": 34.25021, "lon": -117.636749, "tags": {"highway": "trailhead", "name": " Icehouse Canyon Trailhead "}},
        {"type": "way", "center": {"lat": 34.2650, "lon": -117.6304}, "tags": {"tourism": "camp_site", "name": "Manker Flat"}},
        {"type": "way", "tags": {"amenity": "parking"}},
        {"type": "node", "lat": 34.1, "lon": -117.1, "tags": {"tourism": "viewpoint"}},
    ]
    assert ep.rows(elements) == [
        (0, "Icehouse Canyon Trailhead", 34.25021, -117.63675),
        (2, "Manker Flat", 34.265, -117.6304),
    ]
