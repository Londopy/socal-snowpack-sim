// Finding a place on the map by name: the matching, and the box with its list of answers.
const KINDS = ["peak", "summit", "trailhead", "parking", "camp", "picnic", "hut", "ranger"];

// a name as plain lower-case words, so that case, accents and punctuation make no difference
function fold(text) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Mount and Mt are one word, and so are Mountain and Mtn. A name is searched with both
// spellings in it, so that either one finds it from its first letters on
const bothSpellings = (folded) => folded.replace(/\b(mount|mt)\b/g, "mount mt").replace(/\b(mountain|mtn)\b/g, "mountain mtn");
// and for telling whether a name begins with what was typed, each pair is cut to its short one
const shortSpelling = (folded) => folded.replace(/\bmount\b/g, "mt").replace(/\bmountain\b/g, "mtn");

// The rows whose names hold every word typed, each at the start of one of the name's words.
// Names that begin with what was typed come first, then the model's peaks, other summits and
// the rest in the order of KINDS, then the shorter name
export function findPlaces(rows, query, limit = 8) {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(" ");
  const start = shortSpelling(q);
  const hits = [];
  for (const row of rows) {
    row.folded ??= fold(row.name);
    const name = ` ${bothSpellings(row.folded)}`;
    if (!words.every((w) => name.includes(` ${w}`))) continue;
    hits.push({ row, starts: shortSpelling(row.folded).startsWith(start) ? 0 : 1, kind: KINDS.indexOf(row.kind) });
  }
  hits.sort((a, b) => a.starts - b.starts || a.kind - b.kind || a.row.name.length - b.row.name.length || a.row.name.localeCompare(b.row.name));
  return hits.slice(0, limit).map((h) => h.row);
}

// Wire up the box and its list. `rows` are the places known from the start; `load` fetches
// the full list the first time the box is used. `pick` gets the row chosen, and `clear` is
// called when the box is emptied
export function buildSearch({ box, list, rows, load, pick, clear }) {
  let all = rows;
  let loading = null;
  let failed = false;
  let found = [];
  let active = -1;

  const close = () => {
    list.hidden = true;
    box.setAttribute("aria-expanded", "false");
    box.removeAttribute("aria-activedescendant");
  };

  const setActive = (i) => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute("aria-selected", k === i));
    if (i < 0) box.removeAttribute("aria-activedescendant");
    else box.setAttribute("aria-activedescendant", list.children[i].id);
  };

  const render = () => {
    list.textContent = "";
    if (!box.value.trim()) {
      found = [];
      close();
      return;
    }
    found = findPlaces(all, box.value);
    found.forEach((row, i) => {
      const li = document.createElement("li");
      li.id = `search-opt-${i}`;
      li.setAttribute("role", "option");
      const name = document.createElement("span");
      name.textContent = row.name;
      const detail = document.createElement("span");
      detail.textContent = row.detail;
      li.append(name, detail);
      li.addEventListener("click", () => choose(i));
      list.append(li);
    });
    if (!found.length) {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-disabled", "true");
      if (failed) li.textContent = "The place names didn't load, so only the peaks can be found for now.";
      else li.textContent = loading && all === rows ? "Loading place names..." : "No peak, trailhead or camp by that name on this map.";
      list.append(li);
    }
    list.hidden = false;
    box.setAttribute("aria-expanded", "true");
    setActive(found.length ? 0 : -1);
  };

  const choose = (i) => {
    const row = found[i];
    if (!row) return;
    box.value = row.name;
    // selected, so that the next thing typed takes its place
    box.select();
    close();
    // a phone's keyboard would sit over the place just found
    if (matchMedia("(pointer: coarse)").matches) box.blur();
    pick(row);
  };

  box.addEventListener("focus", () => {
    box.select();
    loading ||= load().then(
      (full) => {
        all = full;
        failed = false;
        if (document.activeElement === box) render();
      },
      () => {
        // main.js has said why; the next visit to the box tries again
        loading = null;
        failed = true;
        if (document.activeElement === box) render();
      },
    );
  });
  box.addEventListener("input", () => {
    render();
    if (!box.value) clear();
  });
  box.addEventListener("blur", close);
  // a press on the list must not take the focus from the box before its click lands
  list.addEventListener("pointerdown", (e) => e.preventDefault());
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      close();
      return;
    }
    if (e.key === "Enter") {
      if (list.hidden) render();
      else choose(Math.max(active, 0));
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (list.hidden) {
      render();
      return;
    }
    if (!found.length) return;
    const step = e.key === "ArrowDown" ? 1 : -1;
    setActive((active + step + found.length) % found.length);
  });
}
