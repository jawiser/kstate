/**
 * Gift Triage Scanner → Google Sheet
 *
 * Paste this into the sheet's Extensions → Apps Script editor, then
 * Deploy → New deployment → Web app (Execute as: Me; Who has access: Anyone).
 * Copy the web app link (ends in /exec) into the scanner's Connection settings.
 *
 * After changing this script, publish the change without changing the link:
 * Deploy → Manage deployments → pencil icon → Version: New version → Deploy.
 */

const SHEET_NAME = 'Gift scans';
const HEADERS = [
  'Saved at', 'ISBN', 'Title', 'Author(s)', 'Publisher', 'Year',
  'Catalog result', 'List price', 'Currency', 'Price source',
  'Batch / donor', 'Note', 'Row ID'
];
const ID_COL = HEADERS.length;   // Row ID is the last column

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sh.getRange('B:B').setNumberFormat('@');          // keep ISBNs as text
    sh.getRange('H:H').setNumberFormat('0.00');
    sh.getRange('A:A').setNumberFormat('yyyy-mm-dd h:mm');
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ?isbn=… asks for an eBay price; with no parameters this answers the
// scanner's "Test connection" button.
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.isbn) {
    const isbn = String(p.isbn).replace(/[^0-9Xx]/g, '').toUpperCase();
    if (!/^(97[89]\d{10}|\d{9}[\dX])$/.test(isbn)) return json_({ ok: false, error: 'Not an ISBN' });
    try {
      return json_(ebayPrice_(isbn));
    } catch (err) {
      return json_({ ok: false, configured: true, error: String(err.message || err) });
    }
  }
  const sh = getSheet_();
  return json_({ ok: true, sheet: SHEET_NAME, rows: Math.max(0, sh.getLastRow() - 1),
                 ebay: ebayConfigured_() });
}

/* ---------- eBay prices (optional) ----------
 * Looks up current eBay "Buy It Now" listings for an ISBN and returns the
 * median asking price. Needs a free eBay developer keyset: in this editor,
 * Project Settings → Script properties, add
 *   EBAY_CLIENT_ID      (eBay calls it App ID)
 *   EBAY_CLIENT_SECRET  (eBay calls it Cert ID)
 * Without them the scanner skips eBay and shows its AbeBooks / Amazon /
 * eBay-sold buttons so you can look a price up and type it in.
 */
const EBAY_BOOKS_CATEGORY = '267';   // Books & Magazines
const PRICE_CACHE_SECONDS = 6 * 60 * 60;

function ebayConfigured_() {
  const props = PropertiesService.getScriptProperties();
  return !!(props.getProperty('EBAY_CLIENT_ID') && props.getProperty('EBAY_CLIENT_SECRET'));
}

function ebayToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('ebay_token');
  if (hit) return hit;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('EBAY_CLIENT_ID');
  const secret = props.getProperty('EBAY_CLIENT_SECRET');
  if (!id || !secret) return null;
  const res = UrlFetchApp.fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'post',
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(id.trim() + ':' + secret.trim()) },
    payload: { grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('eBay sign-in failed (HTTP ' + res.getResponseCode() + '). Check the App ID and Cert ID.');
  }
  const j = JSON.parse(res.getContentText());
  // Tokens last about 2 hours; keep it a little less than that.
  const ttl = Math.max(60, Math.min(21600, (j.expires_in || 7200) - 300));
  cache.put('ebay_token', j.access_token, ttl);
  return j.access_token;
}

function ebayPrice_(isbn) {
  const cache = CacheService.getScriptCache();
  const key = 'ebay_' + isbn;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  const token = ebayToken_();
  if (!token) return { ok: false, configured: false };

  const url = 'https://api.ebay.com/buy/browse/v1/item_summary/search' +
    '?q=' + encodeURIComponent(isbn) +
    '&category_ids=' + EBAY_BOOKS_CATEGORY +
    '&limit=50' +
    '&filter=' + encodeURIComponent('buyingOptions:{FIXED_PRICE}');
  const res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' },
    muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  if (code === 401) cache.remove('ebay_token');
  if (code !== 200) {
    return { ok: false, configured: true, error: 'eBay search failed (HTTP ' + code + ')' };
  }

  const j = JSON.parse(res.getContentText());
  const prices = (j.itemSummaries || [])
    .filter(it => it.price && it.price.currency === 'USD')
    .map(it => Number(it.price.value))
    .filter(n => n > 0)
    .sort((a, b) => a - b);

  const out = { ok: true, configured: true, source: 'eBay', count: prices.length, currency: 'USD' };
  if (prices.length) {
    const mid = Math.floor(prices.length / 2);
    const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
    out.median = Math.round(median * 100) / 100;
    out.low = prices[0];
    out.high = prices[prices.length - 1];
  }
  cache.put(key, JSON.stringify(out), PRICE_CACHE_SECONDS);
  return out;
}

// Run this once from the editor (select it, then Run) to grant the script
// permission to contact eBay and to check your keys. The result is in the log.
function testEbayPrice() {
  Logger.log(JSON.stringify(ebayPrice_('9780143127550')));
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const data = JSON.parse(e.postData.contents);
    const rows = Array.isArray(data.rows) ? data.rows : [data];
    const sh = getSheet_();

    // Skip rows already saved (a retry after a dropped connection resends them).
    const last = sh.getLastRow();
    const seen = new Set(last > 1
      ? sh.getRange(2, ID_COL, last - 1, 1).getValues().map(r => String(r[0]))
      : []);

    const out = [];
    rows.forEach(r => {
      if (!r || !r.isbn || seen.has(String(r.id))) return;
      seen.add(String(r.id));
      out.push([
        r.savedAt ? new Date(r.savedAt) : new Date(),
        String(r.isbn),
        r.title || '',
        r.authors || '',
        r.publisher || '',
        r.year || '',
        r.status || '',
        (r.price === null || r.price === undefined || r.price === '') ? '' : Number(r.price),
        r.currency || '',
        r.priceSource || '',
        r.batch || '',
        r.note || '',
        String(r.id || '')
      ]);
    });

    if (out.length) {
      sh.getRange(sh.getLastRow() + 1, 1, out.length, HEADERS.length).setValues(out);
    }
    return json_({ ok: true, added: out.length });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
