/**
 * Circuits from map outlines: bacinger/f1-circuits (MIT, GeoJSON centre lines) → public/tracks/outline_<id>/track_data.json.
 * The road is flat, a constant width, with generic run-off and barriers; the game draws its procedural scene round it.
 * Elevation, banking, pit lanes and DRS zones are not in the data. Racing line = centre line.
 *
 *   node scripts/tracks/build-outline-tracks.mjs <path to a clone of bacinger/f1-circuits>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";

const src = process.argv[2];
if (!src) throw new Error("give the path to a clone of bacinger/f1-circuits");

// dataset id, our id, name, country, city, road width (m), street circuit
const CIRCUITS = [
  ["mc-1929", "monaco", "Monaco", "Monaco", "Monte Carlo", 10, true],
  ["nl-1948", "zandvoort", "Zandvoort", "Netherlands", "Zandvoort", 11],
  ["hu-1986", "hungaroring", "Hungaroring", "Hungary", "Budapest", 12],
  ["us-2012", "austin", "Circuit of the Americas", "USA", "Austin", 13],
  ["cn-2004", "shanghai", "Shanghai", "China", "Shanghai", 13],
  ["br-1940", "interlagos", "Interlagos", "Brazil", "São Paulo", 12],
  ["mx-1962", "mexico_city", "Hermanos Rodríguez", "Mexico", "Mexico City", 12],
  ["sg-2008", "marina_bay", "Marina Bay", "Singapore", "Singapore", 11, true],
  ["es-1991", "barcelona", "Barcelona-Catalunya", "Spain", "Barcelona", 12],
  ["us-2022", "miami", "Miami", "USA", "Miami", 12, true],
  ["jp-1962", "suzuka", "Suzuka", "Japan", "Suzuka", 12],
  ["qa-2004", "lusail", "Lusail", "Qatar", "Lusail", 12],
  ["ae-2009", "yas_marina", "Yas Marina", "United Arab Emirates", "Abu Dhabi", 13],
  ["gb-1948", "silverstone", "Silverstone", "United Kingdom", "Silverstone", 14],
  ["bh-2002", "bahrain", "Bahrain", "Bahrain", "Sakhir", 14],
  ["ca-1978", "montreal", "Gilles-Villeneuve", "Canada", "Montreal", 11],
  ["sa-2021", "jeddah", "Jeddah Corniche", "Saudi Arabia", "Jeddah", 11, true],
  ["be-1925", "spa", "Spa-Francorchamps", "Belgium", "Spa", 12],
  ["au-1953", "albert_park", "Albert Park", "Australia", "Melbourne", 12],
  ["az-2016", "baku", "Baku", "Azerbaijan", "Baku", 11, true],
  ["it-1953", "imola", "Imola", "Italy", "Imola", 11],
  ["at-1969", "spielberg", "Red Bull Ring", "Austria", "Spielberg", 12],
  ["us-2023", "las_vegas", "Las Vegas", "USA", "Las Vegas", 13, true],
  ["it-1922", "monza", "Monza", "Italy", "Monza", 12],
  ["pt-2008", "algarve", "Algarve", "Portugal", "Portimão", 13],
  ["pt-1972", "estoril", "Estoril", "Portugal", "Estoril", 12],
  ["br-1977", "jacarepagua", "Jacarepaguá", "Brazil", "Rio de Janeiro", 12],
  ["it-1914", "mugello", "Mugello", "Italy", "Scarperia", 12],
  ["ar-1952", "buenos_aires", "Oscar y Juan Gálvez", "Argentina", "Buenos Aires", 12],
];

const LAT = [-12, -8, -5, -2.5, 0, 2.5, 5, 8, 12];
const r3 = (v) => Math.round(v * 1000) / 1000;
const arr = (v) => [r3(v.x), r3(v.y), r3(v.z)];
const indexPath = "public/tracks/index.json";
const index = JSON.parse(readFileSync(indexPath, "utf8")).filter((e) => !e.id.startsWith("outline_"));

for (const [sourceId, key, name, country, city, width, street] of CIRCUITS) {
  const feature = JSON.parse(readFileSync(join(src, "circuits", `${sourceId}.geojson`), "utf8")).features[0];
  const coords = feature.geometry.coordinates;
  const [lon0, lat0] = coords[0];
  const pts = coords.map(([lon, lat]) => new THREE.Vector3((lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), 0, -(lat - lat0) * 110540));
  if (pts[0].distanceTo(pts[pts.length - 1]) < 3) pts.pop();
  const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal");
  curve.arcLengthDivisions = 20000;
  // The outline is scaled to the published lap length
  const scale = feature.properties.length / curve.getLength();
  const L = r3(curve.getLength() * scale);
  const n = Math.round(L / 5);
  const ds = L / n;
  const P = Array.from({ length: n }, (_, i) => curve.getPointAt(i / n).multiplyScalar(scale));
  const T = P.map((_, i) => P[(i + 1) % n].clone().sub(P[(i - 1 + n) % n]).normalize());
  const R = T.map((t) => new THREE.Vector3(-t.z, 0, t.x));
  // Signed curvature (1/m), + turning right, smoothed
  const rawK = T.map((_, i) => {
    const a = T[(i - 1 + n) % n];
    const b = T[(i + 1) % n];
    return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z) / (2 * ds);
  });
  const k = rawK.map((_, i) => (rawK[(i - 1 + n) % n] + 2 * rawK[i] + rawK[(i + 1) % n]) / 4);
  const runoff = street ? 0.5 : 8;
  const wall = width / 2 + (street ? 1.5 : 11);

  const turnOf = new Array(n).fill(0);
  const turns = [];
  for (let i = 0; i < n; i++) {
    if (Math.abs(k[i]) < 1 / 220) continue;
    const side = Math.sign(k[i]);
    let j = i;
    let angle = 0;
    let apex = i;
    while (j < n && Math.abs(k[j]) >= 1 / 220 && Math.sign(k[j]) === side) {
      angle += Math.abs(k[j]) * ds;
      if (Math.abs(k[j]) > Math.abs(k[apex])) apex = j;
      j++;
    }
    if (angle > (25 * Math.PI) / 180) {
      const number = turns.length + 1;
      for (let q = i; q < j; q++) turnOf[q] = number;
      const radius = Math.round(1 / Math.abs(k[apex]));
      const speed = Math.round(Math.min(320, Math.sqrt(3.2 * 9.81 * radius) * 3.6));
      const direction = side > 0 ? "right" : "left";
      turns.push({ number, name: `Turn ${number}`, complexName: `Turn ${number}`, sector: Math.min(3, 1 + Math.floor((3 * apex) / n)), elevationM: 0, bankingDeg: 0, apexSpeedKmh: speed, gear: Math.max(1, Math.min(8, Math.round(speed / 42))), direction, radiusM: radius, angleDeg: Math.round((angle * 180) / Math.PI), description: `${direction === "right" ? "Right" : "Left"}-hander.`, sApprox: Math.round(apex * ds) });
    }
    i = j - 1;
  }

  const samples = P.map((p, i) => {
    const bend = Math.abs(k[i]) > 1 / 150 ? 1 : 0;
    return { s: r3(i * ds), p: arr(p), r: arr(p), t: arr(T[i]), yProf: LAT.map(() => 0), ro: 0, w: width, b: 0, g: 1,
      v: Math.round(Math.min(330, Math.sqrt((3.2 * 9.81) / Math.max(Math.abs(k[i]), 1e-4)) * 3.6)), gas: 1, brk: 0,
      sec: Math.min(3, 1 + Math.floor((3 * i) / n)), turn: turnOf[i], zone: "main_straight", kL: bend, kR: bend,
      rL: runoff, rR: runoff, gL: 0, gR: 0, wL: wall, wR: wall };
  });
  const edge = (i, d) => P[i].clone().addScaledVector(R[i], d);
  const gate = (i) => ({ s: r3(i * ds), left: arr(edge(i, -width / 2)), right: arr(edge(i, width / 2)), normal: arr(T[i]) });
  const every = (count) => Array.from({ length: count }, (_, c) => Math.round((c * n) / count) % n);
  const boundary = Array.from({ length: Math.floor(L / 10) }, (_, q) => Math.round((q * 10) / ds) % n);
  const spawnGrid = Array.from({ length: 20 }, (_, q) => {
    const s = L - 11.6 - 8 * q;
    const i = Math.floor(s / ds) % n;
    const lateral = (q % 2 ? -1 : 1) * Math.min(3.4, width / 2 - 2);
    const pos = P[i].clone().lerp(P[(i + 1) % n], s / ds - Math.floor(s / ds)).addScaledVector(R[i], lateral);
    pos.y = 0.11;
    return { slot: q + 1, s: r3(s), lateral, position: arr(pos), yawRad: r3(Math.atan2(T[i].x, T[i].z)), forward: arr(T[i]) };
  });
  const cameras = every(12).map((i, c) => {
    const pos = edge(i, wall + 4).setY(9);
    return { name: `TV ${c + 1}`, position: arr(pos), forward: arr(P[(i + 6) % n].clone().sub(pos).normalize()), up: [0, 1, 0], minFov: 12, maxFov: 48, inPoint: r3(c / 12), outPoint: r3((c + 1) / 12) };
  });
  let area = 0;
  for (let i = 0; i < n; i++) area += P[i].x * P[(i + 1) % n].z - P[(i + 1) % n].x * P[i].z;
  const direction = area > 0 ? "clockwise" : "anticlockwise";
  const id = `outline_${key}`;
  const credit = { title: `${feature.properties.Name} outline`, author: "Tomislav Bacinger (f1-circuits)", url: "https://github.com/bacinger/f1-circuits", short: null, license: "MIT", licenseUrl: "https://github.com/bacinger/f1-circuits/blob/master/LICENSE.md" };
  const data = {
    metadata: { id, name: `${name} — Outline`, shortName: name, description: `${name} from a map outline: flat, constant width, generic scenery.`, country, city, lengthMeters: L, widthMeters: `${width}m`, pitboxes: 20, direction, author: credit.author, originOffset: [0, 0, 0], baseAltitudeM: feature.properties.altitude ?? 0, latProfileOffsets: LAT, sampleSpacingM: r3(ds), elevationRangeM: [0, 0], surfaces: { roadGrip: 1, tarmacGrip: 0.75, kerbGrip: 0.96 }, credit, racingLine: { method: "centre line" } },
    drsZones: [], cameras, turns,
    sectors: [0, 1, 2].map((q) => ({ id: q + 1, startS: r3((q * L) / 3), endS: r3(((q + 1) * L) / 3), gate: gate(Math.round((q * n) / 3) % n) })),
    checkpoints: every(22).map((i, c) => ({ ...gate(i), id: c })),
    spawnGrid,
    pitLane: { entryS: r3(L - 300), exitS: 250, widthM: 12, centerline: [] },
    boundaries: { spacingM: 10, left: boundary.map((i) => arr(edge(i, -width / 2))), right: boundary.map((i) => arr(edge(i, width / 2))), wallLeft: boundary.map((i) => arr(edge(i, -wall))), wallRight: boundary.map((i) => arr(edge(i, wall))) },
    samples,
  };
  mkdirSync(`public/tracks/${id}`, { recursive: true });
  writeFileSync(`public/tracks/${id}/track_data.json`, JSON.stringify(data));
  index.push({ id, name, layout: "Outline (flat)", country, city, lengthM: L, turns: turns.length, direction, dataUrl: `/tracks/${id}/track_data.json`, credit, quality: "sketchfab", ...(street ? { type: "street" } : {}) });
  console.log(`${id}: ${(L / 1000).toFixed(3)} km, ${turns.length} turns, outline scaled x${scale.toFixed(3)}`);
}
writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
