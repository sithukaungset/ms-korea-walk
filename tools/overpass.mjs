// Overpass API helper: posts a query to the first mirror that answers with JSON.
// Used by fetch_osm.mjs. No dependencies: Node 18+ (global fetch).

export const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export async function overpass(query, { timeoutMs = 120000, log = console.error } = {}) {
  let lastError = null;
  for (const url of MIRRORS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ms-korea-walk/1.0 (data build script)' },
        body: 'data=' + encodeURIComponent(query),
        signal: ctl.signal,
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`);
      let json;
      try { json = JSON.parse(text); } catch { throw new Error(`not JSON (${res.headers.get('content-type')}): ${text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}`); }
      if (!Array.isArray(json.elements)) throw new Error('no elements in the answer');
      if (json.remark) log(`  remark from ${new URL(url).host}: ${json.remark}`);
      return { json, mirror: url };
    } catch (e) {
      lastError = e;
      log(`  ${new URL(url).host} failed: ${e.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`every Overpass mirror failed; last error: ${lastError && lastError.message}`);
}
