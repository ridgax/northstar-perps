// Northstar Perps — sandbox entrypoint.
// The live momentum bot runs outside the sandbox (node/bot.mjs);
// here we only publish the predicted.gg bind receipt.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const sourceDir = process.env.MAKEFUN_BOT_DIR ?? "/bot";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(outputDir, { recursive: true });
copyFileSync(join(sourceDir, "PREDICTED.json"), join(outputDir, "PREDICTED.json"));
console.log("PREDICTED.json copied to", outputDir);
