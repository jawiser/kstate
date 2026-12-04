This is code to help me scan any ISBN with my phone camera and immediately look to see if an item is already in our library's collection.

## Prices

For each scanned book, the scanner tries to fill in a market price:

1. **eBay (automatic, free):** the Google Sheet script looks the ISBN up on eBay and returns the median "Buy It Now" asking price. The sheet's *Price source* column then says, for example, "eBay median of 7 listings". These are asking prices, not sale prices, so they tend to run high.
2. **Cover price:** if the small 5-digit price barcode is scanned, or the catalog record has a price, that price is filled in first. eBay replaces it when it finds listings, because a cover price is not a market price.
3. **Fallback:** the **AbeBooks**, **Amazon** and **eBay sold** buttons open that ISBN on each site. Look up the price, then type it in. A typed price is never overwritten.

## Turning on eBay prices

1. Create a free account at developer.ebay.com, then create an application keyset (**Production**).
2. eBay asks how you handle *Marketplace account deletion* notifications. This scanner stores no eBay user data, so choose the option to apply for an **exemption**.
3. Copy the **App ID (Client ID)** and **Cert ID (Client Secret)**.
4. Open the Google Sheet → **Extensions → Apps Script**. Replace the code with the current `sheet-script.gs`.
5. In the Apps Script editor: **Project Settings → Script properties → Add script property**:
   - `EBAY_CLIENT_ID` = the App ID
   - `EBAY_CLIENT_SECRET` = the Cert ID
6. Back in the editor, choose `testEbayPrice` from the function menu and click **Run**. Approve the permission prompt (it lets the script contact eBay). The log should show a result with `"ok":true`.
7. **Deploy → Manage deployments → pencil icon → Version: New version → Deploy.** The web app link stays the same.
8. In the scanner, open **Connection settings → Test connection**. It should say "eBay prices: on."

Without the eBay keys, the scanner still works: it shows the AbeBooks / Amazon / eBay sold buttons for you to look up prices yourself.
