/** team crests without logos — a coloured circle with a 3-letter code.
 * Known teams from a static map (name → code, colour); unknown teams get a code from their name and a colour
 * hashed from a fixed palette that keeps white text ≥ 4.5:1. No club or league logos. */
import teams from "./teams.json";

const MAP = teams as unknown as Record<string, [string, string]>;
const PALETTE = ["#1E5AA8", "#A3262A", "#2F6B4F", "#6B3FA0", "#8A4B12", "#1F6F78", "#7A2E5A", "#3B4A8C", "#5C5F12", "#9C2F1B", "#24567A", "#4E3B8F"];
const STOP = new Set(["fc", "fk", "sc", "ac", "cf", "afc", "cd", "club", "de", "the", "real", "sporting", "pfk", "if", "bk", "sk", "cs", "rc", "ss", "us", "as"]);

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

export function crestOf(name: string): { code: string; color: string } {
  const key = name.trim().toLowerCase();
  const hit = MAP[key] || MAP[key.replace(/\b(fc|afc|cf|sc)\b/g, "").trim()];
  if (hit) return { code: hit[0], color: hit[1] };
  const words = key.normalize("NFKD").replace(/[^\w\s]/g, "").split(/\s+/).filter((w) => w && !STOP.has(w));
  const main = words.sort((a, b) => b.length - a.length)[0] || key;
  const code = (words.length >= 3 ? words.slice(0, 3).map((w) => w[0]).join("") : main.slice(0, 3)).toUpperCase();
  return { code: code.padEnd(3, code[0] || "X").slice(0, 3), color: PALETTE[hash(key) % PALETTE.length] };
}
