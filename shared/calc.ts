/**
 * Safe calculator for the `calculate` tool.
 *
 * A small recursive-descent parser. It never uses eval/Function, accepts only
 * numbers, operators, parentheses and a fixed list of functions/constants, and
 * bounds the input length and nesting depth.
 *
 *   + - * / ^   (^ is right-associative; -2^2 === -4)
 *   postfix %   (50% === 0.5; use mod(a, b) for the remainder)
 *   functions   sqrt abs round floor ceil ln log10 sin cos tan min max mod pow
 *   constants   pi e
 */

const MAX_INPUT = 200;
const MAX_DEPTH = 40;

type Token =
  | { t: "num"; v: number }
  | { t: "id"; v: string }
  | { t: "op"; v: string };

export class CalcError extends Error {}

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n") {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      // optional exponent: 1e6, 2.5e-3
      if (src[j] === "e" && /[0-9]/.test(src[j + 1] ?? "")) {
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      } else if (
        src[j] === "e" &&
        (src[j + 1] === "+" || src[j + 1] === "-") &&
        /[0-9]/.test(src[j + 2] ?? "")
      ) {
        j += 2;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      const raw = src.slice(i, j);
      if ((raw.match(/\./g) ?? []).length > 1 || raw === ".") {
        throw new CalcError(`Invalid number "${raw}"`);
      }
      out.push({ t: "num", v: Number(raw) });
      i = j;
      continue;
    }
    if (/[a-z]/i.test(c)) {
      let j = i;
      while (j < src.length && /[a-z0-9]/i.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if ("+-*/^%(),×÷".includes(c)) {
      out.push({ t: "op", v: c === "×" ? "*" : c === "÷" ? "/" : c });
      i++;
      continue;
    }
    throw new CalcError(`Unsupported character "${c}"`);
  }
  return out;
}

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

const FUNCTIONS: Record<string, { arity: number | "n"; fn: (...a: number[]) => number }> = {
  sqrt: { arity: 1, fn: Math.sqrt },
  abs: { arity: 1, fn: Math.abs },
  round: { arity: 1, fn: Math.round },
  floor: { arity: 1, fn: Math.floor },
  ceil: { arity: 1, fn: Math.ceil },
  ln: { arity: 1, fn: Math.log },
  log10: { arity: 1, fn: Math.log10 },
  sin: { arity: 1, fn: Math.sin },
  cos: { arity: 1, fn: Math.cos },
  tan: { arity: 1, fn: Math.tan },
  mod: { arity: 2, fn: (a, b) => a % b },
  pow: { arity: 2, fn: Math.pow },
  min: { arity: "n", fn: (...a) => Math.min(...a) },
  max: { arity: "n", fn: (...a) => Math.max(...a) },
};

export function evaluate(expression: string): number {
  if (typeof expression !== "string" || !expression.trim()) {
    throw new CalcError("Empty expression");
  }
  if (expression.length > MAX_INPUT) {
    throw new CalcError(`Expression is longer than ${MAX_INPUT} characters`);
  }
  const tokens = tokenize(expression);
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos];
  const isOp = (v: string) => {
    const tk = peek();
    return tk !== undefined && tk.t === "op" && tk.v === v;
  };
  const eat = (v: string) => {
    if (!isOp(v)) throw new CalcError(`Expected "${v}"`);
    pos++;
  };

  function enter() {
    if (++depth > MAX_DEPTH) throw new CalcError("Expression is nested too deeply");
  }
  function leave() {
    depth--;
  }

  function expr(): number {
    enter();
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = (peek() as { v: string }).v;
      pos++;
      const right = term();
      left = op === "+" ? left + right : left - right;
    }
    leave();
    return left;
  }

  function term(): number {
    let left = unary();
    while (isOp("*") || isOp("/")) {
      const op = (peek() as { v: string }).v;
      pos++;
      const right = unary();
      if (op === "/" && right === 0) throw new CalcError("Division by zero");
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function unary(): number {
    if (isOp("-")) {
      pos++;
      enter();
      const v = -unary();
      leave();
      return v;
    }
    if (isOp("+")) {
      pos++;
      return unary();
    }
    return power();
  }

  function power(): number {
    const base = postfix();
    if (isOp("^")) {
      pos++;
      enter();
      const exp = unary(); // right associative, allows 2^-1
      leave();
      return Math.pow(base, exp);
    }
    return base;
  }

  function postfix(): number {
    let v = primary();
    while (isOp("%")) {
      pos++;
      v = v / 100;
    }
    return v;
  }

  function primary(): number {
    const tk = peek();
    if (!tk) throw new CalcError("Unexpected end of expression");
    if (tk.t === "num") {
      pos++;
      return tk.v;
    }
    if (tk.t === "id") {
      pos++;
      if (isOp("(")) {
        const spec = FUNCTIONS[tk.v];
        if (!spec) throw new CalcError(`Unknown function "${tk.v}"`);
        pos++;
        const args: number[] = [];
        if (!isOp(")")) {
          args.push(expr());
          while (isOp(",")) {
            pos++;
            args.push(expr());
          }
        }
        eat(")");
        if (spec.arity === "n" ? args.length === 0 : args.length !== spec.arity) {
          throw new CalcError(`Wrong number of arguments for ${tk.v}()`);
        }
        return spec.fn(...args);
      }
      if (tk.v in CONSTANTS) return CONSTANTS[tk.v];
      throw new CalcError(`Unknown name "${tk.v}"`);
    }
    if (tk.v === "(") {
      pos++;
      const v = expr();
      eat(")");
      return v;
    }
    throw new CalcError(`Unexpected "${tk.v}"`);
  }

  const result = expr();
  if (pos < tokens.length) {
    const tk = tokens[pos];
    throw new CalcError(`Unexpected "${tk.v}"`);
  }
  if (!Number.isFinite(result)) throw new CalcError("Result is not a finite number");
  return result;
}

/** Round to 12 significant digits to hide binary floating point noise. */
export function formatResult(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return String(Number(n.toPrecision(12)));
}
