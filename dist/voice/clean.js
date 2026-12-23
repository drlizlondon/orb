// Voice clean-up. Plain maths on the recording, on the device: nothing is uploaded and the voice itself is not replaced.
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len, h = len >> 1;
    for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function biquad(x, b0, b1, b2, a0, a1, a2) {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
export function highpass(x, sr, f) { const w = 2 * Math.PI * f / sr, c = Math.cos(w), al = Math.sin(w) / 1.414; return biquad(x, (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al); }
export function peak(x, sr, f, db, q = 1) { const A = 10 ** (db / 40), w = 2 * Math.PI * f / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q); return biquad(x, 1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A); }
export function rmsFrames(x, size) { const out = []; for (let i = 0; i + size <= x.length; i += size) { let s = 0; for (let k = i; k < i + size; k++) s += x[k] * x[k]; out.push(Math.sqrt(s / size)); } return out; }
// Learns the room's hiss from the quietest moments, then turns that hiss down. floorDb keeps a little room so it never sounds underwater.
export function denoise(x, sr, floorDb = -20) {
  const N = 1024, H = 256, win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const pad = new Float32Array(x.length + 2 * N); pad.set(x, N);
  const F = Math.floor((pad.length - N) / H) + 1, bins = N / 2 + 1, mags = [], en = [];
  const frame = f => { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = pad[f * H + i] * win[i]; fft(re, im); return [re, im]; };
  for (let f = 0; f < F; f++) { const [re, im] = frame(f), m = new Float32Array(bins); let e = 0; for (let k = 0; k < bins; k++) { m[k] = re[k] * re[k] + im[k] * im[k]; e += m[k]; } mags.push(m); en.push(e); }
  const live = [...en.keys()].filter(f => en[f] > 1e-9 && f * H >= N && f * H + N <= N + x.length).sort((a, b) => en[a] - en[b]);
  const quiet = live.slice(0, Math.max(4, Math.floor(live.length * 0.1))), noise = new Float32Array(bins);
  for (const f of quiet) for (let k = 0; k < bins; k++) noise[k] += mags[f][k] / quiet.length;
  const floor = 10 ** (floorDb / 20), prev = new Float32Array(bins).fill(1), out = new Float32Array(pad.length), norm = new Float32Array(pad.length);
  for (let f = 0; f < F; f++) {
    const [re, im] = frame(f), g = new Float32Array(bins);
    for (let k = 0; k < bins; k++) { let p = 0, c = 0; for (let j = Math.max(0, k - 1); j <= Math.min(bins - 1, k + 1); j++) { p += mags[f][j]; c++; } p /= c; g[k] = Math.max(floor, Math.sqrt(Math.max(0, 1 - 4 * noise[k] / (p + 1e-12)))); }
    for (let k = 0; k < bins; k++) { const v = g[k] > prev[k] ? 0.7 * g[k] + 0.3 * prev[k] : 0.25 * g[k] + 0.75 * prev[k]; prev[k] = v; re[k] *= v; im[k] *= v; if (k > 0 && k < N / 2) { re[N - k] *= v; im[N - k] *= v; } }
    fft(re, im, true); for (let i = 0; i < N; i++) { out[f * H + i] += re[i] * win[i]; norm[f * H + i] += win[i] * win[i]; }
  }
  const y = new Float32Array(x.length); for (let i = 0; i < y.length; i++) y[i] = out[i + N] / Math.max(norm[i + N], 1e-3);
  return y;
}
export function level(x, sr, target = 0.12) { // evens out loud and quiet words, then sets a steady loudness with peaks under -1.5 dB
  const at = Math.exp(-1 / (0.005 * sr)), rl = Math.exp(-1 / (0.12 * sr)), y = new Float32Array(x.length);
  const fr = rmsFrames(x, Math.round(sr * 0.05)), max = Math.max(...fr, 1e-6), loud = fr.filter(v => v > max * 0.1), r = Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / Math.max(1, loud.length)) || 1e-6;
  let e = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]) / r; e = v > e ? at * e + (1 - at) * v : rl * e + (1 - rl) * v; y[i] = x[i] / r * (e > 1 ? e ** -0.6 : 1); }
  const f2 = rmsFrames(y, Math.round(sr * 0.05)), m2 = Math.max(...f2, 1e-6), l2 = f2.filter(v => v > m2 * 0.1), r2 = Math.sqrt(l2.reduce((s, v) => s + v * v, 0) / Math.max(1, l2.length)) || 1;
  const g = target / r2, c = 0.84, knee = 0.6; for (let i = 0; i < y.length; i++) { const v = y[i] * g, a = Math.abs(v); y[i] = a <= knee ? v : Math.sign(v) * (knee + (c - knee) * Math.tanh((a - knee) / (c - knee))); }
  return y;
}
export function trim(x, sr, keep = 0.25) { const s = Math.round(sr * 0.02), f = rmsFrames(x, s), m = Math.max(...f, 0), a = f.findIndex(v => v > m * 0.06); if (a < 0 || !m) return x; let b = f.length - 1; while (f[b] <= m * 0.06) b--; return x.slice(Math.max(0, a * s - keep * sr | 0), Math.min(x.length, (b + 1) * s + keep * sr | 0)); }
export function clean(x, sr) { if (!x.length || !x.some(v => Math.abs(v) > 1e-4)) return x.slice(); let y = highpass(highpass(x, sr, 80), sr, 80); y = denoise(y, sr); y = peak(y, sr, 260, -2.5, 1); y = peak(y, sr, 3500, 3, 0.9); return level(trim(y, sr), sr); }
export function wav(x, sr) { const b = new ArrayBuffer(44 + x.length * 2), d = new DataView(b), t = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0))); t(0, 'RIFF'); d.setUint32(4, 36 + x.length * 2, true); t(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); t(36, 'data'); d.setUint32(40, x.length * 2, true); for (let i = 0; i < x.length; i++) d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true); return new Blob([b], { type: 'audio/wav' }); }
