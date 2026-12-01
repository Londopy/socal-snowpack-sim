import io
import urllib.request

import numpy as np
import pytest
from PIL import Image

from socal_snowpack import terrain
from socal_snowpack.peaks import PEAKS, in_area


def png(pixels):
    buf = io.BytesIO()
    Image.fromarray(np.array(pixels, dtype=np.uint8), "RGB").save(buf, "PNG")
    return buf.getvalue()


def test_ramp_slope_and_aspect():
    rows = np.arange(60)[:, None] * np.ones((1, 60))
    dem = 2000.0 + rows * 16.0 * np.tan(np.radians(30.0))      # rows run north to south, so it rises to the south
    slope, aspect = terrain.slope_aspect(dem, 16.0)
    assert np.abs(slope[5:-5, 5:-5] - 30.0).max() < 0.5
    assert np.abs(aspect[5:-5, 5:-5]).max() < 0.5


def test_decode_terrarium():
    dem = terrain.decode_terrarium(png([[(128, 0, 0), (134, 100, 128)]]))
    np.testing.assert_allclose(dem, [[0.0, 1636.5]])


def test_fetch_tile_uses_the_cache(tmp_path, monkeypatch):
    (tmp_path / "13_5_7.png").write_bytes(png([[(134, 100, 128)]]))

    def no_network(*args, **kwargs):
        raise AssertionError("went to the network")
    monkeypatch.setattr(urllib.request, "urlopen", no_network)
    np.testing.assert_allclose(terrain.fetch_tile(5, 7, 13, str(tmp_path)), [[1636.5]])


def test_zone_mask_radius_and_drop():
    res = 20.0
    rr, cc = np.indices((301, 301))
    dist = np.hypot(rr - 150, cc - 150) * res
    dem = 3000.0 - 0.6 * dist
    mask = terrain.zone_mask(dem, res, (150, 150), floor_m=2000.0)
    assert mask[150, 150]
    assert mask[150, 150 + 50]                 # 1,000 m out, 600 m down
    assert not mask[150, 150 + 70]             # 1,400 m out but 840 m down
    flat = terrain.zone_mask(np.full_like(dem, 3000.0), res, (150, 150), floor_m=2000.0)
    assert flat[150, 150 + 74] and not flat[150, 150 + 80]    # the 1,500 m radius


def test_zone_mask_respects_the_floor():
    dem = np.full((50, 50), 1900.0)
    dem[25, 25] = 2100.0
    mask = terrain.zone_mask(dem, 20.0, (25, 25), floor_m=2000.0)
    assert mask.sum() == 1


def test_in_area():
    baldy = in_area("Baldy area")
    assert [p[0] for p in baldy][:2] == ["baldy", "harwood"]
    assert len(baldy) == 7
    assert sum(len(in_area(a)) for a in {p[2] for p in PEAKS}) == len(PEAKS)
    with pytest.raises(ValueError, match="Baldy area"):
        in_area("Tahoe")
