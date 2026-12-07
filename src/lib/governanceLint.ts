import type { RepoKind, ValidationMessage } from "./types";

/**
 * Curated high-frequency typos from `codespell` dictionary.
 * Keeps static bundle lean (~2.5 KB) while catching the most common CI CodeSpell failures.
 */
const COMMON_TYPOS: Record<string, string> = {
  adress: "address",
  addres: "address",
  algoritm: "algorithm",
  authentification: "authentication",
  beacuse: "because",
  becuase: "because",
  chnage: "change",
  compatability: "compatibility",
  conatins: "contains",
  crytographic: "cryptographic",
  definately: "definitely",
  dependancy: "dependency",
  depenency: "dependency",
  diferent: "different",
  documnet: "document",
  enviroment: "environment",
  etherum: "ethereum",
  existance: "existence",
  exmaple: "example",
  fucntion: "function",
  funciton: "function",
  heigth: "height",
  hieght: "height",
  immediatly: "immediately",
  implemenation: "implementation",
  independant: "independent",
  inital: "initial",
  intial: "initial",
  knowlege: "knowledge",
  lenght: "length",
  mangement: "management",
  maxumum: "maximum",
  messge: "message",
  minumum: "minimum",
  neccessary: "necessary",
  numebr: "number",
  occured: "occurred",
  omited: "omitted",
  optinal: "optional",
  overide: "override",
  overriden: "overridden",
  paramter: "parameter",
  permisson: "permission",
  persistant: "persistent",
  postion: "position",
  prefered: "preferred",
  previus: "previous",
  priviledge: "privilege",
  proccess: "process",
  protocoll: "protocol",
  recieve: "receive",
  recieved: "received",
  recommened: "recommended",
  refered: "referred",
  refrence: "reference",
  reponse: "response",
  requried: "required",
  requierd: "required",
  resposne: "response",
  retreive: "retrieve",
  seperate: "separate",
  seperated: "separated",
  similiar: "similar",
  specfication: "specification",
  specifed: "specified",
  statment: "statement",
  stucture: "structure",
  sucess: "success",
  sucessful: "successful",
  supress: "suppress",
  teh: "the",
  tempalte: "template",
  thier: "their",
  transfered: "transferred",
  trasaction: "transaction",
  treshold: "threshold",
  unqiue: "unique",
  untill: "until",
  upate: "update",
  usgae: "usage",
  valdiate: "validate",
  varible: "variable",
  verifiy: "verify",
  verison: "version",
  widht: "width",
  writting: "writing",
};

const VALID_IMAGE_EXT_RE = /\.(png|jpe?g|gif|svg|webp)$/i;

/**
 * Lightweight CodeSpell-aligned typo scanner for proposal prose.
 * Skips fenced code blocks, inline code spans, and URLs.
 */
export function checkCommonTypos(body: string, bodyStartLine: number): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let inFence = false;
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s{0,3}(`{3,}|~{3,})/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    // Strip inline code, URLs, and HTML comments
    const prose = raw
      .replace(/`[^`]*`/g, " ")
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ");

    const wordRe = /\b([a-zA-Z]{3,})\b/g;
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(prose)) !== null) {
      const word = m[1];
      const lower = word.toLowerCase();
      const fix = Object.hasOwn(COMMON_TYPOS, lower) ? COMMON_TYPOS[lower] : undefined;
      if (fix && !seen.has(lower)) {
        seen.add(lower);
        messages.push({
          level: "warning",
          category: "ci",
          section: "Spelling (CodeSpell)",
          field: lower,
          line: bodyStartLine + i,
          message: `Possible typo "${word}" → "${fix}" (flagged by CodeSpell in CI)`,
        });
      }
    }
  }

  return messages;
}

/**
 * Offline structural checks aligned with Link Check & HTMLProofer:
 * - Relative EIP/ERC/RIP links must use `./eip-N.md` format
 * - Local image assets must use valid image extensions
 */
export function checkRelativeLinksAndAssets(
  body: string,
  bodyStartLine: number,
  repo: RepoKind
): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s{0,3}(`{3,}|~{3,})/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const clean = raw.replace(/`[^`]*`/g, "");

    // Check markdown links [label](target) (excluding images)
    const linkRe = /(?<!!)\[[^\]]+\]\(([^)\s]+)\)/g;
    let lm: RegExpExecArray | null;
    while ((lm = linkRe.exec(clean)) !== null) {
      const target = lm[1];
      if (/^(https?:|mailto:|#)/i.test(target)) continue;

      // e.g. eip-1559.md (missing ./), eip-1559 (missing .md), EIPS/eip-1559.md, ../EIPS/eip-1559.md
      const badRel = target.match(/^(?:\.\.\/(?:EIPS|ERCS|RIPS)\/|(?:EIPS|ERCS|RIPS)\/)?(eip|erc|rip)-(\d+)(?:\.md)?$/i);
      if (badRel && !target.startsWith("./")) {
        const prefix = badRel[1].toLowerCase();
        const num = badRel[2];
        const expected =
          prefix === repo ? `./${prefix}-${num}.md` : `../${prefix.toUpperCase()}S/${prefix}-${num}.md`;
        if (target !== expected) {
          messages.push({
            level: "warning",
            category: "ci",
            section: "Links & References",
            line: bodyStartLine + i,
            message: `Link "${target}" should be "${expected}" for Jekyll / HTMLProofer parity`,
          });
        }
      }
    }

    // Check image extensions for local asset links
    const imgRe = /!\[[^\]]*\]\(([^)]+)\)/g;
    let im: RegExpExecArray | null;
    while ((im = imgRe.exec(clean)) !== null) {
      const src = im[1].trim();
      if (!/^https?:\/\//i.test(src) && !src.startsWith("data:") && !VALID_IMAGE_EXT_RE.test(src)) {
        messages.push({
          level: "warning",
          category: "ci",
          section: "Links & References",
          line: bodyStartLine + i,
          message: `Asset "${src}" does not have a recognized image extension (.png, .jpg, .gif, .svg, .webp)`,
        });
      }
    }
  }

  return messages;
}

/**
 * Client-side `eip-review-bot` governance checks when reviewing a PR.
 */
export function checkGovernance(opts: {
  repo: RepoKind;
  eipNumber?: string;
  authorField?: string;
  status?: string;
  type?: string;
  category?: string;
  prAuthor?: string;
  proposalFiles?: string[];
}): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  const { repo, eipNumber, authorField, status, type, category, prAuthor, proposalFiles } = opts;

  // 1. PR opener vs author: frontmatter check
  if (prAuthor && authorField) {
    const handles = Array.from(authorField.matchAll(/@([a-zA-Z0-9-]+)/g)).map((m) =>
      m[1].toLowerCase()
    );
    if (handles.length > 0 && !handles.includes(prAuthor.toLowerCase())) {
      messages.push({
        level: "info",
        category: "authoring",
        section: "Governance (eip-review-bot)",
        field: "author",
        message: `PR opener @${prAuthor} is not in the author list (${handles.map((h) => `@${h}`).join(", ")}). At least one listed author must approve before eip-review-bot can merge.`,
      });
    }
  }

  // 2. Asset directory number match
  if (proposalFiles && proposalFiles.length > 0 && eipNumber && /^\d+$/.test(eipNumber)) {
    const expectedPrefix = `assets/${repo}-${eipNumber}/`;
    for (const file of proposalFiles) {
      if (file.startsWith("assets/") && !file.startsWith(expectedPrefix)) {
        messages.push({
          level: "warning",
          category: "ci",
          section: "Governance (eip-review-bot)",
          message: `Asset file "${file}" is outside "${expectedPrefix}" for ${repo.toUpperCase()}-${eipNumber}`,
        });
      }
    }
  }

  // 3. Editor review requirement awareness
  if (prAuthor && status && ["Review", "Last Call", "Final"].includes(status)) {
    const group = category || type || "Standards";
    messages.push({
      level: "info",
      category: "authoring",
      section: "Governance (eip-review-bot)",
      field: "status",
      message: `Status "${status}" requires ${group} editor approval in addition to author approval for auto-merge.`,
    });
  }

  return messages;
}
