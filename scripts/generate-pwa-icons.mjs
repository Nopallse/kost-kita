import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Use the image processor bundled with Next.js; no extra runtime dependency.
const requireFromNext = createRequire(import.meta.resolve("next/package.json"));
const sharp = requireFromNext("sharp");
const source = fileURLToPath(new URL("../public/icons/kostkita.svg", import.meta.url));

for (const [name, size] of [["icon-192", 192], ["icon-512", 512], ["apple-touch-icon", 180]]) {
  const output = fileURLToPath(new URL(`../public/icons/${name}.png`, import.meta.url));
  await sharp(source).resize(size, size).png().toFile(output);
  console.log(`Generated ${name}.png (${size}x${size})`);
}
