import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const url = new URL("../app/company-analysis/analysis-form.tsx", import.meta.url);
const compiled = ts.transpileModule(fs.readFileSync(url, "utf8") + "\nexport { AnalysisDetails };", {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const components = {};
vm.runInNewContext(compiled, { exports: components, require: createRequire(url) });
export const { AnalysisForm, AnalysisDetails } = components;
