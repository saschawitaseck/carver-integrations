import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appPackage = join(root, "appPackage");
const dist = join(root, "dist");
mkdirSync(dist, { recursive: true });

const required = [
  "manifest.json",
  "declarativeAgent.json",
  "api-plugin.json",
  "mcp-plugin.json",
  "color.png",
  "outline.png",
];

for (const file of required) {
  if (!existsSync(join(appPackage, file))) {
    throw new Error(`Missing ${file} in appPackage.`);
  }
}

JSON.parse(readFileSync(join(appPackage, "manifest.json"), "utf8"));
JSON.parse(readFileSync(join(appPackage, "declarativeAgent.json"), "utf8"));

const zipPath = join(dist, "carver-microsoft365.zip");
const result = spawnSync(
  "zip",
  ["-j", zipPath, ...required.map((file) => join(appPackage, file))],
  {
    stdio: "inherit",
  },
);
if (result.status !== 0) {
  throw new Error("zip failed.");
}
writeFileSync(
  join(dist, "README.txt"),
  "Upload carver-microsoft365.zip in Partner Center or the Teams admin center.\n",
);
console.log(`Wrote ${zipPath}`);
