// Built from shared/qr.ts. Do not edit by hand.
/** A small QR code maker (byte mode, error correction M, versions 1 to 6, up to 106 bytes). Pure logic, no libraries; the PC page uses a plain-JS build of this same file. */
const RAW = [0, 26, 44, 70, 100, 134, 172];
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4];
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];
function mul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
    }
    return z;
}
function divisor(degree) {
    const r = [];
    for (let i = 0; i < degree - 1; i++)
        r.push(0);
    r.push(1);
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < r.length; j++) {
            r[j] = mul(r[j], root);
            if (j + 1 < r.length)
                r[j] ^= r[j + 1];
        }
        root = mul(root, 2);
    }
    return r;
}
function remainder(data, div) {
    const r = div.map(() => 0);
    for (const b of data) {
        const f = b ^ r.shift();
        r.push(0);
        div.forEach((c, i) => {
            r[i] ^= mul(c, f);
        });
    }
    return r;
}
function qrMatrix(text) {
    const bytes = [];
    for (let i = 0; i < text.length; i++)
        bytes.push(text.charCodeAt(i) & 0xff);
    let ver = 1;
    while (ver <= 6 && RAW[ver] - ECC_PER_BLOCK[ver] * BLOCKS[ver] < bytes.length + 2)
        ver++;
    if (ver > 6)
        throw new Error("Too long for a QR code");
    const size = ver * 4 + 17;
    const dataCap = RAW[ver] - ECC_PER_BLOCK[ver] * BLOCKS[ver];
    const bits = [];
    const put = (v, n) => {
        for (let i = n - 1; i >= 0; i--)
            bits.push((v >>> i) & 1);
    };
    put(4, 4);
    put(bytes.length, 8);
    bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, dataCap * 8 - bits.length));
    while (bits.length % 8)
        bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8)
        data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; data.length < dataCap; pad ^= 0xec ^ 0x11)
        data.push(pad);
    const nb = BLOCKS[ver];
    const eccLen = ECC_PER_BLOCK[ver];
    const shortCount = nb - (RAW[ver] % nb);
    const shortLen = Math.floor(RAW[ver] / nb);
    const div = divisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
        const n = shortLen - eccLen + (i < shortCount ? 0 : 1);
        const dat = data.slice(k, k + n);
        k += n;
        const ecc = remainder(dat, div);
        if (i < shortCount)
            dat.push(0);
        blocks.push(dat.concat(ecc));
    }
    const all = [];
    for (let i = 0; i < blocks[0].length; i++) {
        blocks.forEach((b, j) => {
            if (i !== shortLen - eccLen || j >= shortCount)
                all.push(b[i]);
        });
    }
    const mod = [];
    const fn = [];
    for (let y = 0; y < size; y++) {
        mod.push(new Array(size).fill(false));
        fn.push(new Array(size).fill(false));
    }
    const setFn = (x, y, v) => {
        mod[y][x] = v;
        fn[y][x] = true;
    };
    for (let i = 0; i < size; i++) {
        setFn(6, i, i % 2 === 0);
        setFn(i, 6, i % 2 === 0);
    }
    const finder = (cx, cy) => {
        for (let dy = -4; dy <= 4; dy++)
            for (let dx = -4; dx <= 4; dx++) {
                const d = Math.max(Math.abs(dx), Math.abs(dy));
                const x = cx + dx;
                const y = cy + dy;
                if (x >= 0 && x < size && y >= 0 && y < size)
                    setFn(x, y, d !== 2 && d !== 4);
            }
    };
    finder(3, 3);
    finder(size - 4, 3);
    finder(3, size - 4);
    const pos = ALIGN[ver];
    pos.forEach((px, i) => pos.forEach((py, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0))
            return;
        for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++)
                setFn(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const drawFormat = (mask) => {
        const d = (0 << 3) | mask; // level M = 00
        let rem = d;
        for (let i = 0; i < 10; i++)
            rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        const b = ((d << 10) | rem) ^ 0x5412;
        const bit = (i) => ((b >>> i) & 1) !== 0;
        for (let i = 0; i <= 5; i++)
            setFn(8, i, bit(i));
        setFn(8, 7, bit(6));
        setFn(8, 8, bit(7));
        setFn(7, 8, bit(8));
        for (let i = 9; i < 15; i++)
            setFn(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++)
            setFn(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++)
            setFn(8, size - 15 + i, bit(i));
        setFn(8, size - 8, true);
    };
    drawFormat(0);
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6)
            right = 5;
        for (let vert = 0; vert < size; vert++)
            for (let j = 0; j < 2; j++) {
                const x = right - j;
                const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
                if (!fn[y][x] && i < all.length * 8) {
                    mod[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
                    i++;
                }
            }
    }
    const applyMask = (m) => {
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                let inv = false;
                switch (m) {
                    case 0:
                        inv = (x + y) % 2 === 0;
                        break;
                    case 1:
                        inv = y % 2 === 0;
                        break;
                    case 2:
                        inv = x % 3 === 0;
                        break;
                    case 3:
                        inv = (x + y) % 3 === 0;
                        break;
                    case 4:
                        inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
                        break;
                    case 5:
                        inv = ((x * y) % 2) + ((x * y) % 3) === 0;
                        break;
                    case 6:
                        inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
                        break;
                    default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
                }
                if (!fn[y][x] && inv)
                    mod[y][x] = !mod[y][x];
            }
    };
    const penalty = () => {
        let p = 0;
        for (let pass = 0; pass < 2; pass++) {
            const at = (a, b) => (pass === 0 ? mod[a][b] : mod[b][a]);
            for (let a = 0; a < size; a++) {
                let run = 1;
                for (let b = 1; b < size; b++) {
                    if (at(a, b) === at(a, b - 1)) {
                        run++;
                        if (run === 5)
                            p += 3;
                        else if (run > 5)
                            p++;
                    }
                    else
                        run = 1;
                }
                let s = "";
                for (let b = 0; b < size; b++)
                    s += at(a, b) ? "1" : "0";
                for (let k = 0; k + 11 <= s.length; k++) {
                    const w = s.substr(k, 11);
                    if (w === "10111010000" || w === "00001011101")
                        p += 40;
                }
            }
        }
        let dark = 0;
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                if (mod[y][x])
                    dark++;
                if (x + 1 < size && y + 1 < size && mod[y][x] === mod[y][x + 1] && mod[y][x] === mod[y + 1][x] && mod[y][x] === mod[y + 1][x + 1])
                    p += 3;
            }
        const total = size * size;
        p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
        return p;
    };
    let best = 0;
    let bestP = Infinity;
    for (let m = 0; m < 8; m++) {
        applyMask(m);
        drawFormat(m);
        const p = penalty();
        if (p < bestP) {
            bestP = p;
            best = m;
        }
        applyMask(m);
    }
    applyMask(best);
    drawFormat(best);
    return mod;
}
