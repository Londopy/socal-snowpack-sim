import os
import sys

import numpy as np

from socal_snowpack import daily, solar, weather
from socal_snowpack.params import load_params

GOLDEN = os.path.join(os.path.dirname(__file__), "golden", "daily_seed7.npz")
# The fixture was made on Windows. Other platforms' maths libraries round a few
# operations differently in the last bit (about 6e-14 here), so only Windows can
# be held to bit-for-bit; elsewhere a change in the model's logic still shows,
# since any real change moves values by many orders of magnitude more than this.
MADE_HERE = sys.platform == "win32"


def test_daily_matches_golden():
    p = load_params()
    ref = np.load(GOLDEN)
    rng = np.random.default_rng(7)
    gmean, gpeak = solar.solar_tables(p)
    for i in range(3):
        out = daily.run_season(weather.make_season(rng, p), gmean, gpeak, p)
        for k, v in out.items():
            want = ref[f"s{i}_{k}"]
            if MADE_HERE or v.dtype.kind != "f":
                assert np.array_equal(v, want), f"season {i} key {k} drifted"
            else:
                np.testing.assert_allclose(v, want, rtol=0, atol=1e-9, err_msg=f"season {i} key {k} drifted")
