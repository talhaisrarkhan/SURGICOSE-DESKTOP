# SURGICOZ: quick guide

Everything works without internet. Every change is saved straight away, and SURGICOZ backs up on its own.

**Keys:** **F2** new sale search · **Enter** adds a scanned item · **Ctrl+S** saves the bill · **Ctrl+P** prints the open bill · **Esc** closes a box.

## Making a bill

1. Press **F2** (or click **New sale**). Scan the label, or type part of the name and click the product.
2. Choose the **Customer**. Hospitals get the hospital price and pharmacies the pharmacy price. Walk-in customers pay the pharmacy price and can't buy on credit.
3. Change the quantity or price on the line if needed, and add a **Discount** if you gave one.
4. Choose how they paid: **Cash**, **JazzCash**, **Bank** or **Credit**. On credit, enter any **Advance** they paid now.
5. Press **Ctrl+S**. The bill opens: **Print**, **Save as PDF**, or copy it for WhatsApp.

SURGICOZ sells the batch that expires first. Scanning a label sells that exact batch. Expired and stopped batches are never sold.

## Warranty on bills

Every bill can carry the drug warranty (Drugs Act 1976, section 23) at the foot, with a line for signature and stamp.

1. Open **Settings → Warranty on bills**.
2. Copy the details from the identity card of the person who gives the warranty: **name**, **father's name** and **CNIC** (like 12345-1234567-1).
3. Change the notes if you like (one per line), then press **Save**.

The business name and address come from the **Business** card. Leave the name empty to print no warranty.

## Customer returns

1. On **New sale**, click **Returns**. Find the bill by its number, the customer's name or an item on it, and click **Return**. (Or open the bill and click **Return items**.)
2. Enter how many of each item came back, and choose its **Condition**:
   - **Back on shelf:** it goes back into stock, in the same batch, and can be sold again.
   - **Damaged, write off:** it is not sold again. It shows as "Written off" in the stock ledger and counts as a loss in Reports.
3. Click **Save return**. A hospital or pharmacy's balance goes down by the amount shown. A walk-in customer gets the money back: choose Cash, JazzCash or Bank.

Reports count a return on the day it happens: "Sold for" goes down by the amount given back. For items back on the shelf, "Bought for" also goes down by their cost; for damaged items it doesn't, because the goods are lost.

## Price list for customers

**Inventory → Price list** (or open a customer and click **Price list**). Choose who it is for: hospitals, pharmacies, or one customer. It shows only the price they pay, never your cost or the other customer type's price. Pick a category, tick **Only items in stock** or **Show photos** if you want, then:

- **Print** or **Save as PDF** to send or hand over;
- **Export to Excel**;
- **Copy for WhatsApp**, or **WhatsApp \<customer\>** to copy it and open their chat.

## Customer screen (customers order by themselves)

A second screen in the shop where a customer browses your products with photos, at their own price, and sends you an order.

1. On **New sale**, click **Customer screen**, choose **Who is ordering** (a hospital, a pharmacy, or Walk-in customer), and click **Open customer screen**. With a second monitor connected, it opens full screen on that monitor.
2. The customer taps products, sets quantities, and clicks **Send order to the counter**. Walk-in customers write their name. They see only their own price: never your cost, other prices or how much stock you have.
3. On your screen, **Orders** shows how many are waiting (also a number next to **New sale**). Click it, then **Put on the bill**. Check the bill and save it as usual: that takes the stock and records the money. **Cancel order** if they changed their mind.

Orders don't change stock or money until you save the bill. To serve the next customer, click **Customer screen → Switch customer**. Close it with **Close customer screen**.

## Wholesalers (Purchases)

- **Order:** click **New purchase order**, add items and quantities, and save.
- **Receive stock:** on the order, click **Receive**. Enter the quantity received, the rate, the **Batch no.** and the **Expiry** date from the box, then **Receive stock**. If the rate changed, the product's cost changes; sale prices you set yourself stay as they are.
- **Pay:** click **Pay** on the wholesaler's card. Paying more than you owe is fine: it becomes an advance ("They owe you"), and their next bill uses it up.
- **Return stock:** click **Return stock**, enter how many of each batch you are sending back, then **Send back**. What you owe goes down by the cost of those items.
- **Money back from them:** when they owe you, click **Record refund** and enter what they gave back.

## Products

- **Add a product:** **Inventory → Add product**. Fill in the name, code, unit, category, prices and minimum stock.
- **Stock you already have:** for a product with no stock (like the starting product list), press **Edit**, enter **Stock in hand now**, its batch no. and expiry date, then **Save product**. More stock comes in by receiving a purchase order.
- **Photo:** open the product and click **Upload photo**.
- **Stock ledger:** open the product and click **Stock ledger**: every unit in and out, with the running balance.
- **Low stock:** products below their minimum show on the Dashboard and under **Order more**.

## Collecting a payment

**Customers** → the customer → **Receive payment**. Enter the amount, any **Income tax deducted** (hospitals often deduct it), how they paid, and the date. To remind a customer, open them and copy the reminder for WhatsApp.

## Batch trace and labels

- **Batch trace:** type or scan a batch number to see where it came from and who received it.
- **Recall:** **Stop sale of batch** (press twice) blocks it at once; **Release for sale** undoes that.
- **Labels:** **Labels** on a batch, or **All labels**. Print on an A4 label sheet or one label per page.

## Reports and appearance

- **Reports:** choose one day, 7, 30 or 90 days. See sales, profit, who buys, credit and money in and out. **Export to Excel** saves the full report.
- **Expenses:** **Dashboard → Add expense** (rent, fuel and so on), so profit is right.
- **Appearance:** bottom left. Choose Light, Dark or System, and an accent colour.

## Support and backups

- **Questions:** **Support → Ask a question**. It is sent when the PC is online; replies show a red number on **Support**.
- **Backups** happen when SURGICOZ opens, every 3 hours, and when it closes, into **Documents\SURGICOZ Backups**. Keep the USB drive (the second folder) plugged in. **Settings → Backup → Back up now** makes one any time.
- **Something went wrong:** **Help → Save support file to Desktop**, and send that file to SURGICOZ only (it contains your data).
- **Restore:** **Settings → Backup → Restore from a backup…**. SURGICOZ first backs up what is there now.
- **Updates:** when an update is ready, SURGICOZ asks "Restart to update?" (only when no bill is open), and backs up first.
- **Read-only bar?** The licence key is missing or for another PC. Go to **Help** and send SURGICOZ the machine ID. Your data is safe, and backups keep working.
