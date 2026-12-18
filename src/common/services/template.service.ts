import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import handlebars from "handlebars";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolves cleanly in both src/ (tsx) and dist/ (compiled JS) regardless of process.cwd()
const TEMPLATES_DIR = path.resolve(__dirname, "..", "templates", "emails");

const templateCache = new Map<string, handlebars.TemplateDelegate>();
const isProd = process.env.NODE_ENV === "production";

async function loadCompiledTemplate(fileName: string): Promise<handlebars.TemplateDelegate> {
  if (isProd) {
    const cached = templateCache.get(fileName);
    if (cached) return cached;
  }

  const source = await fs.readFile(path.join(TEMPLATES_DIR, fileName), "utf-8");
  const compiled = handlebars.compile(source);

  if (isProd) {
    templateCache.set(fileName, compiled);
  }
  return compiled;
}

/**
 * Compiles a specific template and wraps it in the base layout.
 * @param templateName The name of the template file without the .hbs extension
 * @param data The dynamic data to inject into the template
 * @returns The final HTML string
 */
export const compileEmailTemplate = async (
  templateName: string,
  data: Record<string, any>
): Promise<string> => {
  try {
    const [baseTemplate, innerTemplate] = await Promise.all([
      loadCompiledTemplate("base.hbs"),
      loadCompiledTemplate(`${templateName}.hbs`),
    ]);

    const innerHtml = innerTemplate(data);

    return baseTemplate({
      IMAGE_BASE_URL: process.env.IMAGE_BASE_URL || "https://api.infano.care/uploads",
      ...data,
      body: innerHtml,
    });
  } catch (error) {
    console.error(`Error compiling email template '${templateName}':`, error);
    throw new Error(`Failed to compile email template ${templateName}`);
  }
};
