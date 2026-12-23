# SURGICOZ: quick guide

Everything works without internet. Every change is saved straight away, and SURGICOZ backs up on its own.

**Keys:** **F2** new sale search · **Enter** adds a scanned item · **Ctrl+S** saves the bill · **Ctrl+P** prints the open bill · **Esc** closes a box.

## Making a bill

1. Press **F2** (or click **New sale**). Scan the label, or type part of the name and click the product.
2. Choose the **Customer** (or **+ Add new customer**). Hospitals get the hospital price and pharmacies the pharmacy price. Walk-in customers pay the pharmacy price. To give credit, choose or add the customer first.
3. Change the quantity or price on the line if needed, and add a **Discount** if you gave one.
4. Choose how they paid: **Cash**, **JazzCash**, **Bank** or **Credit**. On credit, enter any **Advance** they paid now.
5. Press **Ctrl+S**. The bill opens: **Print**, **Copy for WhatsApp**, **Save picture** or **Save as PDF**.

Customer went to fetch something? Click **Hold**, serve the next person, then bring the bill back from **Waiting**.

SURGICOZ sells the batch that expires first. Scanning a label sells that exact batch. Expired and stopped batches are never sold.

## Changing or deleting something

- **Undo:** after a change, the message at the bottom has an **Undo** button for a few seconds.
- **Bills:** open **Bills**, find the bill, then **Edit bill** or **Delete bill**. It keeps its number; stock and the customer's balance are corrected for you. A bill with a return on it can be changed only after you delete the return (**Bills → Returns**).
- **Everything else:** purchases, payments, expenses, returns, products, customers and wholesalers have the same pencil (edit) and bin (delete) buttons.
- **Deleted items** (in the menu) lists what you deleted. Click **Put back** to return it.

Your prices never change by themselves. Buying at a new rate changes only the cost. Products marked **estimated price** still need their real price typed in.

## Warranty on bills

Every bill can carry the drug warranty (Drugs Act 1976, section 23) at the foot, with a line for signature and stamp.

1. Open **Settings → Warranty on bills**.
2. Copy the details from the identity card of the person who gives the warranty: **name**, **father's name** and **CNIC** (like 12345-1234567-1).
3. Change the notes if you like (one per line), then press **Save**.

The business name and address come from the **Business** card. Leave the name empty to print no warranty.

## Customer returns

1. On **Bills**, find the bill by its number, the customer's name or an item on it. Open it and click **Return items**.
2. Enter how many of each item came back, and choose its **Condition**:
   - **Back on shelf:** it goes back into stock, in the same batch, and can be sold again.
   - **Damaged, write off:** it is not sold again. It counts as a loss in Reports.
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
3. On your screen, **Waiting** shows how many orders there are (also a number next to **New sale**). Click it, then **Put on the bill**. Check the bill and save it as usual: that takes the stock and records the money. Use the bin button if they changed their mind.

Orders don't change stock or money until you save the bill. To serve the next customer, click **Customer screen → Switch customer**. Close it with **Close customer screen**.

## Purchases and wholesalers

- **Stock you bought:** **Purchases → New purchase**. Choose the wholesaler, search each product, and enter the quantity, rate, **Batch no.** and **Expiry** from the box. Click **Save and add to stock**.
- **Still on the way:** choose **No, on the way** and click **Save order**. When it comes, open it and click **Receive**.
- **What to order:** **Inventory → Order more** lists what is running low. Click **Make purchase order**.
- **Pay:** **Purchases → Wholesalers**, open the wholesaler and click **Pay**. Paying more than you owe is fine: it is kept as an advance.
- **Send stock back:** click **Send stock back** and enter how many of each batch. What you owe goes down by their cost.
- **Money back from them:** when they owe you, click **Money back from them**.

## Products and prices

- **Prices:** **Inventory → Edit prices**, type the new ones, then **Save prices**. Only the ones you typed change.
- **Add a product:** **Inventory → Add product**.
- **Stock you already have:** click the plus sign (**Add stock**) next to the product, and enter how many, the batch number and the expiry date.
- **Count the shelf, damaged or lost stock:** open the product. Its page shows each batch and every change in stock.
- **Photo:** open the product and click **Add photo**.

## Payments and expenses

- **A customer pays you:** **Customers** → the customer → **Receive payment**. Enter the amount, any income tax they deducted (hospitals often do), how they paid, and the date. More than they owe is kept as an advance. **Copy WhatsApp reminder** asks for a late payment.
- **Rent, fuel, tea:** **Money → Add expense**, so the profit is right.
- **Money → Payments** lists every payment, to fix or delete.

## Batch trace and labels

- **Batch trace:** **Inventory → Batches and expiry**, then open a batch, to see where it came from and who received it.
- **Recall:** **Stop sale of batch** (press twice) blocks it at once; **Release for sale** undoes that.
- **Labels:** **Labels** on a batch, or **Print all labels**. Print on an A4 label sheet or one label per page.

## Reports and appearance

- **Reports:** choose today, 7, 30 or 90 days, or **Choose dates**. See sales, profit, best items, who buys and credit. **Export** saves an Excel file.
- **Appearance:** bottom left. Choose Light, Dark or System, and an accent colour.

## Support and backups

- **Questions:** **Support → Ask a question**. It is sent when the PC is online; replies show a red number on **Support**.
- **Backups** happen when SURGICOZ opens, every 3 hours, and when it closes, into **Documents\SURGICOZ Backups**. Keep the USB drive (the second folder) plugged in. **Settings → Backup → Back up now** makes one any time.
- **Something went wrong:** **Help → Save support file to Desktop**, and send that file to SURGICOZ only (it contains your data).
- **Restore:** **Settings → Backup → Restore from a backup…**. SURGICOZ first backs up what is there now.
- **Updates:** when an update is ready, SURGICOZ asks "Restart to update?" (only when no bill is open), and backs up first.
- **Read-only bar?** The licence key is missing or for another PC. Go to **Help** and send SURGICOZ the machine ID. Your data is safe, and backups keep working.
