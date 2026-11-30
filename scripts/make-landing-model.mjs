// Makes the landing page's sample 3D preview from a STEP file, in the same LHRM mesh format the
// upload worker (public/workers/model-preview.js) writes for students, so the landing page shows
// exactly what a Partner sees.
//
//   node scripts/make-landing-model.mjs <model.step> [out=public/landing/sample-model.mesh.gz]
//
// It loads the importer the worker uses, from public/vendor, so a patched build is picked up.

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";

const [input, output = "public/landing/sample-model.mesh.gz"] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node scripts/make-landing-model.mjs <model.step> [out]");
  process.exit(1);
}

const DEFAULT_COLOR = [0.62, 0.65, 0.69];
// As in the worker: OpenCascade's colours are linear, the preview's are sRGB.
const toSrgb = (color) => color.map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
const worker = readFileSync("public/workers/model-preview.js", "utf8");
const vendor = worker.match(/const OCCT = "\/(vendor\/[^"]+)\/";/)?.[1];
if (!vendor) throw new Error("Couldn't find the importer path in the worker");
const script = readdirSync(join("public", vendor)).find((name) => name.endsWith(".js") && !name.startsWith("license"));
const occtimportjs = createRequire(import.meta.url)(join(process.cwd(), "public", vendor, script));
const occt = await occtimportjs({ locateFile: (name) => join(process.cwd(), "public", vendor, name) });

const result = occt.ReadStepFile(new Uint8Array(readFileSync(input)), null);
if (!result.success) throw new Error("The importer couldn't read the file");

// Same grouping as the worker: one group per colour.
const groups = new Map();
for (const mesh of result.meshes) {
  const positions = mesh.attributes.position.array;
  const index = mesh.index.array;
  const faces = mesh.brep_faces?.length ? mesh.brep_faces : [{ first: 0, last: index.length / 3 - 1, color: null }];
  const remaps = new Map();
  for (const face of faces) {
    const color = face.color ? toSrgb(face.color) : mesh.color ? toSrgb(mesh.color) : DEFAULT_COLOR;
    const key = color.map((c) => Math.round(c * 255)).join(",");
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { color, positions: [], indices: [] }));
    let remap = remaps.get(key);
    if (!remap) remaps.set(key, (remap = new Int32Array(positions.length / 3).fill(-1)));
    for (let i = face.first * 3; i <= face.last * 3 + 2; i++) {
      const vertex = index[i];
      if (remap[vertex] === -1) {
        remap[vertex] = group.positions.length / 3;
        group.positions.push(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
      }
      group.indices.push(remap[vertex]);
    }
  }
}
const kept = [...groups.values()].filter((group) => group.indices.length > 0);

let size = 16;
for (const group of kept) size += 20 + group.positions.length * 4 + group.indices.length * 4;
const buffer = new ArrayBuffer(size);
const view = new DataView(buffer);
new Uint8Array(buffer).set([76, 72, 82, 77]);
view.setUint32(4, 1, true);
view.setUint32(8, 0, true);
view.setUint32(12, kept.length, true);
let offset = 16;
for (const group of kept) {
  group.color.forEach((c, i) => view.setFloat32(offset + i * 4, c, true));
  view.setUint32(offset + 12, group.positions.length / 3, true);
  view.setUint32(offset + 16, group.indices.length, true);
  offset += 20;
  new Float32Array(buffer, offset, group.positions.length).set(group.positions);
  offset += group.positions.length * 4;
  new Uint32Array(buffer, offset, group.indices.length).set(group.indices);
  offset += group.indices.length * 4;
}

mkdirSync(dirname(output), { recursive: true });
const packed = gzipSync(Buffer.from(buffer), { level: 9 });
writeFileSync(output, packed);
const triangles = kept.reduce((sum, group) => sum + group.indices.length / 3, 0);
console.log(`${output}: ${kept.length} colours, ${triangles} triangles, ${Math.round(packed.length / 1024)} KB`);
console.log(kept.map((group) => group.color.map((c) => Math.round(c * 255)).join(",")).join("  "));
