# Installing SURGICOZ on the shop PC

For the person setting up SURGICOZ at the shop. It takes about 30 minutes. You need:

- the PC: Windows 10 or 11 (64-bit), at least 4 GB of memory;
- the installer `SURGICOZ-Setup-<version>.exe`, from the [GitHub Releases page](https://github.com/talhaisrarkhan/SURGICOSE-DESKTOP/releases) or a USB drive;
- the barcode scanner and the printer, plugged in;
- a USB drive for the second backup copy (or a Google Drive or OneDrive folder);
- a phone, to send the PC's machine ID to SURGICOZ and get the licence key back.

Do every step in order. Tick each one off.

## 1. Install and get past SmartScreen

1. Double-click `SURGICOZ-Setup-<version>.exe`.
2. Windows may show a blue box: **"Windows protected your PC"**. This is normal: the installer is not code-signed yet. Click **More info**, then **Run anyway**.
3. Leave the install folder as it is, unless the shop wants it somewhere else. Click **Install**, then **Finish**.
4. SURGICOZ opens. There is now a **SURGICOZ** icon on the desktop and in the Start menu.

The data file is kept in the user's AppData folder. Uninstalling SURGICOZ never deletes it.

## 2. Enter the licence key

The first time SURGICOZ opens, it shows **Enter your licence key**.

1. Click **Copy** next to the machine ID (it looks like `79D1-1291-5CC5-77BC-04C9-DD7F-A409-4E38`). Send it to SURGICOZ on WhatsApp, along with the business name exactly as it should appear.
2. When the key comes back, check that **Business name** matches what you sent, letter for letter.
3. Paste the key into **Licence key** and click **Save licence key**.
4. The yellow **Read-only** bar disappears.

Until the key is entered, SURGICOZ opens everything but saves nothing new; backups still work. You can click **Continue read-only for now** and come back later from **Help → Licence**. A key only works on the PC whose machine ID it was made for. If the shop changes PC, it needs a new key.

## 3. Set the backup folder

SURGICOZ backs up automatically: when it opens, every 3 hours, and when it closes. Backups go to **Documents\SURGICOZ Backups**. Add a second copy off the PC:

1. Plug in the USB drive (or open the Google Drive or OneDrive folder on the PC).
2. Go to **Settings → Backup** and click **Choose second folder**. Pick a folder on the USB drive or the cloud folder.
3. SURGICOZ backs up to it straight away. Check that **Back up now** reports "Backed up on this PC and in the second folder".

Tell the owner to keep the USB drive plugged in, or to plug it in at least every few days. Home warns them when the second copy is more than 3 days old.

## 4. Connect the barcode scanner and test it in Notepad

1. Plug the scanner into a USB port. Windows sets it up by itself: it works like a keyboard.
2. Open **Notepad** and scan any barcode. The code should appear and the cursor should jump to a new line (the scanner sends Enter).
3. If nothing appears, try another USB port. If the text appears without a new line, set the scanner to "add Enter suffix" using its manual's setup barcodes.
4. In SURGICOZ, open **New sale** and scan a product label. The item should be added to the bill.

## 5. Choose the printer

1. Go to **Settings → Printer**.
2. Under **Default printer for bills**, choose the shop's printer.
3. Tick **Print the bill as soon as it is saved** only if the shop wants every bill printed straight away.
4. Click **Save**.

## 6. Check the 106 products loaded

1. Go to **Inventory**. The list should show **106 products** across Instruments, Injection & IV, Dressing & disposables and Equipment.
2. The products start with **no stock** and no wholesalers (from version 0.3.0). For each product on the shelf, press **Add stock** (the plus sign) and enter how many, the batch number and the expiry date. Then press **Edit prices** and type the real prices. Add your wholesalers in **Purchases → Wholesalers**; new stock comes in with **New purchase**.

Prices marked **estimated price** were set at cost + 15%. Ask the owner to check the prices of their main items before the first day.

## 7. Make a test bill, then return it

1. Go to **New sale** (or press **F2**). Scan or click one product.
2. Click **Save bill** (or press **Ctrl+S**). The bill opens. Click **Print** and check it prints correctly on the shop's paper.
3. On the bill, click **Return items**, enter the quantity, and click **Save return**. The stock goes back to the same batch.

To take the test out of the reports, delete the return (**Bills → Returns**), then open the bill and click **Delete bill**. Both stay in **Deleted items**.

## 8. Do a test restore

1. Go to **Settings → Backup** and click **Back up now**.
2. Click **Restore from a backup…** and choose the backup you just made (the newest file in **Documents\SURGICOZ Backups**).
3. Check the summary (when it was taken, the business, how many products and bills), then click **Restore and restart**.
4. SURGICOZ restarts with the same data. Before any restore it backs up what is there, so nothing is lost even if you pick the wrong file.

## 9. Send a test support question

1. Make sure the PC is online.
2. Go to **Support** and click **Ask a question**. Choose **Question**, write "Test from <shop name>: installation finished", and send it.
3. Click **Check for replies**. The "Will send when you're online" label should disappear within a minute. SURGICOZ will answer the test.

## When you're done

- Show the owner **Help**: the licence, version, **Save support file to Desktop** (for when something goes wrong) and **Updates**.
- Give the owner the one-page [user guide](USER_GUIDE.md).
- SURGICOZ checks for updates once a day when online and asks "Restart to update?" when no bill is open. It always backs up first. Without internet, run a newer installer from a USB drive: the data stays.
