// Gera os ícones do app a partir do símbolo oficial (public/brand/nexfin/NexFin-icone.svg):
//  build/icon.png (512) e build/icon.ico (256..16) para o Electron/instalador,
//  src/app/favicon.ico (48/32/16) para o navegador.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import pngToIco from "png-to-ico";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(root, "build"), { recursive: true });

// Extrai só os <path> do SVG oficial (geometria e gradiente originais, nada redesenhado).
const official = readFileSync(join(root, "public/brand/nexfin/NexFin-icone.svg"), "utf8");
const defs = official.match(/<defs>[\s\S]*?<\/defs>/)[0];
const paths = official.match(/<g transform="translate\(0 2\)">([\s\S]*?)<\/g>/)[1];

// O símbolo ocupa x 12..103 e y 12..79 (91 x 67). Centraliza com margem interna generosa
// sobre Midnight com cantos arredondados; `fill` controla o quanto do quadro o símbolo ocupa.
function tile(size, { fill = 0.62, radius = 0.22 } = {}) {
  const w = 91, h = 67, cx = 12 + w / 2, cy = 12 + h / 2 + 2; // +2 = translate(0 2) do arquivo oficial
  const k = (size * fill) / w;
  const tx = size / 2 - cx * k, ty = size / 2 - cy * k + 2 * k - 2 * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${defs}
<rect width="${size}" height="${size}" rx="${size * radius}" fill="#0B1020"/>
<g transform="translate(${tx} ${ty}) scale(${k})"><g transform="translate(0 2)">${paths}</g></g></svg>`;
}

const png = (size, opts) => sharp(Buffer.from(tile(size * 4, opts)), { density: 72 }).resize(size, size).png().toBuffer();

writeFileSync(join(root, "build", "icon.png"), await png(512));
const appSizes = [256, 128, 64, 48, 32, 16];
writeFileSync(join(root, "build", "icon.ico"), await pngToIco(await Promise.all(appSizes.map((s) => png(s)))));
// Favicon: símbolo maior para ler bem em 16 px.
const favSizes = [48, 32, 16];
writeFileSync(join(root, "src/app", "favicon.ico"), await pngToIco(await Promise.all(favSizes.map((s) => png(s, { fill: 0.78, radius: 0.2 })))));
// Prévias para conferência visual.
mkdirSync(join(root, "build", "preview"), { recursive: true });
for (const s of [16, 32, 48]) writeFileSync(join(root, "build", "preview", `fav-${s}.png`), await png(s, { fill: 0.78, radius: 0.2 }));
console.log("ícones gerados: build/icon.png, build/icon.ico, src/app/favicon.ico");
