#!/usr/bin/env node
/**
 * Regenerate SVG-path map JSON under src/data/maps/ from Natural Earth
 * (public domain). Requires local GeoJSON inputs (see --help).
 *
 * One-off / maintainer script (needs `npm install --no-save d3-geo`).
 *
 * Prepare inputs (Natural Earth 50m, public domain), e.g.:
 *   curl -fsSL -o /tmp/ne_50m_countries.zip \
 *     https://naciscdn.org/naturalearth/50m/cultural/ne_50m_admin_0_countries.zip
 *   curl -fsSL -o /tmp/ne_50m_states.zip \
 *     https://naciscdn.org/naturalearth/50m/cultural/ne_50m_admin_1_states_provinces.zip
 *   # unzip + convert to GeoJSON, then:
 *   node scripts/generate-mapa-json.mjs \
 *     --countries /tmp/ne/countries50.geojson \
 *     --states /tmp/ne/states50.geojson
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  geoAlbers,
  geoConicConformal,
  geoConicEqualArea,
  geoMercator,
  geoPath,
} from "d3-geo";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, "..", "src", "data", "maps");

/** Slovak labels for ISO ids (Europe / Asia / Africa). USA uses USA_NAMES. */
const SK_NAMES = {
  // Europe
  AL: "Albánsko",
  AT: "Rakúsko",
  BA: "Bosna a Hercegovina",
  BE: "Belgicko",
  BG: "Bulharsko",
  BY: "Bielorusko",
  CH: "Švajčiarsko",
  CZ: "Česko",
  DE: "Nemecko",
  DK: "Dánsko",
  EE: "Estónsko",
  ES: "Španielsko",
  FI: "Fínsko",
  FR: "Francúzsko",
  GB: "Spojené kráľovstvo",
  GR: "Grécko",
  HR: "Chorvátsko",
  HU: "Maďarsko",
  IE: "Írsko",
  IS: "Island",
  IT: "Taliansko",
  LT: "Litva",
  LU: "Luxembursko",
  LV: "Lotyšsko",
  MD: "Moldavsko",
  ME: "Čierna Hora",
  MK: "Severné Macedónsko",
  NL: "Holandsko",
  NO: "Nórsko",
  PL: "Poľsko",
  PT: "Portugalsko",
  RO: "Rumunsko",
  RS: "Srbsko",
  SE: "Švédsko",
  SI: "Slovinsko",
  SK: "Slovensko",
  UA: "Ukrajina",
  XK: "Kosovo",
  // Asia (+ Russia)
  AE: "Spojené arabské emiráty",
  AF: "Afganistan",
  AM: "Arménsko",
  AZ: "Azerbajdžan",
  BD: "Bangladéš",
  BN: "Brunej",
  BT: "Bhután",
  CN: "Čína",
  "CN-TW": "Taiwan",
  CY: "Cyprus",
  GE: "Gruzínsko",
  ID: "Indonézia",
  IL: "Izrael",
  IN: "India",
  IQ: "Irak",
  IR: "Irán",
  JO: "Jordánsko",
  JP: "Japonsko",
  KG: "Kirgizsko",
  KH: "Kambodža",
  KP: "Severná Kórea",
  KR: "Južná Kórea",
  KW: "Kuvajt",
  KZ: "Kazachstan",
  LA: "Laos",
  LB: "Libanon",
  LK: "Srí Lanka",
  MM: "Mjanmarsko",
  MN: "Mongolsko",
  MY: "Malajzia",
  NP: "Nepál",
  OM: "Omán",
  PH: "Filipíny",
  PK: "Pakistan",
  PS: "Palestína",
  QA: "Katar",
  RU: "Rusko",
  SA: "Saudská Arábia",
  SY: "Sýria",
  TH: "Thajsko",
  TJ: "Tadžikistan",
  TL: "Východný Timor",
  TM: "Turkménsko",
  TR: "Turecko",
  TW: "Taiwan",
  UZ: "Uzbekistan",
  VN: "Vietnam",
  YE: "Jemen",
  // Africa (Seterra / GeoGuessr vgp/3163 country set)
  AO: "Angola",
  BF: "Burkina Faso",
  BI: "Burundi",
  BJ: "Benin",
  BW: "Botswana",
  CD: "Konžská demokratická republika",
  CF: "Stredoafrická republika",
  CG: "Kongo",
  CI: "Pobrežie Slonoviny",
  CM: "Kamerun",
  CV: "Kapverdy",
  DJ: "Džibutsko",
  DZ: "Alžírsko",
  EG: "Egypt",
  EH: "Západná Sahara",
  ER: "Eritrea",
  ET: "Etiópia",
  GA: "Gabon",
  GH: "Ghana",
  GM: "Gambia",
  GN: "Guinea",
  GQ: "Rovníková Guinea",
  GW: "Guinea-Bissau",
  KE: "Keňa",
  KM: "Komory",
  LR: "Libéria",
  LS: "Lesotho",
  LY: "Líbya",
  MA: "Maroko",
  MG: "Madagaskar",
  ML: "Mali",
  MR: "Mauritánia",
  MU: "Maurícius",
  MW: "Malawi",
  MZ: "Mozambik",
  NA: "Namíbia",
  NE: "Niger",
  NG: "Nigéria",
  RW: "Rwanda",
  SC: "Seychely",
  SD: "Sudán",
  SL: "Sierra Leone",
  SN: "Senegal",
  SO: "Somálsko",
  SS: "Južný Sudán",
  ST: "Svätý Tomáš a Princov ostrov",
  SZ: "Eswatini",
  TD: "Čad",
  TG: "Togo",
  TN: "Tunisko",
  TZ: "Tanzánia",
  UG: "Uganda",
  ZA: "Južná Afrika",
  ZM: "Zambia",
  ZW: "Zimbabwe",
};

const USA_NAMES = {
  AL: "Alabama",
  AK: "Aljaška",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "Kalifornia",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Havaj",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "Severná Karolína",
  ND: "Severná Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvánia",
  RI: "Rhode Island",
  SC: "Južná Karolína",
  SD: "Južná Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virgínia",
  WA: "Washington",
  WV: "Západná Virgínia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

const EUROPE_IDS = new Set([
  "AL", "AT", "BA", "BE", "BG", "BY", "CH", "CZ", "DE", "DK", "EE", "ES", "FI",
  "FR", "GB", "GR", "HR", "HU", "IE", "IS", "IT", "LT", "LU", "LV", "MD", "ME",
  "MK", "NL", "NO", "PL", "PT", "RO", "RS", "SE", "SI", "SK", "UA", "XK",
]);

const ASIA_EXTRA = new Set(["RU"]); // Natural Earth tags Russia as Europe
const ASIA_EXCLUDE_NAMES = new Set([
  "N. Cyprus",
  "Northern Cyprus",
  "Siachen Glacier",
  "Ashmore and Cartier Is.",
  "Indian Ocean Ter.",
  "S. Geo. and the Is.",
  "Macao",
  "Hong Kong",
]);
const ASIA_EXCLUDE_IDS = new Set(["MO", "HK"]);

/** Seterra “Africa: Countries” (55) — stable ISO ids. */
const AFRICA_IDS = new Set([
  "DZ", "AO", "BJ", "BW", "BF", "BI", "CM", "CV", "CF", "TD", "KM", "CD", "DJ",
  "EG", "GQ", "ER", "SZ", "ET", "GA", "GH", "GN", "GW", "CI", "KE", "LS", "LR",
  "LY", "MG", "MW", "ML", "MR", "MU", "MA", "MZ", "NA", "NE", "NG", "CG", "RW",
  "SN", "SC", "SL", "SO", "ZA", "SS", "SD", "ST", "TZ", "GM", "TG", "TN", "UG",
  "EH", "ZM", "ZW",
]);

/** Island states drawn in clickable insets (too small in true scale). */
const AFRICA_INSET_IDS = new Set(["CV", "KM", "MU", "ST", "SC"]);

function parseArgs(argv) {
  const out = { countries: null, states: null, only: null };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--countries") out.countries = argv[++i];
    else if (a === "--states") out.states = argv[++i];
    else if (a === "--only") out.only = argv[++i];
    else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

function cleanStr(value) {
  if (value == null) return value;
  if (typeof value !== "string") return value;
  return value.replace(/\0/g, "").trim();
}

function isoOf(props) {
  // Keep Taiwan id stable with prior quiz data (Natural Earth 50m: ISO_A2=CN-TW, ISO_A2_EH=TW).
  const adm0 = cleanStr(props.ADM0_A3);
  const name = cleanStr(props.NAME);
  const admin = cleanStr(props.ADMIN);
  if (adm0 === "TWN" || name === "Taiwan" || admin === "Taiwan") {
    return "CN-TW";
  }
  const raw = cleanStr(props.ISO_A2_EH) || cleanStr(props.ISO_A2) || adm0;
  if (!raw || raw === "-99") {
    if (adm0 && adm0 !== "-99") return adm0;
    return null;
  }
  return raw;
}

/**
 * Natural Earth / mapshaper GeoJSON uses RFC7946 winding (CCW exteriors).
 * d3-geo expects the opposite on the sphere — reverse rings so fitExtent/path work.
 */
function rewindGeometry(geometry) {
  if (!geometry) return geometry;
  const rev = (ring) => ring.slice().reverse();
  if (geometry.type === "Polygon") {
    return { type: "Polygon", coordinates: geometry.coordinates.map(rev) };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map((poly) => poly.map(rev)),
    };
  }
  return geometry;
}

/** Drop MultiPolygon parts whose ring centroid is south of minLat (e.g. ZA Prince Edward Is.). */
function dropPartsSouthOf(geometry, minLat) {
  if (!geometry || geometry.type !== "MultiPolygon") return geometry;
  const kept = geometry.coordinates.filter((poly) => {
    const ring = poly[0];
    if (!ring?.length) return false;
    let sy = 0;
    for (const [, y] of ring) sy += y;
    return sy / ring.length >= minLat;
  });
  if (!kept.length) return null;
  return kept.length === 1
    ? { type: "Polygon", coordinates: kept[0] }
    : { type: "MultiPolygon", coordinates: kept };
}

function roundPath(d, digits = 0) {
  if (!d) return "";
  const f = (n) => Number(Number(n).toFixed(digits)).toString();
  return d.replace(/-?\d+\.\d+/g, f);
}

/** Clip MultiPolygon/Polygon to lon/lat bbox (simple vertex filter + ring rebuild). */
function clipToBBox(geometry, [minLon, minLat, maxLon, maxLat]) {
  const inside = ([lon, lat]) =>
    lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;

  const clipRing = (ring) => {
    const out = [];
    for (let i = 0; i < ring.length - 1; i += 1) {
      const a = ring[i];
      const b = ring[i + 1];
      const ain = inside(a);
      const bin = inside(b);
      if (ain) out.push(a);
      if (ain !== bin) {
        // lerp edge to bbox edge (coarse but good enough for quiz silhouettes)
        const t = edgeHit(a, b, [minLon, minLat, maxLon, maxLat]);
        if (t) out.push(t);
      }
    }
    if (out.length >= 3) {
      const first = out[0];
      const last = out[out.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) out.push(first);
      return out;
    }
    return null;
  };

  const clipPolygon = (coords) => {
    const rings = [];
    for (const ring of coords) {
      const c = clipRing(ring);
      if (c) rings.push(c);
    }
    return rings.length ? rings : null;
  };

  if (geometry.type === "Polygon") {
    const c = clipPolygon(geometry.coordinates);
    return c ? { type: "Polygon", coordinates: c } : null;
  }
  if (geometry.type === "MultiPolygon") {
    const polys = [];
    for (const poly of geometry.coordinates) {
      const c = clipPolygon(poly);
      if (c) polys.push(c);
    }
    if (!polys.length) return null;
    return polys.length === 1
      ? { type: "Polygon", coordinates: polys[0] }
      : { type: "MultiPolygon", coordinates: polys };
  }
  return geometry;
}

function edgeHit(a, b, bbox) {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  // Find first intersection with bbox boundary along segment a→b
  const candidates = [];
  const pushIf = (t, lon, lat) => {
    if (t > 0 && t < 1) candidates.push([t, [lon, lat]]);
  };
  const [x1, y1] = a;
  const [x2, y2] = b;
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx !== 0) {
    let t = (minLon - x1) / dx;
    let y = y1 + t * dy;
    if (y >= minLat && y <= maxLat) pushIf(t, minLon, y);
    t = (maxLon - x1) / dx;
    y = y1 + t * dy;
    if (y >= minLat && y <= maxLat) pushIf(t, maxLon, y);
  }
  if (dy !== 0) {
    let t = (minLat - y1) / dy;
    let x = x1 + t * dx;
    if (x >= minLon && x <= maxLon) pushIf(t, x, minLat);
    t = (maxLat - y1) / dy;
    x = x1 + t * dx;
    if (x >= minLon && x <= maxLon) pushIf(t, x, maxLat);
  }
  if (!candidates.length) return null;
  candidates.sort((u, v) => u[0] - v[0]);
  return candidates[0][1];
}

/** Drop rings/polygons whose centroid falls outside bbox (cleaner than edge clip for overseas). */
function filterByCentroid(geometry, [minLon, minLat, maxLon, maxLat]) {
  const ok = (coords) => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    const ring = coords[0];
    for (const [x, y] of ring) {
      sx += x;
      sy += y;
      n += 1;
    }
    if (!n) return false;
    const cx = sx / n;
    const cy = sy / n;
    return cx >= minLon && cx <= maxLon && cy >= minLat && cy <= maxLat;
  };

  if (geometry.type === "Polygon") {
    return ok(geometry.coordinates) ? geometry : null;
  }
  if (geometry.type === "MultiPolygon") {
    const polys = geometry.coordinates.filter(ok);
    if (!polys.length) return null;
    return polys.length === 1
      ? { type: "Polygon", coordinates: polys[0] }
      : { type: "MultiPolygon", coordinates: polys };
  }
  return geometry;
}

function featureCollection(features) {
  return { type: "FeatureCollection", features };
}

/** Rewrite lon < 0 → lon+360 when a feature also has lon > 90 (dateline wrap, e.g. Russia). */
function unwrapDateline(geometry) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  const visit = (coords) => {
    if (typeof coords[0] === "number") {
      minLon = Math.min(minLon, coords[0]);
      maxLon = Math.max(maxLon, coords[0]);
      return;
    }
    for (const c of coords) visit(c);
  };
  visit(geometry.coordinates);
  if (!(minLon < -10 && maxLon > 90)) return geometry;

  const shift = (coords) => {
    if (typeof coords[0] === "number") {
      const lon = coords[0] < 0 ? coords[0] + 360 : coords[0];
      return [lon, coords[1]];
    }
    return coords.map(shift);
  };
  return { type: geometry.type, coordinates: shift(geometry.coordinates) };
}

function pathFromProjection(projection, feature, digits = 0) {
  const p = geoPath(projection);
  return roundPath(p(feature) || "", digits);
}

function sortRegions(regions) {
  return regions.slice().sort((a, b) => a.name.localeCompare(b.name, "sk"));
}

function writeDataset(dataset) {
  const file = path.join(OUT_DIR, `${dataset.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(dataset)}\n`);
  console.log(`wrote ${file} (${dataset.regions.length} regions)`);
}

function buildUsa(statesFc) {
  const width = 960;
  const height = 620;
  const features = statesFc.features.filter((f) => {
    const p = f.properties;
    const admin = p.admin || p.ADMIN;
    const postal = p.postal;
    return (
      (admin === "United States of America" || p.iso_a2 === "US") &&
      postal &&
      USA_NAMES[postal] &&
      (p.type === "State" || p.type_en === "State" || !p.type)
    );
  });

  // Deduplicate by postal
  const byPostal = new Map();
  for (const f of features) {
    const id = f.properties.postal;
    if (!byPostal.has(id)) byPostal.set(id, f);
  }
  const states = [...byPostal.values()];
  const lower48 = states.filter((f) => !["AK", "HI"].includes(f.properties.postal));
  const alaska = byPostal.get("AK");
  const hawaii = byPostal.get("HI");
  if (!alaska || !hawaii || lower48.length !== 48) {
    throw new Error(
      `USA feature count unexpected: lower48=${lower48.length} AK=${!!alaska} HI=${!!hawaii}`,
    );
  }

  // Contiguous US — leave a clear bottom band so AK/HI are not cramped under CA/TX
  const mainExtent = [
    [48, 24],
    [width - 48, height - 200],
  ];
  const lower48Proj = geoAlbers()
    .rotate([96, 0])
    .center([0, 38])
    .parallels([29.5, 45.5])
    .fitExtent(mainExtent, featureCollection(lower48));

  // Alaska inset — bottom-left corner, smaller, with air under the mainland
  const akBox = [
    [28, height - 175],
    [250, height - 22],
  ];
  const akProj = geoAlbers()
    .rotate([154, 0])
    .center([-2, 58.5])
    .parallels([55, 65])
    .fitExtent(akBox, alaska);

  // Hawaii inset — to the right of Alaska (not under the Rockies), clear gap from AK
  const hiBox = [
    [275, height - 135],
    [430, height - 30],
  ];
  const hiProj = geoAlbers()
    .rotate([157, 0])
    .center([-3, 19.9])
    .parallels([8, 18])
    .fitExtent(hiBox, hawaii);

  const regions = [];
  for (const f of lower48) {
    const id = f.properties.postal;
    regions.push({
      id,
      name: USA_NAMES[id],
      d: pathFromProjection(lower48Proj, f),
    });
  }
  regions.push({
    id: "AK",
    name: USA_NAMES.AK,
    d: pathFromProjection(akProj, alaska),
  });
  regions.push({
    id: "HI",
    name: USA_NAMES.HI,
    d: pathFromProjection(hiProj, hawaii),
  });

  return {
    id: "usa",
    title: "USA – 50 štátov",
    viewBox: `0 0 ${width} ${height}`,
    attribution: "Natural Earth 50m (public domain)",
    note: "Aljaška a Havaj sú vo vlastných insetoch s väčším odstupom od pevniny.",
    regions: sortRegions(regions.filter((r) => r.d)),
  };
}

function buildEurope(countriesFc) {
  const width = 900;
  const height = 780;
  // Europe croplines: Iceland→Urals edge, Maghreb fringe→north Norway (no Russia, no Turkey)
  const EUROPE_BBOX = [-25, 34.2, 40, 71.5];

  const selected = [];
  for (const f of countriesFc.features) {
    const id = isoOf(f.properties);
    const name = f.properties.NAME || f.properties.ADMIN;
    if (!id || !EUROPE_IDS.has(id)) continue;
    if (name === "Russia" || id === "RU") continue;
    let geom = filterByCentroid(f.geometry, EUROPE_BBOX);
    if (!geom) continue;
    // Extra clip for France/UK/Norway overseas leftovers
    if (["FR", "GB", "NO", "ES", "PT", "NL", "DK"].includes(id)) {
      geom = clipToBBox(geom, EUROPE_BBOX) || geom;
      geom = filterByCentroid(geom, EUROPE_BBOX) || geom;
    }
    selected.push({
      type: "Feature",
      properties: { ...f.properties, _id: id },
      geometry: geom,
    });
  }

  // Classic Europe atlas look (EPSG-style conic), without Russia stub.
  const proj = geoConicConformal()
    .parallels([40, 65])
    .rotate([-10, 0])
    .center([0, 52])
    .fitExtent(
      [
        [22, 22],
        [width - 22, height - 22],
      ],
      featureCollection(selected),
    );

  const regions = selected.map((f) => {
    const id = f.properties._id;
    return {
      id,
      name: SK_NAMES[id] || f.properties.NAME_EN || f.properties.NAME,
      d: pathFromProjection(proj, f),
    };
  });

  return {
    id: "europa",
    title: "Európa – krajiny",
    viewBox: `0 0 ${width} ${height}`,
    attribution: "Natural Earth 50m (public domain)",
    note: "Rusko je v ázijskom kvíze (celé územie). Cyprus a Turecko sú v ázijskom kvíze. Bez drobných mikrostátov mimo 50m dát.",
    regions: sortRegions(regions.filter((r) => r.d)),
  };
}

function buildAsia(countriesFc) {
  const width = 1100;
  const height = 700;
  // Keep Middle East→Japan, Russia north; clip far Pacific leftovers lightly
  const ASIA_BBOX = [25, 0, 190, 78];

  const selected = [];
  for (const f of countriesFc.features) {
    const props = f.properties;
    const id = isoOf(props);
    const name = props.NAME || props.ADMIN;
    if (!id) continue;
    if (
      ASIA_EXCLUDE_NAMES.has(name) ||
      ASIA_EXCLUDE_NAMES.has(props.ADMIN) ||
      ASIA_EXCLUDE_IDS.has(id)
    ) {
      continue;
    }
    const isAsia =
      props.CONTINENT === "Asia" ||
      props.REGION_UN === "Asia" ||
      ASIA_EXTRA.has(id);
    if (!isAsia) continue;
    // Skip tiny non-country scraps without Slovak name / ISO
    if (!SK_NAMES[id]) continue;

    let geom = unwrapDateline(f.geometry);
    // Drop far-west scraps for non-Russia; keep full unwrapped Russia.
    if (id !== "RU") {
      const filtered = filterByCentroid(geom, ASIA_BBOX);
      if (filtered) geom = filtered;
    }

    selected.push({
      type: "Feature",
      properties: { ...props, _id: id },
      geometry: geom,
    });
  }

  // Ensure Russia present
  if (!selected.some((f) => f.properties._id === "RU")) {
    throw new Error("Russia missing from Asia selection");
  }

  // Center on Asia; unwrapped Russia (lon up to ~190) sits on the right.
  const proj = geoMercator()
    .rotate([-95, 0])
    .fitExtent(
      [
        [16, 16],
        [width - 16, height - 16],
      ],
      featureCollection(selected),
    );

  const regions = selected.map((f) => {
    const id = f.properties._id;
    return {
      id,
      name: SK_NAMES[id] || f.properties.NAME_EN || f.properties.NAME,
      d: pathFromProjection(proj, f),
    };
  });

  return {
    id: "azia",
    title: "Ázia – krajiny",
    viewBox: `0 0 ${width} ${height}`,
    attribution: "Natural Earth 50m (public domain)",
    note: "Vrátane celého Ruska. Vynechaný Severný Cyprus. Malé ostrovné štáty mimo Natural Earth 50m nie sú zahrnuté.",
    regions: sortRegions(regions.filter((r) => r.d)),
  };
}

function buildAfrica(countriesFc) {
  const width = 920;
  const height = 1000;

  const byId = new Map();
  for (const f of countriesFc.features) {
    const props = f.properties;
    const id = isoOf(props);
    if (!id || !AFRICA_IDS.has(id)) continue;
    let geom = rewindGeometry(f.geometry);
    // Drop ZA Prince Edward Islands so the school-map silhouette is not stretched south.
    if (id === "ZA") geom = dropPartsSouthOf(geom, -35.5) || geom;
    byId.set(id, {
      type: "Feature",
      properties: { ...props, _id: id },
      geometry: geom,
    });
  }

  const missing = [...AFRICA_IDS].filter((id) => !byId.has(id));
  if (missing.length) {
    throw new Error(`Africa missing countries: ${missing.join(", ")}`);
  }
  if (!byId.has("EH")) {
    throw new Error("Western Sahara (EH) missing from Africa selection");
  }

  const mainland = [...byId.values()].filter(
    (f) => !AFRICA_INSET_IDS.has(f.properties._id),
  );

  // Africa Albers (conic equal-area) — familiar school / Seterra silhouette.
  // Left margin: CV/ST insets. Right margin: KM/MU/SC insets (clear of Madagascar/Horn).
  const mainProj = geoConicEqualArea()
    .parallels([20, -23])
    .rotate([-25, 0])
    .fitExtent(
      [
        [100, 28],
        [width - 155, height - 28],
      ],
      featureCollection(mainland),
    );

  const regions = [];
  for (const f of mainland) {
    const id = f.properties._id;
    regions.push({
      id,
      name: SK_NAMES[id] || cleanStr(f.properties.NAME_EN) || cleanStr(f.properties.NAME),
      d: pathFromProjection(mainProj, f),
    });
  }

  /** Inset boxes in ocean padding — large enough to click; stacked clear of mainland. */
  const insets = [
    { id: "CV", box: [[16, 240], [96, 345]] }, // Atlantic, west of Senegal
    { id: "ST", box: [[28, 390], [108, 500]] }, // Gulf of Guinea strip
    { id: "SC", box: [[790, 390], [904, 510]] }, // NE of Horn / Madagascar
    { id: "KM", box: [[790, 560], [904, 680]] }, // east of Mozambique Channel
    { id: "MU", box: [[790, 760], [904, 910]] }, // east of Madagascar
  ];

  for (const { id, box } of insets) {
    const f = byId.get(id);
    const proj = geoMercator().fitExtent(box, f);
    regions.push({
      id,
      name: SK_NAMES[id],
      d: pathFromProjection(proj, f, 1),
    });
  }

  const out = sortRegions(regions.filter((r) => r.d));
  if (out.length !== AFRICA_IDS.size) {
    throw new Error(
      `Africa region count ${out.length} !== expected ${AFRICA_IDS.size}`,
    );
  }

  return {
    id: "afrika",
    title: "Afrika – krajiny",
    viewBox: `0 0 ${width} ${height}`,
    attribution: "Natural Earth 50m (public domain)",
    note: "55 krajín ako Seterra Africa: Countries. Vrátane Západnej Sahary. Kapverdy, Komory, Maurícius, Seychely a Svätý Tomáš sú v insetoch. Bez Somalilandu.",
    regions: out,
  };
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help || !args.countries || !args.states) {
    console.log(`Usage: node scripts/generate-mapa-json.mjs --countries <geojson> --states <geojson> [--only usa|europa|azia|afrika]
Natural Earth 50m admin_0 countries + admin_1 states/provinces (public domain).
GeoJSON rings are rewound for d3-geo (spherical winding).`);
    process.exit(args.help ? 0 : 1);
  }

  const countries = JSON.parse(fs.readFileSync(args.countries, "utf8"));
  const states = JSON.parse(fs.readFileSync(args.states, "utf8"));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const only = args.only;
  if (!only || only === "usa") writeDataset(buildUsa(states));
  if (!only || only === "europa") writeDataset(buildEurope(countries));
  if (!only || only === "azia") writeDataset(buildAsia(countries));
  if (!only || only === "afrika") writeDataset(buildAfrica(countries));
}

main();
